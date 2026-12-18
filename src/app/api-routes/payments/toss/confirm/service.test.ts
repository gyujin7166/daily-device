import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConflictError } from '@shared/lib/errors/httpError';

import { confirmTossPaymentForUser } from './service';

const mocks = vi.hoisted(() => ({
  findOrder: vi.fn(),
  findCurrentOrder: vi.fn(),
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
    order: { findFirst: mocks.findOrder, findUnique: mocks.findCurrentOrder },
    $transaction: mocks.transaction,
  },
}));

const params = {
  userId: 'user-1',
  paymentKey: 'test-payment-key',
  orderId: 'DD-server',
  amountValue: 160_000,
  secretKey: 'test-only-secret',
};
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
  payment: null,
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

describe('Toss confirm purchase summary', () => {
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
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          paymentKey: 'private-payment-key',
          totalAmount: 160_000,
          status: 'DONE',
          customerName: 'Private Customer',
        }),
      ),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const confirmUrl = 'https://api.tosspayments.com/v1/payments/confirm';
  const cancelUrl =
    'https://api.tosspayments.com/v1/payments/test-payment-key/cancel';
  const getFetchCall = (url: string) =>
    vi.mocked(fetch).mock.calls.find(([calledUrl]) => calledUrl === url);
  const mockCancelResponse = (response: Response) =>
    vi
      .mocked(fetch)
      .mockImplementation(async (url) =>
        url === cancelUrl
          ? response
          : Response.json({ paymentKey: 'test-payment-key', status: 'DONE' }),
      );

  it('승인 요청에 paymentKey 멱등키를 보내 재요청이 중복 승인되지 않게 한다', async () => {
    await confirmTossPaymentForUser(params);
    expect(getFetchCall(confirmUrl)?.[1]?.headers).toMatchObject({
      'Idempotency-Key': 'test-payment-key',
    });
  });

  const idempotentProcessingResponse = () =>
    Response.json(
      {
        code: 'IDEMPOTENT_REQUEST_PROCESSING',
        message: '이전 요청이 처리 중입니다.',
      },
      { status: 409 },
    );
  const countConfirmCalls = () =>
    vi
      .mocked(fetch)
      .mock.calls.filter(([calledUrl]) => calledUrl === confirmUrl).length;

  it('같은 결제의 이전 승인 요청이 처리 중이면 같은 멱등키로 다시 요청해 결과를 받는다', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(fetch)
        .mockResolvedValueOnce(idempotentProcessingResponse())
        .mockResolvedValueOnce(
          Response.json({ paymentKey: 'test-payment-key', status: 'DONE' }),
        );

      const resultPromise = confirmTossPaymentForUser(params);
      await vi.runAllTimersAsync();
      const result = await resultPromise;

      expect(result).toEqual({
        status: 200,
        body: { items: summary, message: 'Payment confirmed' },
      });
      expect(countConfirmCalls()).toBe(2);
      for (const [calledUrl, init] of vi.mocked(fetch).mock.calls) {
        expect(calledUrl).toBe(confirmUrl);
        expect(init?.headers).toMatchObject({
          'Idempotency-Key': 'test-payment-key',
        });
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('재요청 뒤에도 처리 중이면 더 기다리지 않고 Toss 응답을 전달하며 주문을 바꾸지 않는다', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(fetch).mockImplementation(async () =>
        idempotentProcessingResponse(),
      );

      const resultPromise = confirmTossPaymentForUser(params);
      await vi.runAllTimersAsync();
      const result = await resultPromise;

      expect(result.status).toBe(409);
      expect(result.body.message).toBe('이전 요청이 처리 중입니다.');
      expect(countConfirmCalls()).toBe(3);
      expect(mocks.transaction).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('처리 중이 아닌 Toss 409 응답은 재요청하지 않는다', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json(
        {
          code: 'ALREADY_PROCESSED_PAYMENT',
          message: '이미 처리된 결제입니다.',
        },
        { status: 400 },
      ),
    );

    const result = await confirmTossPaymentForUser(params);

    expect(result.status).toBe(400);
    expect(countConfirmCalls()).toBe(1);
  });

  it('승인 후 DB 저장이 실패하고 주문이 확정되지 않았다면 결제를 취소한다', async () => {
    mocks.transaction.mockRejectedValue(new Error('DB failed'));
    mocks.findCurrentOrder.mockResolvedValue({
      status: 'PENDING',
      payment: null,
    });
    mockCancelResponse(Response.json({ status: 'CANCELED' }));

    await expect(confirmTossPaymentForUser(params)).rejects.toMatchObject({
      status: 500,
      message: 'Order could not be confirmed. The payment was cancelled.',
      code: 'PAYMENT_CANCELLED',
    });
    const cancelCall = getFetchCall(cancelUrl);
    expect(cancelCall?.[1]).toMatchObject({
      method: 'POST',
      headers: expect.objectContaining({
        'Idempotency-Key': 'test-payment-key',
      }),
    });
    expect(JSON.parse(String(cancelCall?.[1]?.body))).toHaveProperty(
      'cancelReason',
    );
  });

  it('승인 중 주문이 만료되어 확정할 수 없으면 결제를 취소하고 409로 응답한다', async () => {
    mocks.updateOrders.mockResolvedValue({ count: 0 });
    mocks.findCurrentOrder.mockResolvedValue({
      status: 'EXPIRED',
      payment: null,
    });
    mockCancelResponse(Response.json({ status: 'CANCELED' }));

    await expect(confirmTossPaymentForUser(params)).rejects.toMatchObject({
      status: 409,
      message: 'Order could not be confirmed. The payment was cancelled.',
      code: 'PAYMENT_CANCELLED',
    });
    expect(getFetchCall(cancelUrl)).toBeDefined();
  });

  it('동시 요청이 같은 결제로 먼저 확정했다면 취소하지 않고 성공으로 응답한다', async () => {
    mocks.transaction.mockRejectedValue(
      new ConflictError('Invalid order status'),
    );
    mocks.findCurrentOrder.mockResolvedValue({
      status: 'CONFIRMED',
      payment: { paymentKey: 'test-payment-key' },
    });

    const result = await confirmTossPaymentForUser(params);

    expect(result).toEqual({
      status: 200,
      body: { items: summary, message: 'Order already confirmed' },
    });
    expect(getFetchCall(cancelUrl)).toBeUndefined();
  });

  it('주문 상태를 다시 확인할 수 없으면 정상 결제를 취소하지 않도록 원래 에러만 반환한다', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    mocks.transaction.mockRejectedValue(new Error('DB failed'));
    mocks.findCurrentOrder.mockRejectedValue(new Error('DB down'));

    await expect(confirmTossPaymentForUser(params)).rejects.toThrow(
      'DB failed',
    );
    expect(getFetchCall(cancelUrl)).toBeUndefined();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('manual check required'),
      { orderNumber: 'DD-server' },
    );
    consoleError.mockRestore();
  });

  it('결제 취소까지 실패하면 수동 환불이 필요하다고 기록하고 원래 에러를 반환한다', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    mocks.transaction.mockRejectedValue(new Error('DB failed'));
    mocks.findCurrentOrder.mockResolvedValue({
      status: 'PENDING',
      payment: null,
    });
    mockCancelResponse(
      Response.json({ message: 'cancel failed' }, { status: 500 }),
    );

    await expect(confirmTossPaymentForUser(params)).rejects.toThrow(
      'DB failed',
    );
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('manual refund required'),
      { orderNumber: 'DD-server' },
    );
    consoleError.mockRestore();
  });

  it('Toss 승인과 DB 확정 후 raw payload 없이 비식별 요약을 반환한다', async () => {
    const result = await confirmTossPaymentForUser(params);
    expect(result).toEqual({
      status: 200,
      body: { items: summary, message: 'Payment confirmed' },
    });
    expect(mocks.updateOrders).toHaveBeenCalledWith({
      where: { id: 301, status: 'PENDING' },
      data: { status: 'CONFIRMED' },
    });
    expect(mocks.upsertPayment).toHaveBeenCalledOnce();
    expect(mocks.deleteCartItems).toHaveBeenCalledWith({
      where: { cartId: 10, OR: [{ productId: 101, productColorId: 201 }] },
    });
  });

  it('이미 확정된 주문도 같은 요약을 반환하고 외부 승인을 반복하지 않는다', async () => {
    mocks.findOrder.mockResolvedValue({ ...order, status: 'CONFIRMED' });
    const result = await confirmTossPaymentForUser(params);
    expect(result).toEqual({
      status: 200,
      body: { items: summary, message: 'Order already confirmed' },
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('amount 불일치는 승인 전에 실패한다', async () => {
    await expect(
      confirmTossPaymentForUser({ ...params, amountValue: 1 }),
    ).rejects.toThrow('Amount mismatch');
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('다른 사용자의 주문은 승인 전에 거부한다', async () => {
    await expect(
      confirmTossPaymentForUser({ ...params, userId: 'other-user' }),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('Toss upstream 실패는 주문을 확정하지 않는다', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({ message: 'Rejected' }, { status: 400 }),
    );
    const result = await confirmTossPaymentForUser(params);
    expect(result.status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(result.body.items).not.toHaveProperty('orderNumber');
  });

  it('buyNow는 확정 후 장바구니를 정리하지 않는다', async () => {
    mocks.findOrder.mockResolvedValue({ ...order, isBuyNow: true });
    const result = await confirmTossPaymentForUser(params);
    expect(result.body.items).toEqual(summary);
    expect(mocks.findCart).not.toHaveBeenCalled();
    expect(mocks.deleteCartItems).not.toHaveBeenCalled();
  });
});
