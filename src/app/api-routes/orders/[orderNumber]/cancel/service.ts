import 'server-only';

import { OrderStatus } from '@prisma/client';

import { requestTossPaymentCancel } from '@app/api-routes/payments/toss/tossPaymentsClient';

import { API_MESSAGE } from '@shared/constants/apiMessage';
import {
  ConflictError,
  ForbiddenError,
  HttpError,
  InternalServerError,
  NotFoundError,
} from '@shared/lib/errors/httpError';

import prisma from 'prisma/prismaClientSingleton';

import { expirePendingOrders } from '../../expirePendingOrders';

const TOSS_PAYMENT_PROVIDER = 'TOSS';
const TOSS_ALREADY_CANCELED_CODE = 'ALREADY_CANCELED_PAYMENT';
const REFUND_FAILED_MESSAGE = 'Payment refund failed';

type CancelOrderOptions = {
  tossSecretKey?: string;
};

/**
 * 사용자 요청으로 Toss 결제를 전액 취소한다.
 * 일시적 오류 뒤 재시도가 막히지 않도록 멱등키는 붙이지 않고, 중복 취소는 ALREADY_CANCELED_PAYMENT를 성공으로 처리해 막는다.
 */
async function refundTossPayment(paymentKey: string, secretKey: string) {
  let result: Awaited<ReturnType<typeof requestTossPaymentCancel>>;

  try {
    result = await requestTossPaymentCancel({
      paymentKey,
      secretKey,
      cancelReason: 'Customer requested cancellation',
    });
  } catch {
    throw new HttpError(502, REFUND_FAILED_MESSAGE);
  }

  if (result.ok || result.data.code === TOSS_ALREADY_CANCELED_CODE) {
    return;
  }

  const upstreamMessage =
    typeof result.data.message === 'string'
      ? result.data.message
      : REFUND_FAILED_MESSAGE;
  throw new HttpError(502, upstreamMessage);
}

export async function cancelOrderByNumber(
  orderNumber: string,
  userId: string,
  { tossSecretKey }: CancelOrderOptions = {},
) {
  await expirePendingOrders();

  const order = await prisma.order.findFirst({
    where: {
      orderNumber,
    },
    select: {
      id: true,
      status: true,
      userId: true,
      payment: { select: { provider: true, paymentKey: true } },
    },
  });

  if (!order) {
    throw new NotFoundError('Order not found');
  }

  if (order.userId !== userId) {
    throw new ForbiddenError();
  }

  if (order.status === OrderStatus.CANCELLED) {
    return { message: 'Already cancelled' };
  }

  if (order.status !== OrderStatus.CONFIRMED) {
    throw new ConflictError(
      'Order can only be cancelled when status is CONFIRMED.',
    );
  }

  // 환불을 먼저 한다. 환불 후 DB 저장이 실패해도 주문이 CONFIRMED로 남아 다시 취소할 수 있다.
  const tossPayment =
    order.payment?.provider === TOSS_PAYMENT_PROVIDER ? order.payment : null;
  if (tossPayment) {
    if (!tossSecretKey) {
      throw new InternalServerError('Missing TOSS_SECRET_KEY');
    }
    await refundTossPayment(tossPayment.paymentKey, tossSecretKey);
  }

  const isCancelled = await prisma.$transaction(async (tx) => {
    let { count } = await tx.order.updateMany({
      where: { id: order.id, status: OrderStatus.CONFIRMED },
      data: { status: OrderStatus.CANCELLED },
    });

    // 환불을 기다리는 동안 배송 완료로 바뀌었다면, 이미 환불했으므로 취소로 맞춘다.
    if (count === 0 && tossPayment) {
      ({ count } = await tx.order.updateMany({
        where: { id: order.id, status: OrderStatus.DELIVERED },
        data: { status: OrderStatus.CANCELLED, deliveryDate: null },
      }));
    }

    if (count === 0) {
      return false;
    }

    await tx.orderPayment.updateMany({
      where: { orderId: order.id },
      data: { status: 'CANCELED' },
    });
    return true;
  });

  if (isCancelled) {
    return { message: API_MESSAGE.SUCCESS };
  }

  const currentOrder = await prisma.order.findUnique({
    where: { id: order.id },
    select: { status: true },
  });

  if (currentOrder?.status === OrderStatus.CANCELLED) {
    return { message: 'Already cancelled' };
  }

  console.error(
    '[order cancel] order state changed during cancel, manual check required',
    { orderNumber },
  );
  throw new ConflictError(
    'Order can only be cancelled when status is CONFIRMED.',
  );
}
