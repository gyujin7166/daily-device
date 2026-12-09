/**
 * Makes the filter options and specifications of the supplemental products in
 * DATABASE_URL match the seed, where filter-aligned-specs.ts rewrites the
 * template lines that each product's filter options decide. Only the
 * categories with such rules are touched, and the product line filter is left
 * as it is. Without --apply it only prints what would change.
 *
 *   npm run db:apply:filter-aligned-specs
 *   npm run db:apply:filter-aligned-specs -- --apply
 *   npm run db:apply:filter-aligned-specs -- --restore=prisma/backups/<file>.json
 *
 * --apply first saves the current values to prisma/backups/. --restore is also
 * a dry run until --apply is added. Running it again gives the same result.
 */
import './load-env';

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { PrismaClient } from '@prisma/client';

import { filterCatalog } from './data/filter-catalog';
import { portfolioProducts } from './data/portfolio-catalog';
import {
  normalizeEnglishProductDetailSpecification,
  normalizeEnglishProductDetailTitle,
} from './data/product-detail-i18n';

const CATEGORY_NAMES = [
  'mice',
  'headsets',
  'microphones',
  'webcams',
  'streaming-gear',
  'cables',
  'computer-speakers',
  'security-cameras',
];
const PRODUCT_LINE_FILTER_NAME = '제품 라인';
const BACKUP_DIR = path.resolve(__dirname, '../backups');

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
  categoryName: string;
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

const getFilterNames = (categoryName: string) =>
  (
    filterCatalog.find((category) => category.categoryName === categoryName)
      ?.filters ?? []
  )
    .map(({ name }) => name)
    .filter((name) => name !== PRODUCT_LINE_FILTER_NAME);

async function readCurrentState(): Promise<SpecState> {
  const detailText = {
    title_middle: true,
    title_sub: true,
    specification: true,
    note: true,
  } as const;
  const products = await prisma.product.findMany({
    where: { category: { slug: { in: CATEGORY_NAMES } } },
    orderBy: { slug: 'asc' },
    select: {
      slug: true,
      category: { select: { slug: true } },
      productFilterOption: {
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
    products.map(({ slug, category, productFilterOption, productDetail }) => [
      slug,
      {
        categoryName: category.slug,
        options: Object.fromEntries(
          getFilterNames(category.slug).map((name) => [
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

function buildSeedState(): SpecState {
  return Object.fromEntries(
    portfolioProducts
      .filter(({ categoryName }) => CATEGORY_NAMES.includes(categoryName))
      .map(({ slug, categoryName, filterOptions, details }) => {
        const filters =
          filterCatalog.find(
            (category) => category.categoryName === categoryName,
          )?.filters ?? [];
        const options = Object.fromEntries(
          getFilterNames(categoryName).map((name) => {
            const names =
              filters
                .find((filter) => filter.name === name)
                ?.options.map(({ name_en }) => name_en) ?? [];

            return [
              name,
              filterOptions.filter((option) => names.includes(option)).sort(),
            ];
          }),
        );
        const detailStates = details.map(
          ({ titleId, title_middle, title_sub, specification, note }) => {
            const ko: DetailText = {
              title_middle,
              title_sub,
              specification: specification
                ? JSON.stringify(specification)
                : null,
              note,
            };
            const en: DetailText = {
              title_middle: normalizeEnglishProductDetailTitle(title_middle),
              title_sub: normalizeEnglishProductDetailTitle(title_sub),
              specification: normalizeEnglishProductDetailSpecification(
                ko.specification,
              ),
              note,
            };

            return {
              titleId,
              ...ko,
              translations: [
                { locale: 'en', ...en },
                { locale: 'ko', ...ko },
              ],
            };
          },
        );

        return [slug, { categoryName, options, details: detailStates }];
      }),
  );
}

async function readTargetState(restorePath: string | undefined) {
  if (!restorePath) {
    return buildSeedState();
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

const summarizeDetail = ({ title_sub, specification }: DetailState) =>
  `${title_sub}: ${specification}`;

/** Prints the differences and returns the slugs that need a write. */
function printPlan(current: SpecState, target: SpecState) {
  console.log(`Database: ${getDatabaseLabel()}\n`);

  const changedSlugs = Object.entries(current).flatMap(([slug, before]) => {
    const after = target[slug];

    if (!after) {
      console.warn(`  No target values, skipped: ${slug}`);
      return [];
    }

    const changedFilters = Object.keys(after.options).filter(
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
      const changedLines = [
        ...beforeLines
          .filter((line) => !afterLines.includes(line))
          .map((line) => `    - ${line}`),
        ...afterLines
          .filter((line) => !beforeLines.includes(line))
          .map((line) => `    + ${line}`),
      ];

      changedLines.forEach((line) => console.log(line));

      if (changedLines.length === 0) {
        console.log('    (titles, notes or English translations differ)');
      }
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
  const filePath = path.join(
    BACKUP_DIR,
    `filter-aligned-specs-${name}-${time}.json`,
  );
  const file: StateFile = { database, products };

  await mkdir(BACKUP_DIR, { recursive: true });
  await writeFile(filePath, `${JSON.stringify(file, null, 2)}\n`);
  console.log(`Backup: ${path.relative(process.cwd(), filePath)}`);
}

async function applyState(target: SpecState, slugs: string[]) {
  await prisma.$transaction(
    async (tx) => {
      const filters = await tx.filter.findMany({
        where: {
          categoryName: { in: CATEGORY_NAMES },
          name: { not: PRODUCT_LINE_FILTER_NAME },
        },
        select: {
          categoryName: true,
          name: true,
          filterOption: { select: { id: true, name_en: true } },
        },
      });
      const optionIds = new Map(
        filters.flatMap(({ categoryName, name, filterOption }) =>
          filterOption.map(({ id, name_en }): [string, number] => [
            `${categoryName}:${name}:${name_en}`,
            id,
          ]),
        ),
      );
      const products = await tx.product.findMany({
        where: {
          category: { slug: { in: CATEGORY_NAMES } },
          slug: { in: slugs },
        },
        select: { id: true, slug: true },
      });

      for (const { id: productId, slug } of products) {
        const { categoryName, options, details } = target[slug];
        const categoryOptionIds = filters
          .filter((filter) => filter.categoryName === categoryName)
          .flatMap(({ filterOption }) => filterOption.map(({ id }) => id));
        const links = Object.entries(options).flatMap(([filter, names]) =>
          names.map((name) => {
            const filterOptionId = optionIds.get(
              `${categoryName}:${filter}:${name}`,
            );

            if (!filterOptionId) {
              throw new Error(`Unknown option "${filter}:${name}" for ${slug}`);
            }

            return { productId, filterOptionId };
          }),
        );

        await tx.productFilterOption.deleteMany({
          where: { productId, filterOptionId: { in: categoryOptionIds } },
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
    { maxWait: 10_000, timeout: 300_000 },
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
