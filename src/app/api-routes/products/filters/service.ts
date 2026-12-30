import 'server-only';

import { cache } from 'react';

import type {
  FilterWithOptions,
  ProductColorFilterOption,
} from '@entities/product/model/types';

import {
  getTranslationContext,
  pickTranslation,
} from '@shared/lib/i18n/translation';
import { getProductPriceInfo } from '@shared/lib/price/discount';

import prisma from 'prisma/prismaClientSingleton';

export const getProductCategoryBySlug = cache(
  async (categorySlug: string, localeValue?: string) => {
    const { locale, localeFallbacks } = getTranslationContext(localeValue);
    const category = await prisma.productCategory.findUnique({
      where: {
        slug: categorySlug,
      },
      select: {
        id: true,
        name_en: true,
        translations: {
          where: { locale: { in: localeFallbacks } },
          select: { locale: true, name: true },
        },
      },
    });

    return category
      ? {
          id: category.id,
          name:
            pickTranslation(category.translations, locale)?.name ??
            category.name_en,
        }
      : null;
  },
);

export async function getFilterList(
  categoryName: string,
  localeValue?: string,
): Promise<FilterWithOptions[]> {
  const { locale, localeFallbacks } = getTranslationContext(localeValue);
  const filters = await prisma.filter.findMany({
    select: {
      id: true,
      name: true,
      categoryName: true,
      translations: {
        where: { locale: { in: localeFallbacks } },
        select: {
          locale: true,
          name: true,
        },
      },
      filterOption: {
        select: {
          id: true,
          filterId: true,
          name_ko: true,
          name_en: true,
          categoryName: true,
          translations: {
            where: { locale: { in: localeFallbacks } },
            select: {
              locale: true,
              name: true,
            },
          },
        },
      },
    },
    where: {
      categoryName,
    },
  });

  return filters.map((filter) => {
    const filterTranslation = pickTranslation(filter.translations, locale);

    return {
      id: filter.id,
      name: filterTranslation?.name ?? filter.name,
      categoryName: filter.categoryName,
      filterOption: filter.filterOption.map((option) => {
        const optionTranslation = pickTranslation(option.translations, locale);

        return {
          id: option.id,
          filterId: option.filterId,
          name_ko: optionTranslation?.name ?? option.name_ko,
          name_en: option.name_en,
          categoryName: option.categoryName,
        };
      }),
    };
  });
}

export async function getProductPriceRange(categorySlug: string) {
  const products = await prisma.product.findMany({
    where: {
      category: {
        slug: categorySlug,
      },
    },
    select: {
      price: true,
      discountRate: true,
    },
  });

  if (products.length === 0) {
    return { minPrice: 0, maxPrice: 0 };
  }

  const prices = products.map(
    (product) =>
      getProductPriceInfo(Number(product.price), product.discountRate).price,
  );

  return {
    minPrice: Math.min(...prices),
    maxPrice: Math.max(...prices),
  };
}

export async function getProductColorFilterOptions(
  categorySlug: string,
  localeValue?: string,
): Promise<ProductColorFilterOption[]> {
  const { locale, localeFallbacks } = getTranslationContext(localeValue);
  const productColors = await prisma.productColor.findMany({
    where: {
      product: {
        category: {
          slug: categorySlug,
        },
      },
    },
    distinct: ['colorId'],
    orderBy: {
      colorId: 'asc',
    },
    select: {
      colorId: true,
      color: {
        select: {
          id: true,
          name: true,
          hex: true,
          translations: {
            where: { locale: { in: localeFallbacks } },
            select: {
              locale: true,
              name: true,
            },
          },
        },
      },
    },
  });

  return productColors.map(({ color }) => {
    const colorTranslation = pickTranslation(color.translations, locale);

    return {
      id: color.id,
      name: colorTranslation?.name ?? color.name,
      hex: color.hex,
    };
  });
}
