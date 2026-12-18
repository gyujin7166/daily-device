import 'server-only';

import { OrderStatus } from '@prisma/client';

import type { OrderPurchaseSummary } from '@entities/order/model/types';

import { ConflictError } from '@shared/lib/errors/httpError';

import type { Prisma } from '@prisma/client';

type ConfirmableOrder = {
  id: number;
  userId: string;
  orderNumber: string;
  isBuyNow: boolean;
  orderItems: Array<{
    productId: number;
    productColorId: number | null;
    productName: string;
    colorName: string | null;
    price: Prisma.Decimal | number;
    quantity: number;
  }>;
};

type OrderPaymentData = Omit<
  Prisma.OrderPaymentUncheckedCreateInput,
  'orderId'
>;

const getOrderTotalAmount = (order: ConfirmableOrder) =>
  order.orderItems.reduce(
    (sum, item) => sum + Number(item.price) * item.quantity,
    0,
  );

export const buildConfirmedPurchaseSummary = (
  order: ConfirmableOrder,
): OrderPurchaseSummary => ({
  orderNumber: order.orderNumber,
  status: OrderStatus.CONFIRMED,
  totalAmount: getOrderTotalAmount(order),
  items: order.orderItems.map((item) => ({
    productId: item.productId,
    productName: item.productName,
    colorName: item.colorName,
    price: Number(item.price),
    quantity: item.quantity,
  })),
});

/**
 * 결제 수단과 관계없이 주문을 CONFIRMED로 바꾸는 유일한 경로다.
 * PENDING일 때만 전환해 동시 요청이나 만료와 겹친 확정을 막고, 결제 기록과 장바구니 정리를 같은 트랜잭션에서 처리한다.
 */
export async function confirmPendingOrder(
  tx: Prisma.TransactionClient,
  order: ConfirmableOrder,
  payment: OrderPaymentData,
) {
  const { count } = await tx.order.updateMany({
    where: { id: order.id, status: OrderStatus.PENDING },
    data: { status: OrderStatus.CONFIRMED },
  });

  if (count === 0) {
    throw new ConflictError('Invalid order status');
  }

  await tx.orderPayment.upsert({
    where: { orderId: order.id },
    create: { orderId: order.id, ...payment },
    update: payment,
  });

  const isBuyNowOrder = order.isBuyNow || order.orderNumber.startsWith('BN-');
  if (isBuyNowOrder) {
    return;
  }

  const cart = await tx.cart.findFirst({
    where: { userId: order.userId },
    select: { id: true },
  });
  if (!cart) {
    return;
  }

  const orderedCartItemConditions = Array.from(
    new Map(
      order.orderItems.map((item) => [
        `${item.productId}:${item.productColorId ?? 'null'}`,
        {
          productId: item.productId,
          productColorId: item.productColorId ?? null,
        },
      ]),
    ).values(),
  );

  if (orderedCartItemConditions.length > 0) {
    await tx.cartItem.deleteMany({
      where: { cartId: cart.id, OR: orderedCartItemConditions },
    });
  }
}
