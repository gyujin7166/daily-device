import { beforeEach, describe, expect, it, vi } from 'vitest';

import { confirmDeliveryByNumber } from './service';

const mocks = vi.hoisted(() => ({
  order: {
    id: 301,
    userId: 'user-1',
    status: 'CONFIRMED',
    deliveryDate: null as Date | null,
  },
  findFirst: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('../../expirePendingOrders', () => ({ expirePendingOrders: vi.fn() }));
vi.mock('prisma/prismaClientSingleton', () => ({
  default: {
    order: {
      findFirst: mocks.findFirst,
      update: mocks.update,
      updateMany: mocks.updateMany,
    },
  },
}));

const confirmDelivery = (userId = 'user-1') =>
  confirmDeliveryByNumber('DD-server', userId);

describe('confirmDeliveryByNumber', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(mocks.order, { status: 'CONFIRMED', deliveryDate: null });
    mocks.findFirst.mockImplementation(async () => ({ ...mocks.order }));
    mocks.update.mockImplementation(async ({ data }) =>
      Object.assign(mocks.order, data),
    );
    mocks.updateMany.mockImplementation(async ({ where, data }) => {
      if (where.status && where.status !== mocks.order.status) {
        return { count: 0 };
      }

      Object.assign(mocks.order, data);
      return { count: 1 };
    });
  });

  it('결제가 확정된 주문을 배송 완료로 바꾸고 배송일을 저장한다', async () => {
    await expect(confirmDelivery()).resolves.toEqual({ message: 'Success' });

    expect(mocks.order.status).toBe('DELIVERED');
    expect(mocks.order.deliveryDate).toBeInstanceOf(Date);
  });

  it('주문을 확인한 직후 취소되었다면 취소 상태를 덮어쓰지 않고 거부한다', async () => {
    mocks.findFirst.mockImplementation(async () => {
      const order = { ...mocks.order };
      mocks.order.status = 'CANCELLED';
      return order;
    });

    await expect(confirmDelivery()).rejects.toMatchObject({ status: 409 });
    expect(mocks.order).toMatchObject({
      status: 'CANCELLED',
      deliveryDate: null,
    });
  });

  it.each(['PENDING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'EXPIRED'])(
    '%s 주문은 배송 완료로 바꾸지 않는다',
    async (status) => {
      mocks.order.status = status;

      await expect(confirmDelivery()).rejects.toMatchObject({ status: 409 });
      expect(mocks.order.status).toBe(status);
    },
  );

  it('다른 사용자의 주문은 거부한다', async () => {
    await expect(confirmDelivery('user-2')).rejects.toMatchObject({
      status: 403,
    });
    expect(mocks.order.status).toBe('CONFIRMED');
  });

  it('존재하지 않는 주문은 404로 거부한다', async () => {
    mocks.findFirst.mockResolvedValue(null);

    await expect(confirmDelivery()).rejects.toMatchObject({ status: 404 });
  });
});
