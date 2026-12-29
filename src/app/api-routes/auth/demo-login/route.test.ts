import { describe, expect, it, vi } from 'vitest';

import { POST } from './route';

vi.mock('./service', () => ({
  SESSION_MAX_AGE_SECONDS: 86_400,
  getOrCreateDemoUser: vi.fn(async () => ({ id: 'demo-1' })),
  createDemoSession: vi.fn(async () => ({
    sessionToken: 'session-token',
    expires: new Date('2027-01-01T00:00:00.000Z'),
  })),
}));

const getRedirectUrl = async (callbackUrl?: string) => {
  const response = await POST(
    new Request('http://localhost/api/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ callbackUrl }),
    }),
  );

  expect(response.status).toBe(200);
  return (await response.json()).items.url;
};

describe('POST /api/auth/demo-login callbackUrl', () => {
  it('사이트 내부 경로를 그대로 돌려준다', async () => {
    expect(await getRedirectUrl('/checkout')).toBe('/checkout');
  });

  it.each([
    undefined,
    '//evil.example',
    '/\\evil.example',
    'https://evil.example',
  ])('외부 주소나 빈 값이면 상품 목록으로 보낸다: %s', async (callbackUrl) => {
    expect(await getRedirectUrl(callbackUrl)).toBe('/products');
  });
});
