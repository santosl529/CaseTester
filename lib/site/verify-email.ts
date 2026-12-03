// Confirm-first sign-up (Lorenzo, 11 Nov: "students should confirm their email before their first log in").
// Sign-up creates the account unconfirmed and emails a link to /auth/confirm (our own email, lib/email/send.ts).
//
// The link (3 Dec): our own signed token — the account id and an expiry, signed with a key derived from the server's
// Supabase secret key and bound to the account's email. Opening it only marks the account confirmed (admin
// email_confirm); it signs nobody in, and the student logs in with their password. Until 3 Dec the link was a Supabase
// magic link (admin generateLink → verifyOtp), and verifying a magic link on an unconfirmed account made Supabase clear
// the account's password: every account confirmed 24 Nov – 2 Dec had none, and log-in said "Wrong email or password"
// (Willa, Emory, 2 Dec). Confirming is harmless to repeat, so a mail scanner opening the link first (Willa's timings
// suggest one did) no longer spends it. Resending looks the account up first and sends only for an unconfirmed one.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { CONFIRM_PATH } from '@/lib/site/password-reset';
import { originOf } from '@/lib/site/url';
import type { AuthUser } from '@/lib/account/auth-user';

export const CONFIRM_TTL_MS = 24 * 60 * 60 * 1000;

// The signing key: derived from SUPABASE_SECRET_KEY (as PAGE_VIEW_SECRET's default is), never the key itself. No
// fallback: without the key, no link can be made or checked.
export function confirmSecret(env: Record<string, string | undefined> = process.env): string {
  if (!env.SUPABASE_SECRET_KEY) throw new Error('email confirmation: SUPABASE_SECRET_KEY is not set');
  return createHash('sha256').update(`email-confirm|${env.SUPABASE_SECRET_KEY}`).digest('hex');
}

const sign = (id: string, email: string, expires: number, secret: string) =>
  createHmac('sha256', secret).update(`email-confirm|${id}|${email.trim().toLowerCase()}|${expires}`).digest('base64url');

// `<account id>.<expiry, ms since epoch>.<signature>`; it expires CONFIRM_TTL_MS after `now`.
export function confirmToken(account: { id: string; email: string }, now: number, secret: string): string {
  const expires = now + CONFIRM_TTL_MS;
  return `${account.id}.${expires}.${sign(account.id, account.email, expires, secret)}`;
}

export type ConfirmDeps = {
  now: () => number;
  secret: string;
  getUser: (id: string) => Promise<{ email: string; confirmed: boolean } | null>;
  confirm: (id: string) => Promise<void>;
};
export type ConfirmOutcome = 'confirmed' | 'already_confirmed' | 'invalid';

export async function confirmAccount(token: string | null, deps: ConfirmDeps): Promise<ConfirmOutcome> {
  const parts = (token ?? '').split('.');
  if (parts.length !== 3) return 'invalid';
  const [id, exp, sig] = parts;
  const expires = Number(exp);
  if (!id || !sig || !/^\d+$/.test(exp) || deps.now() > expires) return 'invalid';
  const user = await deps.getUser(id);
  if (!user) return 'invalid';
  const want = Buffer.from(sign(id, user.email, expires, deps.secret));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return 'invalid';
  if (user.confirmed) return 'already_confirmed';
  await deps.confirm(id);
  return 'confirmed';
}

export type VerifyDeps = {
  origin: string;
  now: () => number;
  secret: string;
  lookup: (email: string) => Promise<AuthUser | null>;
  send: (to: string, msg: { subject: string; text: string; html: string }) => Promise<void>;
};

export function verifyLink(origin: string, token: string): string {
  const base = originOf(origin);
  if (!base) throw new Error(`not a site origin: ${origin}`);
  return `${base}${CONFIRM_PATH}?${new URLSearchParams({ confirm: token })}`;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function verificationEmail(link: string) {
  const subject = 'Confirm your CasePace account';
  const text = `Open this link to confirm your email and finish creating your CasePace account:\n\n${link}\n\nThe link expires in 24 hours. If you didn't sign up for CasePace, ignore this email.`;
  const html = `<p>Open this link to confirm your email and finish creating your CasePace account:</p>
<p><a href="${escapeHtml(link)}">Confirm my email</a></p>
<p>The link expires in 24 hours. If you didn't sign up for CasePace, ignore this email.</p>`;
  return { subject, text, html };
}

// Right after sign-up: the account was just created unconfirmed.
export async function sendVerification(account: { id: string; email: string }, deps: Omit<VerifyDeps, 'lookup'>): Promise<void> {
  const token = confirmToken(account, deps.now(), deps.secret);
  await deps.send(account.email, verificationEmail(verifyLink(deps.origin, token)));
}

export async function resendVerification(email: string, deps: VerifyDeps): Promise<'sent' | 'no_account' | 'already_confirmed'> {
  const account = await deps.lookup(email);
  if (!account) return 'no_account';
  if (account.confirmed) return 'already_confirmed';
  await sendVerification({ id: account.id, email }, deps);
  return 'sent';
}

// The real dependencies (server only; imported lazily).
export async function verifyDeps(origin: string): Promise<VerifyDeps | null> {
  const { emailConfig, sendEmail } = await import('@/lib/email/send');
  const cfg = emailConfig();
  if (!cfg) return null;
  const { findAuthUserByEmail } = await import('@/lib/account/auth-user');
  return {
    origin,
    now: Date.now,
    secret: confirmSecret(),
    lookup: findAuthUserByEmail,
    send: (to, msg) => sendEmail(cfg, { to, ...msg }),
  };
}

export async function confirmDeps(): Promise<ConfirmDeps> {
  const { createAdminSupabaseClient } = await import('@/lib/supabase/admin');
  const admin = createAdminSupabaseClient();
  return {
    now: Date.now,
    secret: confirmSecret(),
    getUser: async (id) => {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (error || !data?.user?.email) return null;
      return { email: data.user.email, confirmed: data.user.email_confirmed_at != null };
    },
    confirm: async (id) => {
      const { error } = await admin.auth.admin.updateUserById(id, { email_confirm: true });
      if (error) throw error;
    },
  };
}
