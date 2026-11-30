/**
 * Replaces the connection and typing feel filter options and the
 * specifications of each keyboard in DATABASE_URL with the reviewed values from
 * keyboard-specs.json. Without --apply it only prints what would change.
 *
 *   npm run db:apply:keyboard-specs
 *   npm run db:apply:keyboard-specs -- --apply
 *   npm run db:apply:keyboard-specs -- --restore=prisma/backups/<file>.json
 *
 * --apply first saves the current values to prisma/backups/. --restore is also
 * a dry run until --apply is added. Running it again gives the same result.
 */
import './load-env';

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { PrismaClient } from '@prisma/client';

import {
  keyboardConnectionFilter,
  keyboardTypingFeelFilter,
} from './data/filter-catalog';
import {
  getReviewedKeyboardSpec,
  getReviewedKeyboardSpecSlugs,
} from './data/reviewed-keyboard-specs';

const CATEGORY_NAME = 'keyboards';
const BACKUP_DIR = path.resolve(__dirname, '../backups');
const FILTER_NAMES = [
  keyboardConnectionFilter.name,
  keyboardTypingFeelFilter.name,
];

type DetailText = {
  title_middle: string | null;
  title_sub: string | null;
  specification: string | null;
  note: string | null;
};

type DetailState = DetailText & {
  titleId: number;
  translations: (DetailText & { locale: string })[];
};

type ProductState = {
  // FilterOption name_en values by filter name, sorted.
  options: Record<string, string[]>;
  details: DetailState[];
};

type SpecState = Record<string, ProductState>;

type StateFile = { database: string; products: SpecState };

const prisma = new PrismaClient();

const getDatabaseLabel = () => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? '');
    return `${url.hostname}${url.pathname}`;
  } catch {
    return 'unknown database';
  }
};

async function readCurrentState(): Promise<SpecState> {
  const detailText = {
    title_middle: true,
    title_sub: true,
    specification: true,
    note: true,
  } as const;
  const products = await prisma.product.findMany({
    where: { category: { slug: CATEGORY_NAME } },
    orderBy: { slug: 'asc' },
    select: {
      slug: true,
      productFilterOption: {
        where: { filterOption: { filter: { name: { in: FILTER_NAMES } } } },
        select: {
          filterOption: {
            select: { name_en: true, filter: { select: { name: true } } },
          },
        },
      },
      productDetail: {
        orderBy: { id: 'asc' },
        select: {
          titleId: true,
          ...detailText,
          translations: {
            orderBy: { locale: 'asc' },
            select: { locale: true, ...detailText },
          },
        },
      },
    },
  });

  return Object.fromEntries(
    products.map(({ slug, productFilterOption, productDetail }) => [
      slug,
      {
        options: Object.fromEntries(
          FILTER_NAMES.map((name) => [
            name,
            productFilterOption
              .filter(({ filterOption }) => filterOption.filter.name === name)
              .map(({ filterOption }) => filterOption.name_en)
              .sort(),
          ]),
        ),
        details: productDetail,
      },
    ]),
  );
}

function buildReviewedState(): SpecState {
  return Object.fromEntries(
    getReviewedKeyboardSpecSlugs().flatMap((slug) => {
      const spec = getReviewedKeyboardSpec(slug);

      if (!spec) {
        return [];
      }

      const details = spec.details.map(
        ({ titleId, middle, sub, lines }): DetailState => {
          const getText = (locale: 'ko' | 'en'): DetailText => ({
            title_middle: middle?.[locale] ?? null,
            title_sub: sub[locale],
            specification: JSON.stringify(lines.map((line) => line[locale])),
            note: null,
          });

          return {
            titleId,
            ...getText('ko'),
            translations: [
              { locale: 'en', ...getText('en') },
              { locale: 'ko', ...getText('ko') },
            ],
          };
        },
      );

      return [
        [
          slug,
          {
            options: {
              [keyboardConnectionFilter.name]: [...spec.connection].sort(),
              [keyboardTypingFeelFilter.name]: [...spec.typingFeel].sort(),
            },
            details,
          },
        ],
      ];
    }),
  );
}

async function readTargetState(restorePath: string | undefined) {
  if (!restorePath) {
    return buildReviewedState();
  }

  const { database, products } = JSON.parse(
    await readFile(restorePath, 'utf8'),
  ) as StateFile;

  if (database !== getDatabaseLabel()) {
    throw new Error(`The backup is from ${database}, not this database.`);
  }

  return products;
}

const isSame = (left: unknown, right: unknown) =>
  JSON.stringify(left) === JSON.stringify(right);

