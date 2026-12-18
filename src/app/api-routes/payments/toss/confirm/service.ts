import 'server-only';

import { OrderStatus } from '@prisma/client';

import {
  buildConfirmedPurchaseSummary,
  confirmPendingOrder,
} from '@app/api-routes/orders/confirmPendingOrder';
import { expirePendingOrders } from '@app/api-routes/orders/expirePendingOrders';

import type { OrderPurchaseSummary } from '@entities/order/model/types';

import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  HttpError,
  NotFoundError,
} from '@shared/lib/errors/httpError';
import type { ApiResponse } from '@shared/types/api';

import prisma from 'prisma/prismaClientSingleton';

import type { Prisma } from '@prisma/client';

const TOSS_PAYMENTS_API_URL = 'https://api.tosspayments.com/v1/payments';
const PAYMENT_CANCELLED_MESSAGE =
  'Order could not be confirmed. The payment was cancelled.';

type TossConfirmResult = {
  status: number;
  body: ApiResponse<unknown>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const parseJsonRecord = async (
  response: Response,
): Promise<Record<string, unknown>> => {
  const data: unknown = await response.json();
  return isRecord(data) ? data : {};
};

const getStringValue = (data: Record<string, unknown>, key: string) => {
  const value = data[key];
  return typeof value === 'string' ? value : undefined;
};

const toJsonPayload = (data: Record<string, unknown>): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(data));

const buildPaymentData = (
  data: Record<string, unknown>,
  paymentKey: string,
  calculatedAmount: number,
) => ({
  provider: 'TOSS',
  paymentKey: getStringValue(data, 'paymentKey') ?? paymentKey,
  orderName: getStringValue(data, 'orderName') ?? null,
  method: getStringValue(data, 'method') ?? null,
  status: getStringValue(data, 'status') ?? null,
  totalAmount:
    typeof data.totalAmount === 'number' ? data.totalAmount : calculatedAmount,
  requestedAt:
    typeof data.requestedAt === 'string' ? new Date(data.requestedAt) : null,
  approvedAt:
    typeof data.approvedAt === 'string' ? new Date(data.approvedAt) : null,
  rawPayload: toJsonPayload(data),
});

/**
 * Toss 멱등키는 API 키·주소·메서드 조합으로 구분되므로 승인과 취소에 같은 paymentKey를 써도 서로 섞이지 않는다.
 * 같은 키의 재요청에는 Toss가 첫 응답을 돌려줘 새로고침·중복 요청이 이중 처리되지 않는다.
 */
const buildTossHeaders = (secretKey: string, idempotencyKey: string) => ({
  Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`,
  'Content-Type': 'application/json',
  'Idempotency-Key': idempotencyKey,
});

async function cancelTossPayment(paymentKey: string, secretKey: string) {
  try {
    const response = await fetch(
      `${TOSS_PAYMENTS_API_URL}/${encodeURIComponent(paymentKey)}/cancel`,
      {
        method: 'POST',
        headers: buildTossHeaders(secretKey, paymentKey),
        body: JSON.stringify({ cancelReason: 'Order confirmation failed' }),
      },
    );
    return response.ok;
  } catch {
    return false;
  }
}

async function findCurrentOrderPayment(orderId: number) {
  try {
    return await prisma.order.findUnique({
      where: { id: orderId },
      select: { status: true, payment: { select: { paymentKey: true } } },
    });
  } catch {
    return undefined;
  }
}

/**
 * Toss 승인 후 주문 확정에 실패했을 때의 보상 처리다.
 * 같은 결제로 이미 확정된 주문(동시 요청)은 성공으로 보고, 확정되지 않은 것이 확인된 경우에만 결제를 취소한다.
 * 상태를 확인할 수 없으면 정상 주문의 결제를 취소할 위험이 있어 취소하지 않고 수동 확인 대상으로 남긴다.
 */
async function recoverFromConfirmFailure({
  error,
  orderId,
  orderNumber,
  paymentKey,
  secretKey,
  purchaseSummary,
}: {
  error: unknown;
  orderId: number;
  orderNumber: string;
  paymentKey: string;
  secretKey: string;
  purchaseSummary: OrderPurchaseSummary;
}): Promise<TossConfirmResult> {
  const currentOrder = await findCurrentOrderPayment(orderId);

  if (currentOrder === undefined) {
    console.error(
      '[toss confirm] order state unknown after confirm failure, manual check required',
      { orderNumber },
    );
    throw error;
  }

  if (
    currentOrder?.status === OrderStatus.CONFIRMED &&
    currentOrder.payment?.paymentKey === paymentKey
  ) {
    return {
      status: 200,
      body: { items: purchaseSummary, message: 'Order already confirmed' },
    };
  }

  const isCancelled = await cancelTossPayment(paymentKey, secretKey);
  if (!isCancelled) {
    console.error(
      '[toss confirm] payment cancel failed, manual refund required',
      { orderNumber },
    );
    throw error;
  }

  throw new HttpError(
    error instanceof HttpError ? error.status : 500,
    PAYMENT_CANCELLED_MESSAGE,
  );
}

export async function confirmTossPaymentForUser({
  userId,
  paymentKey,
  orderId,
  amountValue,
  secretKey,
}: {
  userId: string;
  paymentKey: string;
  orderId: string;
  amountValue: number;
  secretKey: string;
}): Promise<TossConfirmResult> {
  await expirePendingOrders();

  const order = await prisma.order.findFirst({
    where: { orderNumber: orderId },
    include: { orderItems: true, payment: true },
  });

  if (!order) {
    throw new NotFoundError('Order not found');
  }

  if (order.userId !== userId) {
    throw new ForbiddenError();
  }

  const purchaseSummary = buildConfirmedPurchaseSummary(order);
  const calculatedAmount = purchaseSummary.totalAmount;

  if (order.status === OrderStatus.CONFIRMED) {
    return {
      status: 200,
      body: { items: purchaseSummary, message: 'Order already confirmed' },
    };
  }

  if (order.status !== OrderStatus.PENDING) {
    throw new ConflictError('Invalid order status');
  }

  if (amountValue !== calculatedAmount) {
    throw new BadRequestError('Amount mismatch');
  }

  const tossResponse = await fetch(`${TOSS_PAYMENTS_API_URL}/confirm`, {
    method: 'POST',
    headers: buildTossHeaders(secretKey, paymentKey),
    body: JSON.stringify({
      paymentKey,
      orderId,
      amount: calculatedAmount,
    }),
  });

  const data = await parseJsonRecord(tossResponse);

  if (!tossResponse.ok) {
    const upstreamMessage =
      typeof data.message === 'string' ? data.message : 'Toss confirm failed';
    return {
      status: tossResponse.status,
      body: { items: data, message: upstreamMessage },
    };
  }

  try {
    await prisma.$transaction((tx) =>
      confirmPendingOrder(
        tx,
        order,
        buildPaymentData(data, paymentKey, calculatedAmount),
      ),
    );
  } catch (error) {
    return recoverFromConfirmFailure({
      error,
      orderId: order.id,
      orderNumber: order.orderNumber,
      paymentKey,
      secretKey,
      purchaseSummary,
    });
  }

  return {
    status: 200,
    body: { items: purchaseSummary, message: 'Payment confirmed' },
  };
}
