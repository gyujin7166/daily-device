import { useMutation, useQueryClient } from '@tanstack/react-query';

import { cartQueryKeys } from '@entities/cart/queries/queryKeys';
import { confirmDemoPayment } from '@entities/order/api/order';
import { orderQueryKeys } from '@entities/order/queries/queryKeys';

export function useConfirmDemoPayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: orderQueryKeys.confirmDemoPaymentMutation(),
    mutationFn: confirmDemoPayment,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: cartQueryKeys.all });
      queryClient.invalidateQueries({ queryKey: orderQueryKeys.list() });
    },
  });
}
