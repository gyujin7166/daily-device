import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from './route';

const mocks = vi.hoisted(() => ({
  orderStatus: 'DELIVERED',
  orderItemFindFirst: vi.fn(),
  reviewUpsert: vi.fn(),
  imageCreateMany: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('auth', () => ({ auth: vi.fn() }));
vi.mock('@shared/lib/api/getRequiredUserId', () => ({
  getRequiredUserId: vi.fn().mockResolvedValue('user-1'),
}));
vi.mock('prisma/prismaClientSingleton', () => ({
  default: {
    orderItem: { findFirst: mocks.orderItemFindFirst },
    $transaction: (callback: (tx: unknown) => unknown) =>
      callback({
        productReview: {
          findFirst: vi.fn().mockResolvedValue(null),
          upsert: mocks.reviewUpsert,
        },
        productReviewImage: {
          deleteMany: vi.fn(),
          createMany: mocks.imageCreateMany,
        },
        orderItem: { update: vi.fn() },
      }),
  },
}));

const ownImageUrl =
  'https://res.cloudinary.com/test-cloud/image/upload/v1/reviews/mouse/1/a.jpg';
const validBody = {
  orderItemId: 1,
  rating: 5,
  title: '좋아요',
  content: '배송이 빠르고 만족합니다.',
  images: [{ image_url: ownImageUrl, order: 0 }],
};

const postReview = (overrides: Record<string, unknown> = {}) =>
  POST(
    new Request('http://localhost/api/product-reviews', {
      method: 'POST',
      body: JSON.stringify({ ...validBody, ...overrides }),
    }),
  );

describe('POST /api/product-reviews', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubGlobal('fetch', mocks.fetch);
    mocks.fetch.mockResolvedValue(new Response(null, { status: 404 }));
    mocks.orderStatus = 'DELIVERED';
    // 조회 조건에 주문 상태가 있으면 실제 DB처럼 상태가 다른 주문을 제외한다.
    mocks.orderItemFindFirst.mockImplementation(async ({ where }) => {
      const requiredStatus = where.order.status;
      return requiredStatus && requiredStatus !== mocks.orderStatus
        ? null
        : { id: 1, productId: 101, ProductReview: [] };
    });
    mocks.reviewUpsert.mockImplementation(async ({ create }) => ({
      id: 1,
      ...create,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('배송 완료된 본인 주문의 상품평을 저장한다', async () => {
    const response = await postReview();

    expect(response.status).toBe(200);
    expect(mocks.orderItemFindFirst.mock.calls[0][0].where).toMatchObject({
      id: 1,
      order: { userId: 'user-1' },
    });
    expect(mocks.reviewUpsert.mock.calls[0][0].create).toMatchObject({
      userId: 'user-1',
      productId: 101,
      rating: 5,
    });
    expect(mocks.imageCreateMany.mock.calls[0][0].data).toMatchObject([
      { image_url: ownImageUrl, order: 0 },
    ]);
  });

  it.each(['PENDING', 'CONFIRMED', 'SHIPPED', 'CANCELLED', 'EXPIRED'])(
    '%s 주문에는 상품평을 저장하지 않는다',
    async (orderStatus) => {
      mocks.orderStatus = orderStatus;

      const response = await postReview();

      expect(response.status).toBe(403);
      expect(mocks.reviewUpsert).not.toHaveBeenCalled();
    },
  );

  it.each([
    'http://169.254.169.254/latest/meta-data',
    'http://localhost:3000/api/orders',
    'https://res.cloudinary.com/other-cloud/image/upload/a.jpg',
    'https://res.cloudinary.com/test-cloud/image/fetch/https://evil.example/a.jpg',
    'https://res.cloudinary.com.evil.example/test-cloud/image/upload/a.jpg',
    'http://res.cloudinary.com/test-cloud/image/upload/a.jpg',
    'not-a-url',
  ])('허용하지 않는 이미지 주소(%s)는 요청하지 않고 거부한다', async (url) => {
    const response = await postReview({
      images: [{ image_url: url, order: 0 }],
    });

    expect(response.status).toBe(400);
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.reviewUpsert).not.toHaveBeenCalled();
  });

  it.each([
    ['정수가 아닌 평점', { rating: 4.5 }],
    ['한 글자 제목', { title: ' 좋 ' }],
    ['100자를 넘는 제목', { title: '가'.repeat(101) }],
    ['10자 미만 내용', { content: '짧은 내용' }],
    ['1000자를 넘는 내용', { content: '가'.repeat(1001) }],
  ])('%s은 저장하지 않고 400으로 거부한다', async (_name, overrides) => {
    const response = await postReview(overrides);

    expect(response.status).toBe(400);
    expect(mocks.reviewUpsert).not.toHaveBeenCalled();
  });
});
