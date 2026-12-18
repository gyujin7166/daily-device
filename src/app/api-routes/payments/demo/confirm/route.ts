import { NextResponse } from 'next/server';

import { z } from 'zod';

import { getRequiredUserId } from '@shared/lib/api/getRequiredUserId';
import { handleRouteError } from '@shared/lib/api/handleRouteError';
import { parseWithSchema } from '@shared/lib/api/parseWithSchema';
import { readJsonBody } from '@shared/lib/api/readJsonBody';

import { confirmDemoPaymentForUser } from './service';

const demoConfirmBodySchema = z.object({
  orderNumber: z.string().trim().min(1),
});

export async function POST(request: Request) {
  try {
    const userId = await getRequiredUserId();
    const body = await readJsonBody(request);
    const { orderNumber } = parseWithSchema(demoConfirmBodySchema, body);

    const result = await confirmDemoPaymentForUser({ userId, orderNumber });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleRouteError(error, {
      fallbackMessage: 'Demo payment confirm failed',
      logMessage: 'demo payment confirm error:',
    });
  }
}
