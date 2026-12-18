import 'server-only';

import { OrderStatus } from '@prisma/client';

import {
  buildConfirmedPurchaseSummary,
  confirmPendingOrder,
} from '@app/api-routes/orders/confirmPendingOrder';
import { expirePendingOrders } from '@app/api-routes/orders/expirePendingOrders';

import type { OrderPurchaseSummary } from '@entities/order/model/types';

import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '@shared/lib/errors/httpError';
import type { ApiResponse } from '@shared/types/api';

import prisma from 'prisma/prismaClientSingleton';

const DEMO_PAYMENT_PROVIDER = 'DEMO';

/**
 * 외부 승인 없이 주문을 확정하는 포트폴리오 데모 결제다.
 * 상태는 서버가 정하고, provider를 DEMO로 기록해 실제 결제 주문과 구분한다.
 */
export async function confirmDemoPaymentForUser({
  userId,
  orderNumber,
}: {
  userId: string;
  orderNumber: string;
}): Promise<ApiResponse<OrderPurchaseSummary>> {
  await expirePendingOrders();

  const order = await prisma.order.findFirst({
    where: { orderNumber },
    include: { orderItems: true },
  });

  if (!order) {
    throw new NotFoundError('Order not found');
  }

  if (order.userId !== userId) {
    throw new ForbiddenError();
  }

  const purchaseSummary = buildConfirmedPurchaseSummary(order);

  if (order.status === OrderStatus.CONFIRMED) {
    return { items: purchaseSummary, message: 'Order already confirmed' };
  }

  if (order.status !== OrderStatus.PENDING) {
    throw new ConflictError('Invalid order status');
  }

  await prisma.$transaction((tx) =>
    confirmPendingOrder(tx, order, {
      provider: DEMO_PAYMENT_PROVIDER,
      paymentKey: `demo_${order.orderNumber}`,
      method: DEMO_PAYMENT_PROVIDER,
      status: 'DONE',
      totalAmount: purchaseSummary.totalAmount,
      approvedAt: new Date(),
    }),
  );

  return { items: purchaseSummary, message: 'Payment confirmed' };
}
