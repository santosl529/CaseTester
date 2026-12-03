import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { EXPIRED_PATH } from '@/lib/site/password-reset';
import { ResetContinueForm } from '@/components/reset-continue-form';

export const metadata: Metadata = {
  title: 'Reset your password',
  robots: { index: false, follow: false },
};

// A reset link's landing page (3 Dec; app/auth/confirm/route.ts): opening the link spends nothing, so a mail scanner
// can't use it up; the student's Continue click POSTs the token to /auth/confirm.
export default async function ResetContinuePage({ searchParams }: { searchParams: Promise<{ token_hash?: string | string[]; code?: string | string[] }> }) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === 'string' && v ? v : null);
  const tokenHash = one(params.token_hash);
  const code = one(params.code);
  if (!tokenHash && !code) redirect(EXPIRED_PATH);
  return <ResetContinueForm tokenHash={tokenHash} code={code} />;
}
