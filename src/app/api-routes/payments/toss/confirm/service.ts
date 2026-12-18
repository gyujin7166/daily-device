import 'server-only';

import { OrderStatus } from '@prisma/client';

import {
  buildConfirmedPurchaseSummary,
  confirmPendingOrder,
} from '@app/api-routes/orders/confirmPendingOrder';
import { expirePendingOrders } from '@app/api-routes/orders/expirePendingOrders';

import type { OrderPurchaseSummary } from '@entities/order/model/types';

import { API_ERROR_CODE } from '@shared/constants/apiErrorCode';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  HttpError,
  NotFoundError,
} from '@shared/lib/errors/httpError';
import type { ApiResponse } from '@shared/types/api';

import prisma from 'prisma/prismaClientSingleton';

import {
  TOSS_PAYMENTS_API_URL,
  buildTossHeaders,
  getStringValue,
  parseJsonRecord,
  requestTossPaymentCancel,
} from '../tossPaymentsClient';

import type { Prisma } from '@prisma/client';

const PAYMENT_CANCELLED_MESSAGE =
  'Order could not be confirmed. The payment was cancelled.';

/**
 * 같은 멱등키의 이전 요청이 아직 처리 중일 때 Toss가 돌려주는 코드다.
 * 같은 키로 다시 요청하면 이전 요청의 결과를 받으므로, 짧게 기다렸다가 재요청한다.
 */
const IDEMPOTENT_REQUEST_PROCESSING = 'IDEMPOTENT_REQUEST_PROCESSING';
const IDEMPOTENT_RETRY_DELAYS_MS = [1_000, 2_000];

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

type TossConfirmResult = {
  status: number;
  body: ApiResponse<unknown>;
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
 * 승인 후 확정 실패 보상용 취소다. 승인과 같은 paymentKey를 멱등키로 쓰지만 주소가 달라 승인 요청과 섞이지 않는다.
 */
async function cancelTossPayment(paymentKey: string, secretKey: string) {
  try {
    const { ok } = await requestTossPaymentCancel({
      paymentKey,
      secretKey,
      cancelReason: 'Order confirmation failed',
      idempotencyKey: paymentKey,
    });
    return ok;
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
    API_ERROR_CODE.PAYMENT_CANCELLED,
  );
}

async function requestTossPaymentConfirm({
  paymentKey,
  orderId,
  amount,
  secretKey,
}: {
  paymentKey: string;
  orderId: string;
  amount: number;
  secretKey: string;
}) {
  const request = async () => {
    const response = await fetch(`${TOSS_PAYMENTS_API_URL}/confirm`, {
      method: 'POST',
      headers: buildTossHeaders(secretKey, paymentKey),
      body: JSON.stringify({ paymentKey, orderId, amount }),
    });
    return { response, data: await parseJsonRecord(response) };
  };

  let result = await request();
  for (const delayMs of IDEMPOTENT_RETRY_DELAYS_MS) {
    if (
      result.response.status !== 409 ||
      result.data.code !== IDEMPOTENT_REQUEST_PROCESSING
    ) {
      break;
    }
    await wait(delayMs);
    result = await request();
  }
  return result;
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

  const { response: tossResponse, data } = await requestTossPaymentConfirm({
    paymentKey,
    orderId,
    amount: calculatedAmount,
    secretKey,
  });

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
