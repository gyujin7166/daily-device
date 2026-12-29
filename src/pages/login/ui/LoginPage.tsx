import { redirect } from 'next/navigation';

import type { SocialProvider } from '@features/auth/model/login';

import { getSafeRedirectPath } from '@shared/lib/authRedirect';

import { auth } from 'auth';

import LoginPageContainer from './LoginPageContainer';

type LoginPageProps = {
  searchParams: Promise<{
    callbackUrl?: string;
    error?: string;
    reason?: string;
    popup?: string;
    provider?: SocialProvider;
  }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const {
    callbackUrl,
    error,
    reason,
    popup: popupMode,
    provider: popupProvider,
  } = await searchParams;
  const safeCallbackUrl = callbackUrl
    ? (getSafeRedirectPath(callbackUrl) ?? '/')
    : undefined;

  if (popupMode !== '1' && popupMode !== 'close') {
    const session = await auth();
    if (session?.user?.id) {
      redirect(safeCallbackUrl ?? '/');
    }
  }

  return (
    <LoginPageContainer
      callbackUrl={safeCallbackUrl}
      error={error}
      reason={reason}
      popupMode={popupMode}
      popupProvider={popupProvider}
    />
  );
}
