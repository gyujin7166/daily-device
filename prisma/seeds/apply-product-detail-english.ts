/**
 * Rewrites the English ProductDetail translations in DATABASE_URL from the
 * Korean detail rows with product-detail-i18n.ts, so that new entries in the
 * translation tables reach an existing database. Keyboards are left out: their
 * English comes from apply-keyboard-specs.ts. Without --apply it only prints
 * what would change.
 *
 *   npm run db:apply:product-detail-english
 *   npm run db:apply:product-detail-english -- --apply
 *   npm run db:apply:product-detail-english -- --restore=prisma/backups/<file>.json
 *
 * --apply first saves the current English rows to prisma/backups/. --restore is
 * also a dry run until --apply is added. Running it again gives the same result.
 */
import './load-env';

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { PrismaClient } from '@prisma/client';

import {
  normalizeEnglishProductDetailSpecification,
  normalizeEnglishProductDetailTitle,
} from './data/product-detail-i18n';

const LOCALE = 'en';
const EXCLUDED_CATEGORY = 'keyboards';
const BACKUP_DIR = path.resolve(__dirname, '../backups');

type DetailText = {
  title_middle: string | null;
  title_sub: string | null;
  specification: string | null;
  note: string | null;
};

// The English row of each ProductDetail by its id; null when it has none.
type EnglishState = Record<string, DetailText | null>;

type StateFile = { database: string; details: EnglishState };

type DetailRow = DetailText & {
  id: number;
  categorySlug: string;
  english: DetailText | null;
};

const prisma = new PrismaClient();

const getDatabaseLabel = () => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? '');
    return `${url.hostname}${url.pathname}`;
  } catch {
    return 'unknown database';
  }
};

async function readDetails(): Promise<DetailRow[]> {
  const text = {
    title_middle: true,
    title_sub: true,
    specification: true,
    note: true,
  } as const;
  const details = await prisma.productDetail.findMany({
    where: { product: { category: { slug: { not: EXCLUDED_CATEGORY } } } },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      ...text,
      product: { select: { category: { select: { slug: true } } } },
      translations: { where: { locale: LOCALE }, select: text },
    },
  });

  return details.map(({ product, translations, ...detail }) => ({
    ...detail,
    categorySlug: product.category.slug,
    english: translations[0] ?? null,
  }));
}

const toEnglish = ({
  title_middle,
  title_sub,
  specification,
  note,
}: DetailText): DetailText => ({
  title_middle: normalizeEnglishProductDetailTitle(title_middle),
  title_sub: normalizeEnglishProductDetailTitle(title_sub),
  specification: normalizeEnglishProductDetailSpecification(specification),
  note,
});

async function readTargetState(
  details: DetailRow[],
  restorePath: string | undefined,
): Promise<EnglishState> {
  if (!restorePath) {
    return Object.fromEntries(
      details.map((detail) => [String(detail.id), toEnglish(detail)]),
    );
  }

  const { database, details: state } = JSON.parse(
    await readFile(restorePath, 'utf8'),
  ) as StateFile;

  if (database !== getDatabaseLabel()) {
    throw new Error(`The backup is from ${database}, not this database.`);
  }

  return state;
}

const isSame = (left: unknown, right: unknown) =>
  JSON.stringify(left) === JSON.stringify(right);

const parseLines = (specification: string | null | undefined) => {
  try {
    const lines: unknown = JSON.parse(specification ?? '[]');
    return Array.isArray(lines) ? lines.map(String) : [String(specification)];
  } catch {
    return [String(specification)];
  }
};

/** Prints the differences and returns the ids of the details to write. */
function printPlan(details: DetailRow[], target: EnglishState) {
  console.log(`Database: ${getDatabaseLabel()}\n`);

  const changes = new Map<string, number>();
  const categories = new Map<string, number>();
  const changedIds = details.flatMap(({ id, categorySlug, english }) => {
    const key = String(id);

    if (!(key in target)) {
      return [];
    }

    const after = target[key];

    if (isSame(english, after)) {
      return [];
    }

    const beforeLines = parseLines(english?.specification);
    const afterLines = parseLines(after?.specification);
    const count = Math.max(beforeLines.length, afterLines.length);

    for (let index = 0; index < count; index += 1) {
      if (beforeLines[index] !== afterLines[index]) {
        const change = `${beforeLines[index] ?? '-'} -> ${afterLines[index] ?? '-'}`;
        changes.set(change, (changes.get(change) ?? 0) + 1);
      }
    }

    if (
      english?.title_middle !== after?.title_middle ||
      english?.title_sub !== after?.title_sub ||
      english?.note !== after?.note ||
      (english === null) !== (after === null)
    ) {
      changes.set(
        '(title, note or missing row)',
        1 + (changes.get('(title, note or missing row)') ?? 0),
      );
    }

    categories.set(categorySlug, (categories.get(categorySlug) ?? 0) + 1);
    return [id];
  });

  [...changes].forEach(([change, count]) => {
    console.log(`  ${count}x ${change}`);
  });
  console.log(
    `\nBy category: ${[...categories].map(([slug, count]) => `${slug} ${count}`).join(', ') || '-'}`,
  );
  console.log(`${changedIds.length} detail row(s) will change.`);

  return changedIds;
}

async function saveBackup(details: DetailRow[]) {
  const database = getDatabaseLabel();
  const name = database.replace(/[^\w-]+/g, '_');
  const time = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = path.join(
    BACKUP_DIR,
    `product-detail-english-${name}-${time}.json`,
  );
  const file: StateFile = {
    database,
    details: Object.fromEntries(
      details.map(({ id, english }) => [String(id), english]),
    ),
  };

  await mkdir(BACKUP_DIR, { recursive: true });
  await writeFile(filePath, `${JSON.stringify(file, null, 2)}\n`);
  console.log(`Backup: ${path.relative(process.cwd(), filePath)}`);
}

async function applyState(target: EnglishState, ids: number[]) {
  await prisma.$transaction(
    async (tx) => {
      await tx.productDetailTranslation.deleteMany({
        where: { detailId: { in: ids }, locale: LOCALE },
      });
      await tx.productDetailTranslation.createMany({
        data: ids.flatMap((detailId) => {
          const english = target[String(detailId)];
          return english ? [{ detailId, locale: LOCALE, ...english }] : [];
        }),
      });
    },
    { maxWait: 10_000, timeout: 120_000 },
  );
}

async function main() {
  const shouldApply = process.argv.includes('--apply');
  const restorePath = process.argv
    .find((arg) => arg.startsWith('--restore='))
    ?.slice('--restore='.length);
  const details = await readDetails();
  const target = await readTargetState(details, restorePath);
  const changedIds = printPlan(details, target);

  if (!shouldApply) {
    console.log('Dry run: nothing was written. Add --apply to write.');
    return;
  }

  if (changedIds.length === 0) {
    return;
  }

  await saveBackup(details.filter(({ id }) => changedIds.includes(id)));
  await applyState(target, changedIds);
  console.log('Applied.');
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
