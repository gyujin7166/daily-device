export const getLoginRedirectPath = (callbackUrl: string) =>
  `/login?callbackUrl=${encodeURIComponent(callbackUrl)}`;

const INTERNAL_ORIGIN = 'http://internal.invalid';

/**
 * 로그인 후 이동할 주소가 같은 사이트의 경로일 때만 돌려주고, 아니면 null을 돌려준다.
 * 브라우저는 `//host`와 `/\host`를 외부 주소로 해석하므로 앞 글자만 보지 않고 URL로 해석해 확인한다.
 */
export const getSafeRedirectPath = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value.trim().startsWith('/')) {
    return null;
  }

  try {
    const url = new URL(value.trim(), INTERNAL_ORIGIN);

    // `/.//host`는 해석 후 경로가 `//host`가 되므로 한 번 더 확인한다.
    if (url.origin !== INTERNAL_ORIGIN || url.pathname.startsWith('//')) {
      return null;
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
};
