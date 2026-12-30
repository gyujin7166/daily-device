import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';

// 데모 계정은 모든 방문자가 함께 쓰므로 입력한 배송지가 다른 방문자에게도 보인다.
export default function DemoAddressNotice() {
  const t = useTranslations('MyAddress');
  const { data: session } = useSession();

  if (session?.user?.provider !== 'demo-login') {
    return null;
  }

  return (
    <p
      role="note"
      className="mb-5 rounded-xl border border-primary/20 bg-primary-soft break-keep px-4 py-3 text-sm leading-6 text-ink dark:border-primary/35 dark:bg-blue-950/35 dark:text-surface"
    >
      {t('demoNotice')}
    </p>
  );
}
