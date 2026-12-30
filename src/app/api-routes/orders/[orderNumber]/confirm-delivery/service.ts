import 'server-only';

import { OrderStatus } from '@prisma/client';

import { API_MESSAGE } from '@shared/constants/apiMessage';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '@shared/lib/errors/httpError';

import prisma from 'prisma/prismaClientSingleton';

import { expirePendingOrders } from '../../expirePendingOrders';

export async function confirmDeliveryByNumber(
  orderNumber: string,
  userId: string,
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
    },
  });

  if (!order) {
    throw new NotFoundError('Order not found');
  }

  if (order.userId !== userId) {
    throw new ForbiddenError();
  }

  if (order.status !== OrderStatus.CONFIRMED) {
    throw new ConflictError('Invalid order status');
  }

  // 조회한 뒤 취소된 주문을 덮어쓰지 않도록 아직 CONFIRMED일 때만 바꾼다.
  const { count } = await prisma.order.updateMany({
    where: { id: order.id, status: OrderStatus.CONFIRMED },
    data: {
      status: OrderStatus.DELIVERED,
      deliveryDate: new Date(),
    },
  });

  if (count === 0) {
    throw new ConflictError('Invalid order status');
  }

  return { message: API_MESSAGE.SUCCESS };
}
