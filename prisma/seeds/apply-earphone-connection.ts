/**
 * Makes the earphone connection filter in DATABASE_URL match filter-catalog.ts:
 * every earphone gets the options of earphoneConnectionFilter, missing options
 * are created with their translations, and options the
 * catalog no longer has are deleted. Without --apply it only prints what would
 * change.
 *
 *   npm run db:apply:earphone-connection
 *   npm run db:apply:earphone-connection -- --apply
 *   npm run db:apply:earphone-connection -- --restore=prisma/backups/<file>.json
 *
 * --apply first saves the current values to prisma/backups/. --restore is also
 * a dry run until --apply is added. Running it again gives the same result.
 */
import './load-env';

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { PrismaClient } from '@prisma/client';

import { earphoneConnectionFilter } from './data/filter-catalog';

const CATEGORY_NAME = 'earphones';
const BACKUP_DIR = path.resolve(__dirname, '../backups');

type OptionState = {
  name_ko: string;
  name_en: string;
  translations: { locale: string; name: string }[];
};

type ConnectionState = {
  options: OptionState[];
  // FilterOption name_en values by product slug, sorted.
  links: Record<string, string[]>;
};

type StateFile = { database: string; state: ConnectionState };

const prisma = new PrismaClient();

const getDatabaseLabel = () => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? '');
    return `${url.hostname}${url.pathname}`;
  } catch {
    return 'unknown database';
  }
};

async function findFilterId() {
  const filter = await prisma.filter.findFirst({
    where: { categoryName: CATEGORY_NAME, name: earphoneConnectionFilter.name },
    select: { id: true },
  });

  if (!filter) {
    throw new Error(`Filter "${earphoneConnectionFilter.name}" not found.`);
  }

  return filter.id;
}

async function readCurrentState(filterId: number): Promise<ConnectionState> {
  const options = await prisma.filterOption.findMany({
    where: { filterId },
    orderBy: { id: 'asc' },
    select: {
      name_ko: true,
      name_en: true,
      translations: {
        orderBy: { locale: 'asc' },
        select: { locale: true, name: true },
      },
    },
  });
  const products = await prisma.product.findMany({
    where: { category: { slug: CATEGORY_NAME } },
    orderBy: { slug: 'asc' },
    select: {
      slug: true,
      productFilterOption: {
        where: { filterOption: { filterId } },
        select: { filterOption: { select: { name_en: true } } },
      },
    },
  });

  return {
    options,
    links: Object.fromEntries(
      products.map(({ slug, productFilterOption }) => [
        slug,
        productFilterOption
          .map(({ filterOption }) => filterOption.name_en)
          .sort(),
      ]),
    ),
  };
}

// The same English name seed-i18n.ts gives an option without a fixed one, e.g. "Wireless".
const titleCaseFromSlug = (value: string) =>
  value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ');

function buildCatalogState(current: ConnectionState): ConnectionState {
  const names = earphoneConnectionFilter.options.map(({ name_en }) => name_en);
  // Options the database does not have yet are created with their translations.
  const options = earphoneConnectionFilter.options.map(
    ({ name_ko, name_en }) =>
      current.options.find((option) => option.name_en === name_en) ?? {
        name_ko,
        name_en,
        translations: [
          { locale: 'en', name: titleCaseFromSlug(name_en) },
          { locale: 'ko', name: name_ko },
        ],
      },
  );

  return {
    options,
    links: Object.fromEntries(
      Object.keys(current.links).map((slug) => [slug, [...names].sort()]),
    ),
  };
}

async function readTargetState(
  current: ConnectionState,
  restorePath: string | undefined,
) {
  if (!restorePath) {
    return buildCatalogState(current);
  }

  const { database, state } = JSON.parse(
    await readFile(restorePath, 'utf8'),
  ) as StateFile;

  if (database !== getDatabaseLabel()) {
    throw new Error(`The backup is from ${database}, not this database.`);
  }

  return state;
}

