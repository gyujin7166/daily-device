import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getProductCategoryBySlug, getProductPriceRange } from './service';

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  productAggregate: vi.fn(),
  productFindMany: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('prisma/prismaClientSingleton', () => ({
  default: {
    productCategory: { findUnique: mocks.findUnique },
    product: {
      aggregate: mocks.productAggregate,
      findMany: mocks.productFindMany,
    },
  },
}));

describe('getProductCategoryBySlug', () => {
  beforeEach(() => {
    mocks.findUnique.mockResolvedValue({
      id: 1,
      name_en: 'Mice',
      name_ko: '마우스',
      translations: [
        { locale: 'ko', name: '번역된 마우스' },
        { locale: 'en', name: 'Translated Mice' },
      ],
    });
  });

  it.each([
    { locale: 'ko', name: '번역된 마우스' },
    { locale: 'en', name: 'Translated Mice' },
  ])('$locale 카테고리 번역을 선택한다', async ({ locale, name }) => {
    await expect(getProductCategoryBySlug('mice', locale)).resolves.toEqual({
      id: 1,
      name,
    });
  });

  it('요청 locale 번역이 없으면 한국어 번역으로 fallback한다', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 1,
      name_en: 'Mice',
      translations: [{ locale: 'ko', name: '마우스' }],
    });

    await expect(getProductCategoryBySlug('mice', 'en')).resolves.toEqual({
      id: 1,
      name: '마우스',
    });
  });

  it('번역이 없으면 기존 기본 필드로 fallback한다', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 1,
      name_en: 'Mice',
      translations: [],
    });

    await expect(getProductCategoryBySlug('mice', 'en')).resolves.toEqual({
      id: 1,
      name: 'Mice',
    });
  });

  it('존재하지 않는 카테고리는 null을 반환한다', async () => {
    mocks.findUnique.mockResolvedValue(null);

    await expect(getProductCategoryBySlug('missing', 'en')).resolves.toBeNull();
  });
});

describe('getProductPriceRange', () => {
  const mockProducts = (
    products: { price: number; discountRate: number }[],
  ) => {
    const prices = products.map(({ price }) => price);

    mocks.productFindMany.mockResolvedValue(products);
    mocks.productAggregate.mockResolvedValue({
      _min: { price: prices.length ? Math.min(...prices) : null },
      _max: { price: prices.length ? Math.max(...prices) : null },
    });
  };

  it('할인가를 기준으로 최소·최대 가격을 계산한다', async () => {
    mockProducts([
      { price: 100_000, discountRate: 20 },
      { price: 85_000, discountRate: 0 },
      { price: 120_000, discountRate: 50 },
    ]);

    await expect(getProductPriceRange('mice')).resolves.toEqual({
      minPrice: 60_000,
      maxPrice: 85_000,
    });
  });

  it('상품이 없으면 0을 반환한다', async () => {
    mockProducts([]);

    await expect(getProductPriceRange('mice')).resolves.toEqual({
      minPrice: 0,
      maxPrice: 0,
    });
  });
});
