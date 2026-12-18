import { beforeEach, describe, expect, it, vi } from 'vitest';

import { confirmDemoPaymentForUser } from './service';

const mocks = vi.hoisted(() => ({
  findOrder: vi.fn(),
  transaction: vi.fn(),
  updateOrders: vi.fn(),
  upsertPayment: vi.fn(),
  findCart: vi.fn(),
  deleteCartItems: vi.fn(),
  expire: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@app/api-routes/orders/expirePendingOrders', () => ({
  expirePendingOrders: mocks.expire,
}));
vi.mock('prisma/prismaClientSingleton', () => ({
  default: {
    order: { findFirst: mocks.findOrder },
    $transaction: mocks.transaction,
  },
}));

const params = { userId: 'user-1', orderNumber: 'DD-server' };
const order = {
  id: 301,
  userId: 'user-1',
  orderNumber: 'DD-server',
  status: 'PENDING',
  isBuyNow: false,
  orderItems: [
    {
      productId: 101,
      productColorId: 201,
      productName: 'DB Mouse',
      colorName: 'Black',
      price: 80_000,
      quantity: 2,
    },
  ],
};
const summary = {
  orderNumber: 'DD-server',
  status: 'CONFIRMED',
  totalAmount: 160_000,
  items: [
    {
      productId: 101,
      productName: 'DB Mouse',
      colorName: 'Black',
      price: 80_000,
      quantity: 2,
    },
  ],
};

describe('데모 결제 확정', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findOrder.mockResolvedValue(order);
    mocks.updateOrders.mockResolvedValue({ count: 1 });
    mocks.findCart.mockResolvedValue({ id: 10 });
    mocks.transaction.mockImplementation(
      async (callback: (tx: unknown) => unknown) =>
        callback({
          order: { updateMany: mocks.updateOrders },
          orderPayment: { upsert: mocks.upsertPayment },
          cart: { findFirst: mocks.findCart },
          cartItem: { deleteMany: mocks.deleteCartItems },
        }),
    );
  });

  it('본인의 PENDING 주문을 확정하고 DEMO 결제 기록을 남긴다', async () => {
    const result = await confirmDemoPaymentForUser(params);

    expect(result).toEqual({ items: summary, message: 'Payment confirmed' });
    expect(mocks.updateOrders).toHaveBeenCalledWith({
      where: { id: 301, status: 'PENDING' },
      data: { status: 'CONFIRMED' },
    });
    expect(mocks.upsertPayment).toHaveBeenCalledWith({
      where: { orderId: 301 },
      create: expect.objectContaining({
        orderId: 301,
        provider: 'DEMO',
        paymentKey: 'demo_DD-server',
        totalAmount: 160_000,
      }),
      update: expect.objectContaining({
        provider: 'DEMO',
        paymentKey: 'demo_DD-server',
      }),
    });
    expect(mocks.deleteCartItems).toHaveBeenCalledWith({
      where: { cartId: 10, OR: [{ productId: 101, productColorId: 201 }] },
    });
  });

  it('buyNow 주문은 확정 후 장바구니를 정리하지 않는다', async () => {
    mocks.findOrder.mockResolvedValue({ ...order, isBuyNow: true });
    await confirmDemoPaymentForUser(params);
    expect(mocks.upsertPayment).toHaveBeenCalledOnce();
    expect(mocks.deleteCartItems).not.toHaveBeenCalled();
  });

  it('이미 확정된 주문은 다시 기록하지 않고 같은 요약을 반환한다', async () => {
    mocks.findOrder.mockResolvedValue({ ...order, status: 'CONFIRMED' });
    const result = await confirmDemoPaymentForUser(params);
    expect(result).toEqual({
      items: summary,
      message: 'Order already confirmed',
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('없는 주문은 거부한다', async () => {
    mocks.findOrder.mockResolvedValue(null);
    await expect(confirmDemoPaymentForUser(params)).rejects.toThrow(
      'Order not found',
    );
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('다른 사용자의 주문은 거부한다', async () => {
    await expect(
      confirmDemoPaymentForUser({ ...params, userId: 'other-user' }),
    ).rejects.toThrow('Forbidden');
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each(['EXPIRED', 'CANCELLED', 'SHIPPED', 'DELIVERED'])(
    '%s 주문은 확정하지 않는다',
    async (status) => {
      mocks.findOrder.mockResolvedValue({ ...order, status });
      await expect(confirmDemoPaymentForUser(params)).rejects.toThrow(
        'Invalid order status',
      );
      expect(mocks.transaction).not.toHaveBeenCalled();
    },
  );

  it('조회 후 다른 요청이 먼저 상태를 바꿨다면 결제 기록 없이 거부한다', async () => {
    mocks.updateOrders.mockResolvedValue({ count: 0 });
    await expect(confirmDemoPaymentForUser(params)).rejects.toThrow(
      'Invalid order status',
    );
    expect(mocks.upsertPayment).not.toHaveBeenCalled();
    expect(mocks.deleteCartItems).not.toHaveBeenCalled();
  });
});
