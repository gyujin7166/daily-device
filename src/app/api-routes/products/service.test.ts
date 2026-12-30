import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getProductsPage } from './service';

type ProductRow = ReturnType<typeof createProduct>;
type ProductWhere = {
  id?: { in: number[] };
  price?: { gte?: number; lte?: number };
  discountRate?: { gt: number };
};

const mocks = vi.hoisted(() => ({
  products: [] as unknown[],
  transaction: vi.fn(),
  count: vi.fn(),
  findMany: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('prisma/prismaClientSingleton', () => ({
  default: {
    $transaction: mocks.transaction,
    product: { count: mocks.count, findMany: mocks.findMany },
  },
}));

const createProduct = (id: number, price: number, discountRate: number) => ({
  id,
  price,
  discountRate,
  name_en: `Product ${id}`,
  name_ko: `상품 ${id}`,
  slug: `product-${id}`,
  description: '',
  productLine: null,
  translations: [],
  category: {
    id: 1,
    name_en: 'Mice',
    name_ko: '마우스',
    slug: 'mice',
    parentId: null,
    displayOrder: 1,
    image_url: null,
    isVisible: true,
    translations: [],
  },
  ProductImage: [],
  productColor: [],
  productFilterOption: [],
});

const findRows = (where: ProductWhere = {}) =>
  (mocks.products as ProductRow[]).filter(
    ({ id, price, discountRate }) =>
      (where.id?.in.includes(id) ?? true) &&
      price >= (where.price?.gte ?? -Infinity) &&
      price <= (where.price?.lte ?? Infinity) &&
      discountRate > (where.discountRate?.gt ?? -Infinity),
  );

const getPage = ({
  minPrice,
  maxPrice,
  page,
  limit,
  sort,
  discountedOnly,
}: {
  minPrice?: number;
  maxPrice?: number;
  page?: number;
  limit?: number;
  sort?: 'price_asc' | 'price_desc';
  discountedOnly?: boolean;
}) =>
  getProductsPage(
    'mice',
    page,
    limit,
    sort,
    [],
    { minPrice, maxPrice },
    {},
    { discountedOnly },
    'ko',
  );

describe('getProductsPage 가격 필터', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // 할인가: 1번 80,000원, 2번 85,000원, 3번 95,000원, 4번 60,000원
    mocks.products = [
      createProduct(1, 100_000, 20),
      createProduct(2, 85_000, 0),
      createProduct(3, 95_000, 0),
      createProduct(4, 120_000, 50),
    ];
    mocks.transaction.mockImplementation((queries: Promise<unknown>[]) =>
      Promise.all(queries),
    );
    mocks.count.mockImplementation(
      async ({ where }: { where?: ProductWhere }) => findRows(where).length,
    );
    mocks.findMany.mockImplementation(
      async ({
        where,
        skip = 0,
        take,
      }: {
        where?: ProductWhere;
        skip?: number;
        take?: number;
      }) =>
        findRows(where).slice(
          skip,
          take === undefined ? undefined : skip + take,
        ),
    );
  });

  it('정가가 상한보다 높아도 할인가가 상한 이하이면 포함한다', async () => {
    const { items, total } = await getPage({ maxPrice: 90_000 });

    expect(items.map(({ id }) => id)).toEqual([1, 2, 4]);
    expect(total).toBe(3);
  });

  it('정가가 하한 이상이어도 할인가가 하한보다 낮으면 제외한다', async () => {
    const { items, total } = await getPage({ minPrice: 90_000 });

    expect(items.map(({ id }) => id)).toEqual([3]);
    expect(total).toBe(1);
  });

  it('할인가가 하한이나 상한과 같으면 포함한다', async () => {
    const { items } = await getPage({ minPrice: 80_000, maxPrice: 85_000 });

    expect(items.map(({ id }) => id)).toEqual([1, 2]);
  });

  it('할인가로 거른 결과를 기준으로 페이지와 전체 개수를 계산한다', async () => {
    const firstPage = await getPage({ maxPrice: 90_000, page: 1, limit: 2 });
    const secondPage = await getPage({ maxPrice: 90_000, page: 2, limit: 2 });

    expect(firstPage.items.map(({ id }) => id)).toEqual([1, 2]);
    expect(firstPage).toMatchObject({ total: 3, hasMore: true });
    expect(secondPage.items.map(({ id }) => id)).toEqual([4]);
    expect(secondPage).toMatchObject({ total: 3, hasMore: false });
  });

  it('할인 상품 필터와 가격순 정렬을 함께 적용한다', async () => {
    const { items } = await getPage({
      maxPrice: 90_000,
      sort: 'price_asc',
      discountedOnly: true,
    });

    expect(items.map(({ id }) => id)).toEqual([4, 1]);
  });

  it('조건에 맞는 상품이 없으면 빈 목록을 반환한다', async () => {
    await expect(getPage({ maxPrice: 10_000 })).resolves.toMatchObject({
      items: [],
      total: 0,
      hasMore: false,
    });
  });

  it('가격 조건이 없으면 모든 상품을 반환한다', async () => {
    const { total } = await getPage({});

    expect(total).toBe(4);
  });
});