/** Prints the differences and returns whether anything needs a write. */
function printPlan(current: ConnectionState, target: ConnectionState) {
  console.log(`Database: ${getDatabaseLabel()}\n`);

  const has = (state: ConnectionState, name: string) =>
    state.options.some(({ name_en }) => name_en === name);
  const removed = current.options.filter(
    ({ name_en }) => !has(target, name_en),
  );
  const added = target.options.filter(({ name_en }) => !has(current, name_en));

  removed.forEach(({ name_ko, name_en }) => {
    console.log(`- option ${name_en} (${name_ko})`);
  });
  added.forEach(({ name_ko, name_en }) => {
    console.log(`+ option ${name_en} (${name_ko})`);
  });

  const changedSlugs = Object.entries(current.links).flatMap(
    ([slug, before]) => {
      const after = target.links[slug];

      if (!after) {
        console.warn(`  No target values, skipped: ${slug}`);
        return [];
      }

      if (before.join() === after.join()) {
        return [];
      }

      console.log(
        `* ${slug}: ${before.join(', ') || '-'} -> ${after.join(', ') || '-'}`,
      );
      return [slug];
    },
  );

  Object.keys(target.links)
    .filter((slug) => !current.links[slug])
    .forEach((slug) => {
      console.warn(`  Not in this database, skipped: ${slug}`);
    });

  console.log(
    `\n${removed.length + added.length} option(s) and ${changedSlugs.length} product(s) will change.`,
  );

  return removed.length + added.length + changedSlugs.length > 0;
}

async function saveBackup(state: ConnectionState) {
  const database = getDatabaseLabel();
  const name = database.replace(/[^\w-]+/g, '_');
  const time = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = path.join(
    BACKUP_DIR,
    `earphone-connection-${name}-${time}.json`,
  );
  const file: StateFile = { database, state };

  await mkdir(BACKUP_DIR, { recursive: true });
  await writeFile(filePath, `${JSON.stringify(file, null, 2)}\n`);
  console.log(`Backup: ${path.relative(process.cwd(), filePath)}`);
}

async function applyState(filterId: number, target: ConnectionState) {
  await prisma.$transaction(
    async (tx) => {
      const existing = await tx.filterOption.findMany({
        where: { filterId },
        select: { id: true, name_en: true },
      });
      const optionIds = new Map(
        existing.map(({ id, name_en }) => [name_en, id]),
      );

      for (const { translations, ...option } of target.options) {
        if (optionIds.has(option.name_en)) {
          continue;
        }

        const created = await tx.filterOption.create({
          data: {
            filterId,
            categoryName: CATEGORY_NAME,
            ...option,
            translations: { create: translations },
          },
          select: { id: true },
        });
        optionIds.set(option.name_en, created.id);
      }

      const products = await tx.product.findMany({
        where: {
          category: { slug: CATEGORY_NAME },
          slug: { in: Object.keys(target.links) },
        },
        select: { id: true, slug: true },
      });
      const productIds = products.map(({ id }) => id);

      await tx.productFilterOption.deleteMany({
        where: {
          productId: { in: productIds },
          filterOptionId: { in: [...optionIds.values()] },
        },
      });
      await tx.productFilterOption.createMany({
        data: products.flatMap(({ id: productId, slug }) =>
          target.links[slug].map((name) => {
            const filterOptionId = optionIds.get(name);

            if (!filterOptionId) {
              throw new Error(`Unknown option "${name}" for ${slug}`);
            }

            return { productId, filterOptionId };
          }),
        ),
      });

      // Translations are deleted with their option (onDelete: Cascade).
      const removedIds = existing
        .filter(
          ({ name_en }) =>
            !target.options.some((option) => option.name_en === name_en),
        )
        .map(({ id }) => id);
      await tx.productFilterOption.deleteMany({
        where: { filterOptionId: { in: removedIds } },
      });
      await tx.filterOption.deleteMany({ where: { id: { in: removedIds } } });
    },
    { maxWait: 10_000, timeout: 120_000 },
  );
}

async function main() {
  const shouldApply = process.argv.includes('--apply');
  const restorePath = process.argv
    .find((arg) => arg.startsWith('--restore='))
    ?.slice('--restore='.length);
  const filterId = await findFilterId();
  const current = await readCurrentState(filterId);
  const target = await readTargetState(current, restorePath);
  const hasChanges = printPlan(current, target);

  if (!shouldApply) {
    console.log('Dry run: nothing was written. Add --apply to write.');
    return;
  }

  if (!hasChanges) {
    return;
  }

  await saveBackup(current);
  await applyState(filterId, target);
  console.log('Applied.');
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
