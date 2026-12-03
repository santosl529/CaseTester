'use client';
import { useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';

// The Continue button for a reset link (3 Dec; app/auth/reset/page.tsx). A plain form POST to /auth/confirm, which
// spends the token. A second click would spend nothing and land on "expired", so it is ignored (the useRef guard).
export function ResetContinueForm({ tokenHash, code }: { tokenHash: string | null; code: string | null }) {
  const [busy, setBusy] = useState(false);
  const sent = useRef(false);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-paper px-6 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <h1 className="t-title"><Link href="/" className="transition-colors hover:text-cobalt motion-reduce:transition-none">CasePace</Link></h1>
        </CardHeader>
        <CardContent>
          <form
            method="post"
            action="/auth/confirm"
            className="space-y-3"
            onSubmit={e => { if (sent.current) { e.preventDefault(); return; } sent.current = true; setBusy(true); }}
          >
            <p className="t-body text-ink">Continue to set a new password for your account.</p>
            {tokenHash && <input type="hidden" name="token_hash" value={tokenHash} />}
            {code && <input type="hidden" name="code" value={code} />}
            <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? 'Continuing…' : 'Continue'}</Button>
          </form>
          <p className="t-small mt-4 text-center text-ink/70">
            <Link href="/sign-in" className="link">Back to log in</Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
