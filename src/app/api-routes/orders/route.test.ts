import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from './route';

const mocks = vi.hoisted(() => ({
  getRequiredUserId: vi.fn(),
  transaction: vi.fn(),
  productFindMany: vi.fn(),
  productColorFindMany: vi.fn(),
  orderCreate: vi.fn(),
  shippingCreate: vi.fn(),
  itemsCreateMany: vi.fn(),
  cartFindFirst: vi.fn(),
  cartDelete: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@shared/lib/api/getRequiredUserId', () => ({
  getRequiredUserId: mocks.getRequiredUserId,
}));
vi.mock('prisma/prismaClientSingleton', () => ({
  default: { $transaction: mocks.transaction },
}));

const tx = {
  product: { findMany: mocks.productFindMany },
  productColor: { findMany: mocks.productColorFindMany },
  order: { create: mocks.orderCreate },
  orderShipping: { create: mocks.shippingCreate },
  orderItem: { createMany: mocks.itemsCreateMany },
  cart: { findFirst: mocks.cartFindFirst },
  cartItem: { deleteMany: mocks.cartDelete },
};
const body = {
  items: [{ productId: 101, quantity: 1 }],
  shipping: {
    recipientName: 'Private Name',
    recipientPhone: '01000000000',
    address1: 'Private Address',
  },
};

const postOrder = (payload: unknown) =>
  POST(
    new Request('http://localhost/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  );

describe('POST /api/orders 주문 상태', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getRequiredUserId.mockResolvedValue('user-1');
    mocks.transaction.mockImplementation(
      async (callback: (client: typeof tx) => unknown) => callback(tx),
    );
    mocks.productFindMany.mockResolvedValue([
      { id: 101, name_en: 'DB Mouse', price: 100_000, discountRate: 0 },
    ]);
    mocks.productColorFindMany.mockResolvedValue([]);
    mocks.orderCreate.mockImplementation(async ({ data }) => ({
      id: 301,
      orderNumber: 'DD-server',
      status: data.status,
    }));
    mocks.cartFindFirst.mockResolvedValue({ id: 1 });
  });

  it.each([undefined, 'CONFIRMED', 'SHIPPED', 'DELIVERED'])(
    '클라이언트가 status=%s를 보내도 결제 전 PENDING 주문으로 만들고 장바구니를 비우지 않는다',
    async (status) => {
      const response = await postOrder({ ...body, status });

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toHaveProperty(
        'items.status',
        'PENDING',
      );
      expect(mocks.orderCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'PENDING' }),
        }),
      );
      expect(mocks.cartDelete).not.toHaveBeenCalled();
    },
  );
});