const summarizeDetail = ({
  title_sub,
  specification,
  translations,
}: DetailState) =>
  [
    `${title_sub}: ${specification}`,
    ...translations
      .filter(({ locale }) => locale !== 'ko')
      .map((item) => `${item.locale} ${item.specification}`),
  ].join(' | ');

/** Prints the differences and returns the slugs that need a write. */
function printPlan(current: SpecState, target: SpecState) {
  console.log(`Database: ${getDatabaseLabel()}\n`);

  const changedSlugs = Object.entries(current).flatMap(([slug, before]) => {
    const after = target[slug];

    if (!after) {
      console.warn(`  No target values, skipped: ${slug}`);
      return [];
    }

    const changedFilters = FILTER_NAMES.filter(
      (name) => !isSame(before.options[name], after.options[name]),
    );
    const changedDetails = !isSame(before.details, after.details);

    if (changedFilters.length === 0 && !changedDetails) {
      return [];
    }

    console.log(`* ${slug}`);
    changedFilters.forEach((name) => {
      const [from, to] = [before, after].map(
        ({ options }) => options[name]?.join(', ') || '-',
      );
      console.log(`    ${name}: ${from} -> ${to}`);
    });

    if (changedDetails) {
      const beforeLines = before.details.map(summarizeDetail);
      const afterLines = after.details.map(summarizeDetail);
      beforeLines
        .filter((line) => !afterLines.includes(line))
        .forEach((line) => console.log(`    - ${line}`));
      afterLines
        .filter((line) => !beforeLines.includes(line))
        .forEach((line) => console.log(`    + ${line}`));
    }

    return [slug];
  });

  Object.keys(target)
    .filter((slug) => !current[slug])
    .forEach((slug) => {
      console.warn(`  Not in this database, skipped: ${slug}`);
    });

  console.log(`\n${changedSlugs.length} product(s) will change.`);

  return changedSlugs;
}

async function saveBackup(products: SpecState) {
  const database = getDatabaseLabel();
  const name = database.replace(/[^\w-]+/g, '_');
  const time = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = path.join(BACKUP_DIR, `keyboard-specs-${name}-${time}.json`);
  const file: StateFile = { database, products };

  await mkdir(BACKUP_DIR, { recursive: true });
  await writeFile(filePath, `${JSON.stringify(file, null, 2)}\n`);
  console.log(`Backup: ${path.relative(process.cwd(), filePath)}`);
}

async function applyState(target: SpecState, slugs: string[]) {
  await prisma.$transaction(
    async (tx) => {
      const filters = await tx.filter.findMany({
        where: { categoryName: CATEGORY_NAME, name: { in: FILTER_NAMES } },
        select: {
          name: true,
          filterOption: { select: { id: true, name_en: true } },
        },
      });
      const optionIds = new Map(
        filters.flatMap(({ name, filterOption }) =>
          filterOption.map(({ id, name_en }): [string, number] => [
            `${name}:${name_en}`,
            id,
          ]),
        ),
      );
      const products = await tx.product.findMany({
        where: { category: { slug: CATEGORY_NAME }, slug: { in: slugs } },
        select: { id: true, slug: true },
      });

      for (const { id: productId, slug } of products) {
        const { options, details } = target[slug];
        const links = Object.entries(options).flatMap(([filter, names]) =>
          names.map((name) => {
            const filterOptionId = optionIds.get(`${filter}:${name}`);

            if (!filterOptionId) {
              throw new Error(`Unknown option "${filter}:${name}" for ${slug}`);
            }

            return { productId, filterOptionId };
          }),
        );

        await tx.productFilterOption.deleteMany({
          where: { productId, filterOptionId: { in: [...optionIds.values()] } },
        });
        await tx.productFilterOption.createMany({ data: links });

        // Translations are deleted with their detail (onDelete: Cascade).
        await tx.productDetail.deleteMany({ where: { productId } });
        for (const { translations, ...detail } of details) {
          await tx.productDetail.create({
            data: {
              productId,
              ...detail,
              translations: { create: translations },
            },
          });
        }
      }
    },
    { maxWait: 10_000, timeout: 120_000 },
  );
}

async function main() {
  const shouldApply = process.argv.includes('--apply');
  const restorePath = process.argv
    .find((arg) => arg.startsWith('--restore='))
    ?.slice('--restore='.length);
  const current = await readCurrentState();
  const target = await readTargetState(restorePath);
  const changedSlugs = printPlan(current, target);

  if (!shouldApply) {
    console.log('Dry run: nothing was written. Add --apply to write.');
    return;
  }

  if (changedSlugs.length === 0) {
    return;
  }

  await saveBackup(current);
  await applyState(target, changedSlugs);
  console.log('Applied.');
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
