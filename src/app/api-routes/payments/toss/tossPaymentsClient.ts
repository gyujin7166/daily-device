import 'server-only';

export const TOSS_PAYMENTS_API_URL = 'https://api.tosspayments.com/v1/payments';

export type TossResponseData = Record<string, unknown>;

const isRecord = (value: unknown): value is TossResponseData =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const parseJsonRecord = async (
  response: Response,
): Promise<TossResponseData> => {
  const data: unknown = await response.json();
  return isRecord(data) ? data : {};
};

export const getStringValue = (data: TossResponseData, key: string) => {
  const value = data[key];
  return typeof value === 'string' ? value : undefined;
};

/**
 * Toss 멱등키는 API 키·주소·메서드 조합으로 구분된다.
 * 같은 키의 재요청에는 Toss가 첫 응답(에러 포함)을 돌려주므로, 일시적 오류 뒤 재시도가 필요한 요청에는 붙이지 않는다.
 */
export const buildTossHeaders = (
  secretKey: string,
  idempotencyKey?: string,
) => ({
  Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`,
  'Content-Type': 'application/json',
  ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
});

/**
 * 결제 전액 취소를 요청한다. 네트워크 오류는 호출한 쪽에서 처리하도록 그대로 던진다.
 */
export async function requestTossPaymentCancel({
  paymentKey,
  secretKey,
  cancelReason,
  idempotencyKey,
}: {
  paymentKey: string;
  secretKey: string;
  cancelReason: string;
  idempotencyKey?: string;
}) {
  const response = await fetch(
    `${TOSS_PAYMENTS_API_URL}/${encodeURIComponent(paymentKey)}/cancel`,
    {
      method: 'POST',
      headers: buildTossHeaders(secretKey, idempotencyKey),
      body: JSON.stringify({ cancelReason }),
    },
  );
  const data = await parseJsonRecord(response);

  return { ok: response.ok, status: response.status, data };
}
