import { describe, expect, it } from 'vitest';

import { getSafeRedirectPath } from './authRedirect';

describe('getSafeRedirectPath', () => {
  it.each([
    '/',
    '/checkout',
    '/products/mice?filters=Bluetooth',
    '/my-page?tab=orders#latest',
    '/search?next=https://daily-device.example',
  ])('같은 사이트의 경로를 그대로 허용한다: %s', (path) => {
    expect(getSafeRedirectPath(path)).toBe(path);
  });

  it.each([
    '//evil.example',
    '/\\evil.example',
    '/\t/evil.example',
    '/\n/evil.example',
    '/.//evil.example',
    ' //evil.example',
    'https://evil.example',
    'javascript:alert(1)',
    'checkout',
    '',
    undefined,
    [['/checkout', '//evil.example']],
  ])('외부로 이동하거나 경로가 아닌 값을 거부한다: %j', (value) => {
    expect(getSafeRedirectPath(value)).toBeNull();
  });
});
