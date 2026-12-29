import { beforeEach, describe, expect, it, vi } from 'vitest';

import LoginPage from './LoginPage';

const mocks = vi.hoisted(() => ({ auth: vi.fn(), redirect: vi.fn() }));

vi.mock('auth', () => ({ auth: mocks.auth }));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('./LoginPageContainer', () => ({ default: () => null }));

const openLoginPage = (callbackUrl?: string) =>
  LoginPage({ searchParams: Promise.resolve({ callbackUrl }) });

describe('LoginPage callbackUrl', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: 'user-1' } });
  });

  it('로그인한 사용자를 요청한 사이트 내부 경로로 보낸다', async () => {
    await openLoginPage('/checkout');

    expect(mocks.redirect).toHaveBeenCalledWith('/checkout');
  });

  it.each(['//evil.example', '/\\evil.example', 'https://evil.example'])(
    '외부 주소 대신 홈으로 보낸다: %s',
    async (callbackUrl) => {
      await openLoginPage(callbackUrl);

      expect(mocks.redirect).toHaveBeenCalledWith('/');
    },
  );

  it('로그인 폼에도 외부 주소를 넘기지 않는다', async () => {
    mocks.auth.mockResolvedValue(null);

    const page = await openLoginPage('//evil.example');

    expect(page.props.callbackUrl).toBe('/');
  });
});
