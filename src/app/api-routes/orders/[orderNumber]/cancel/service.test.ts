import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cancelOrderByNumber } from './service';

const mocks = vi.hoisted(() => ({
  findOrder: vi.fn(),
  findCurrentOrder: vi.fn(),
  transaction: vi.fn(),
  updateOrders: vi.fn(),
  updatePayments: vi.fn(),
  expire: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('../../expirePendingOrders', () => ({
  expirePendingOrders: mocks.expire,
}));
vi.mock('prisma/prismaClientSingleton', () => ({
  default: {
    order: { findFirst: mocks.findOrder, findUnique: mocks.findCurrentOrder },
    $transaction: mocks.transaction,
  },
}));

const cancelUrl =
  'https://api.tosspayments.com/v1/payments/toss-payment-key/cancel';
const options = { tossSecretKey: 'test-only-secret' };
const tossOrder = {
  id: 301,
  userId: 'user-1',
  status: 'CONFIRMED',
  payment: { provider: 'TOSS', paymentKey: 'toss-payment-key' },
};

type TestOrder = Omit<typeof tossOrder, 'payment'> & {
  payment: { provider: string; paymentKey: string } | null;
};

const cancel = (
  order: TestOrder = tossOrder,
  cancelOptions: { tossSecretKey?: string } = options,
) => {
  mocks.findOrder.mockResolvedValue(order);
  return cancelOrderByNumber('DD-server', 'user-1', cancelOptions);
};

describe('주문 취소와 결제 환불', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.updateOrders.mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation(
      async (callback: (tx: unknown) => unknown) =>
        callback({
          order: { updateMany: mocks.updateOrders },
          orderPayment: { updateMany: mocks.updatePayments },
        }),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ status: 'CANCELED' })),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('Toss 결제 주문은 환불을 먼저 요청한 뒤 주문을 취소한다', async () => {
    const result = await cancel();

    expect(result).toEqual({ message: 'Success' });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      cancelUrl,
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: `Basic ${Buffer.from('test-only-secret:').toString('base64')}`,
        }),
      }),
    );
    const [, init] = vi.mocked(fetch).mock.calls[0];
    expect(JSON.parse(String(init?.body))).toHaveProperty('cancelReason');
    expect(vi.mocked(fetch).mock.invocationCallOrder[0]).toBeLessThan(
      mocks.updateOrders.mock.invocationCallOrder[0],
    );
    expect(mocks.updateOrders).toHaveBeenCalledWith({
      where: { id: 301, status: 'CONFIRMED' },
      data: { status: 'CANCELLED' },
    });
    expect(mocks.updatePayments).toHaveBeenCalledWith({
      where: { orderId: 301 },
      data: { status: 'CANCELED' },
    });
  });

  it('이미 Toss에서 환불된 결제는 재시도로 보고 주문 취소를 마무리한다', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json(
        {
          code: 'ALREADY_CANCELED_PAYMENT',
          message: '이미 취소된 결제 입니다.',
        },
        { status: 400 },
      ),
    );

    await expect(cancel()).resolves.toEqual({ message: 'Success' });
    expect(mocks.updateOrders).toHaveBeenCalledOnce();
  });

  it('Toss 환불이 거절되면 주문을 취소하지 않고 에러를 반환한다', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json(
        {
          code: 'NOT_CANCELABLE_PAYMENT',
          message: '취소 할 수 없는 결제 입니다.',
        },
        { status: 403 },
      ),
    );

    await expect(cancel()).rejects.toMatchObject({
      status: 502,
      message: '취소 할 수 없는 결제 입니다.',
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('Toss 요청이 네트워크 오류로 실패하면 주문을 취소하지 않는다', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('fetch failed'));

    await expect(cancel()).rejects.toMatchObject({ status: 502 });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('Toss 비밀 키가 없으면 환불 요청 없이 실패한다', async () => {
    await expect(
      cancel(tossOrder, { tossSecretKey: undefined }),
    ).rejects.toThrow('Missing TOSS_SECRET_KEY');
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['DEMO 결제', { provider: 'DEMO', paymentKey: 'demo_DD-server' }],
    ['결제 기록이 없는 과거', null],
  ])('%s 주문은 외부 환불 없이 취소한다', async (_label, payment) => {
    await expect(cancel({ ...tossOrder, payment })).resolves.toEqual({
      message: 'Success',
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.updateOrders).toHaveBeenCalledOnce();
  });

  it('이미 취소된 주문은 다시 환불하지 않는다', async () => {
    await expect(
      cancel({ ...tossOrder, status: 'CANCELLED' }),
    ).resolves.toEqual({ message: 'Already cancelled' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['PENDING', 'SHIPPED', 'DELIVERED'])(
    '%s 주문은 환불하지 않고 거부한다',
    async (status) => {
      await expect(cancel({ ...tossOrder, status })).rejects.toThrow(
        'Order can only be cancelled when status is CONFIRMED.',
      );
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('환불 후 다른 요청이 먼저 취소했다면 이미 취소됨으로 응답한다', async () => {
    mocks.updateOrders.mockResolvedValue({ count: 0 });
    mocks.findCurrentOrder.mockResolvedValue({ status: 'CANCELLED' });

    await expect(cancel()).resolves.toEqual({ message: 'Already cancelled' });
    expect(mocks.updatePayments).not.toHaveBeenCalled();
  });

  it('환불하는 동안 배송 완료로 바뀐 주문은 취소 상태로 맞추고 배송일을 지운다', async () => {
    mocks.updateOrders.mockImplementation(async ({ where }) => ({
      count: where.status === 'DELIVERED' ? 1 : 0,
    }));
    mocks.findCurrentOrder.mockResolvedValue({ status: 'DELIVERED' });

    await expect(cancel()).resolves.toEqual({ message: 'Success' });
    expect(fetch).toHaveBeenCalledOnce();
    expect(mocks.updateOrders).toHaveBeenLastCalledWith({
      where: { id: 301, status: 'DELIVERED' },
      data: { status: 'CANCELLED', deliveryDate: null },
    });
    expect(mocks.updatePayments).toHaveBeenCalledWith({
      where: { orderId: 301 },
      data: { status: 'CANCELED' },
    });
  });

  it('환불이 없는 주문은 그 사이 배송 완료되었다면 취소하지 않는다', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    mocks.updateOrders.mockImplementation(async ({ where }) => ({
      count: where.status === 'DELIVERED' ? 1 : 0,
    }));
    mocks.findCurrentOrder.mockResolvedValue({ status: 'DELIVERED' });

    await expect(
      cancel({
        ...tossOrder,
        payment: { provider: 'DEMO', paymentKey: 'demo_DD-server' },
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(mocks.updatePayments).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('환불 후 주문 상태가 바뀌어 취소할 수 없으면 수동 확인 로그를 남긴다', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    mocks.updateOrders.mockResolvedValue({ count: 0 });
    mocks.findCurrentOrder.mockResolvedValue({ status: 'SHIPPED' });

    await expect(cancel()).rejects.toMatchObject({ status: 409 });
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('manual check required'),
      { orderNumber: 'DD-server' },
    );
    consoleError.mockRestore();
  });
});
