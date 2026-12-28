import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from './route';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindUnique: vi.fn(),
  reviewCount: vi.fn(),
  reviewFindMany: vi.fn(),
  colorFindMany: vi.fn(),
}));

vi.mock('server-only', () => ({}));

vi.mock('auth', () => ({ auth: mocks.auth }));

vi.mock('prisma/prismaClientSingleton', () => ({
  default: {
    $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
    user: { findUnique: mocks.userFindUnique },
    color: { findMany: mocks.colorFindMany },
    productReview: {
      count: mocks.reviewCount,
      findMany: mocks.reviewFindMany,
    },
  },
}));

const createdAt = new Date('2026-12-01T00:00:00.000Z');
const review = {
  id: 801,
  rating: 5,
  title: '좋아요',
  content: '배송이 빨라요. 만족합니다.',
  createdAt,
  updatedAt: createdAt,
  adminHiddenAt: null,
  product: {
    id: 1,
    name_ko: '마우스',
    name_en: 'Mouse',
    slug: 'mouse',
    translations: [],
  },
  orderItem: { colorName: null, productColor: null },
  user: { name: '홍길동', email: 'gildong@example.com' },
  ProductReviewImage: [],
};

const getReviews = (query = '') =>
  GET(new Request(`http://localhost/api/admin/reviews${query}`));

describe('GET /api/admin/reviews 작성자 정보', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: 'viewer-1' } });
    mocks.userFindUnique.mockResolvedValue({ role: 'USER' });
    mocks.reviewCount.mockResolvedValue(1);
    mocks.reviewFindMany.mockResolvedValue([review]);
    mocks.colorFindMany.mockResolvedValue([]);
  });

  it('쓰기 권한이 없는 사용자에게는 이름과 이메일 원본을 응답에 담지 않는다', async () => {
    const response = await getReviews();
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).not.toContain('홍길동');
    expect(body).not.toContain('gildong@example.com');
    expect(JSON.parse(body).items.reviews.items[0].user).toEqual({
      name: '홍*동',
      email: 'gi***ng@example.com',
    });
  });

  it('쓰기 권한이 없는 사용자의 검색은 작성자 이름과 이메일을 조건에 넣지 않는다', async () => {
    await getReviews('?keyword=gildong');

    const { where } = mocks.reviewFindMany.mock.calls[0][0];
    expect(where.OR).toContainEqual({ title: { contains: 'gildong' } });
    expect(JSON.stringify(where)).not.toContain('"user"');
    expect(mocks.reviewCount).toHaveBeenCalledWith({ where });
  });

  it('ADMIN에게는 작성자 원본과 작성자 검색을 그대로 제공한다', async () => {
    mocks.userFindUnique.mockResolvedValue({ role: 'ADMIN' });

    const response = await getReviews('?keyword=gildong');
    const { items } = await response.json();

    expect(items.reviews.items[0].user).toEqual(review.user);
    expect(mocks.reviewFindMany.mock.calls[0][0].where.OR).toEqual(
      expect.arrayContaining([
        { user: { email: { contains: 'gildong' } } },
        { user: { name: { contains: 'gildong' } } },
      ]),
    );
  });

  it('로그인하지 않으면 401로 거부하고 상품평을 조회하지 않는다', async () => {
    mocks.auth.mockResolvedValue(null);

    const response = await getReviews();

    expect(response.status).toBe(401);
    expect(mocks.reviewFindMany).not.toHaveBeenCalled();
  });
});
