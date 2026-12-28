import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getReviewUploadFolderData } from './service';

const mocks = vi.hoisted(() => ({ findFirst: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('prisma/prismaClientSingleton', () => ({
  default: { orderItem: { findFirst: mocks.findFirst } },
}));

describe('상품평 이미지 업로드 권한', () => {
  let orderStatus: string;

  beforeEach(() => {
    vi.clearAllMocks();
    // 조회 조건에 주문 상태가 있으면 실제 DB처럼 상태가 다른 주문을 제외한다.
    mocks.findFirst.mockImplementation(async ({ where }) => {
      const requiredStatus = where.order.status;
      return requiredStatus && requiredStatus !== orderStatus
        ? null
        : { id: 1, product: { slug: 'mouse' } };
    });
  });

  it('배송 완료된 본인 주문이면 업로드 폴더 정보를 반환한다', async () => {
    orderStatus = 'DELIVERED';

    await expect(getReviewUploadFolderData('user-1', 1)).resolves.toEqual({
      orderItemId: 1,
      productSlug: 'mouse',
    });
    expect(mocks.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 1,
      order: { userId: 'user-1' },
    });
  });

  it.each(['PENDING', 'CONFIRMED', 'CANCELLED'])(
    '%s 주문이면 업로드를 허용하지 않는다',
    async (status) => {
      orderStatus = status;

      await expect(
        getReviewUploadFolderData('user-1', 1),
      ).rejects.toMatchObject({ status: 404 });
    },
  );
});
