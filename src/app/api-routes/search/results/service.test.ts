import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getSearchResultPage } from './service';

type ProductRow = ReturnType<typeof createProduct>;
type FindManyArgs = {
  distinct?: string[];
  orderBy?: { price?: 'asc' | 'desc'; name_en?: 'asc' | 'desc' };
  skip?: number;
  take?: number;
};

const mocks = vi.hoisted(() => ({ count: vi.fn(), findMany: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('prisma/prismaClientSingleton', () => ({
  default: { product: { count: mocks.count, findMany: mocks.findMany } },
}));

const createProduct = (id: number, price: number, discountRate: number) => ({
  id,
  price,
  discountRate,
  name_en: `Mouse ${id}`,
  name_ko: `마우스 ${id}`,
  search_keyword: 'mouse',
  slug: `mouse-${id}`,
  description: '',
  productLine: null,
  translations: [],
  category: {
    name_en: 'Mice',
    name_ko: '마우스',
    slug: 'mice',
    displayOrder: 1,
    translations: [],
  },
  ProductImage: [],
  productColor: [],
});

// 할인가: 1번 80,000원, 2번 85,000원, 3번 60,000원
const products: ProductRow[] = [
  createProduct(1, 100_000, 20),
  createProduct(2, 85_000, 0),
  createProduct(3, 120_000, 50),
];

const search = (
  sort: 'price_asc' | 'price_desc' | 'name_desc',
  page = 1,
  limit = 12,
) =>
  getSearchResultPage({
    keyword: 'mouse',
    page,
    limit,
    categories: [],
    sort,
    locale: 'ko',
  });

describe('getSearchResultPage 정렬', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.count.mockResolvedValue(products.length);
    mocks.findMany.mockImplementation(
      async ({ distinct, orderBy, skip = 0, take }: FindManyArgs) => {
        if (distinct) {
          return [{ category: { slug: 'mice' } }];
        }

        const rows = [...products].sort((first, second) => {
          if (orderBy?.price) {
            return orderBy.price === 'asc'
              ? first.price - second.price
              : second.price - first.price;
          }

          if (orderBy?.name_en) {
            return orderBy.name_en === 'asc'
              ? first.id - second.id
              : second.id - first.id;
          }

          return second.id - first.id;
        });

        return rows.slice(skip, take === undefined ? undefined : skip + take);
      },
    );
  });

  it.each([
    { sort: 'price_asc', prices: [60_000, 80_000, 85_000] },
    { sort: 'price_desc', prices: [85_000, 80_000, 60_000] },
  ] as const)(
    '$sort는 화면에 보이는 할인가를 기준으로 정렬한다',
    async ({ sort, prices }) => {
      const { items } = await search(sort);

      expect(items.map(({ price }) => price)).toEqual(prices);
    },
  );

  it('할인가 정렬을 페이지를 나누기 전에 적용한다', async () => {
    const firstPage = await search('price_asc', 1, 2);
    const secondPage = await search('price_asc', 2, 2);

    expect(firstPage.items.map(({ id }) => id)).toEqual([3, 1]);
    expect(firstPage.hasMore).toBe(true);
    expect(secondPage.items.map(({ id }) => id)).toEqual([2]);
    expect(secondPage.hasMore).toBe(false);
  });

  it('이름순 정렬과 페이지 처리는 그대로 유지한다', async () => {
    const { items } = await search('name_desc', 2, 2);

    expect(items.map(({ id }) => id)).toEqual([1]);
  });
});
