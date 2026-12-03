import { NextRequest, NextResponse } from 'next/server';
import { redirect } from 'next/navigation';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { CONTINUE_PATH, EXPIRED_PATH, RESET_PATH } from '@/lib/site/password-reset';
import { confirmAccount, confirmDeps } from '@/lib/site/verify-email';

// An email link lands here. Confirmation (`confirm=`, 3 Dec; lib/site/verify-email.ts): our signed token marks the
// account confirmed — no session, the password untouched — → /sign-in?confirmed=1 to log in; an invalid or expired one →
// /sign-in?link_expired=1, where logging in offers a new link. An old magic-link confirmation (`token_hash` + type=email,
// 11 Nov – 2 Dec) is never verified: verifying it cleared the account's password.
//
// Password reset (Lorenzo, 10 Nov; lib/site/password-reset.ts, lib/site/reset-email.ts): opening the link (`token_hash` +
// type=recovery, or Supabase's `code`) verifies nothing. It goes on to the Continue page (/auth/reset), whose button
// POSTs the token back here; only then is it spent, signing the student in for the reset → /reset-password. So a mail
// scanner that opens links (Willa, Emory, 2 Dec) no longer uses the link up. Expired, used or malformed →
// /forgot-password with a notice. `next` is ignored on purpose.
export async function GET(req: NextRequest) {
  const params = new URL(req.url).searchParams;
  const confirmTokenParam = params.get('confirm');
  if (confirmTokenParam != null || params.get('type') === 'email') {
    let ok = false;
    if (confirmTokenParam != null) {
      try {
        ok = (await confirmAccount(confirmTokenParam, await confirmDeps())) !== 'invalid';
      } catch (err) {
        console.error('[verify-email] the confirmation link could not be checked', err instanceof Error ? err.message : 'unknown error');
      }
    }
    redirect(ok ? '/sign-in?confirmed=1' : '/sign-in?link_expired=1');
  }

  const tokenHash = params.get('token_hash');
  const code = params.get('code');
  if (tokenHash && params.get('type') === 'recovery') redirect(`${CONTINUE_PATH}?${new URLSearchParams({ token_hash: tokenHash })}`);
  if (code) redirect(`${CONTINUE_PATH}?${new URLSearchParams({ code })}`);
  redirect(EXPIRED_PATH);
}

// The Continue button (/auth/reset): spends the token. 303, so the browser follows with a GET.
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const field = (k: string) => { const v = form?.get(k); return typeof v === 'string' && v ? v : null; };
  const tokenHash = field('token_hash');
  const code = field('code');
  let ok = false;
  try {
    const supabase = await createServerSupabaseClient();
    if (tokenHash) ok = !(await supabase.auth.verifyOtp({ type: 'recovery', token_hash: tokenHash })).error;
    else if (code) ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  } catch (err) {
    console.error('[password-reset] the link could not be checked', err instanceof Error ? err.message : 'unknown error');
  }
  return NextResponse.redirect(new URL(ok ? RESET_PATH : EXPIRED_PATH, req.url), 303);
}
