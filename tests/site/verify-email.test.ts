// Confirm-first sign-up (Lorenzo, 11 Nov: "students should confirm their email before their first log in").
// Since 3 Dec the link is our own signed token, not a Supabase magic link: verifying a magic link on an unconfirmed
// account made Supabase clear its password (every account confirmed 24 Nov – 2 Dec had none; Willa, Emory, 2 Dec).
// Opening the link only marks the account confirmed (admin email_confirm) — no session, the password untouched — so a
// mail scanner opening it first, or a second click, does no harm.
import { describe, it, expect } from 'vitest';
import {
  verifyLink, verificationEmail, resendVerification, sendVerification, confirmToken, confirmAccount, confirmSecret,
  CONFIRM_TTL_MS,
} from '@/lib/site/verify-email';

const SECRET = 'test-secret';
const NOW = Date.UTC(2026, 11, 3, 12);

describe('verifyLink', () => {
  it('points at /auth/confirm with the token in confirm=', () => {
    expect(verifyLink('https://casepace.io/', 'u1.123.sig')).toBe('https://casepace.io/auth/confirm?confirm=u1.123.sig');
  });
});

describe('verificationEmail', () => {
  it('carries the link in both parts and says when it expires', () => {
    const m = verificationEmail('https://casepace.io/auth/confirm?confirm=t&x=1');
    expect(m.subject).toBe('Confirm your CasePace account');
    expect(m.text).toContain('https://casepace.io/auth/confirm?confirm=t&x=1');
    expect(m.html).toContain('href="https://casepace.io/auth/confirm?confirm=t&amp;x=1"');
    expect(m.text).toMatch(/expires in 24 hours/);
    expect(m.text).not.toMatch(/works once/);
  });
});

describe('confirmSecret', () => {
  it('is derived from the Supabase secret key, never the key itself', () => {
    const s = confirmSecret({ SUPABASE_SECRET_KEY: 'sb_secret_x' });
    expect(s).not.toContain('sb_secret_x');
    expect(s).toBe(confirmSecret({ SUPABASE_SECRET_KEY: 'sb_secret_x' }));
    expect(s).not.toBe(confirmSecret({ SUPABASE_SECRET_KEY: 'sb_secret_y' }));
  });
  it('refuses to make one without the key (no guessable fallback)', () => {
    expect(() => confirmSecret({})).toThrow();
  });
});

function accountDeps(user: { email: string; confirmed: boolean } | null, now = NOW) {
  const confirmed: string[] = [];
  return {
    confirmed,
    deps: {
      now: () => now,
      secret: SECRET,
      getUser: async (id: string) => (id === 'u1' ? user : null),
      confirm: async (id: string) => { confirmed.push(id); },
    },
  };
}

describe('confirmAccount', () => {
  const token = confirmToken({ id: 'u1', email: 'Ann@Example.com' }, NOW, SECRET);

  it('a fresh token for an unconfirmed account: confirms it (and nothing else)', async () => {
    const f = accountDeps({ email: 'ann@example.com', confirmed: false });
    expect(await confirmAccount(token, f.deps)).toBe('confirmed');
    expect(f.confirmed).toEqual(['u1']);
  });
  it('already confirmed (a mail scanner or a second click got there first): fine, no second write', async () => {
    const f = accountDeps({ email: 'ann@example.com', confirmed: true });
    expect(await confirmAccount(token, f.deps)).toBe('already_confirmed');
    expect(f.confirmed).toEqual([]);
  });
  it('works until 24 hours after it was made, not after', async () => {
    expect(await confirmAccount(token, accountDeps({ email: 'ann@example.com', confirmed: false }, NOW + CONFIRM_TTL_MS - 1).deps)).toBe('confirmed');
    const late = accountDeps({ email: 'ann@example.com', confirmed: false }, NOW + CONFIRM_TTL_MS + 1);
    expect(await confirmAccount(token, late.deps)).toBe('invalid');
    expect(late.confirmed).toEqual([]);
    expect(CONFIRM_TTL_MS).toBe(24 * 60 * 60 * 1000);
  });
  it('a tampered token, another secret, or a changed expiry: invalid', async () => {
    const f = accountDeps({ email: 'ann@example.com', confirmed: false });
    const [id, exp, sig] = token.split('.');
    expect(await confirmAccount(`${id}.${Number(exp) + 999999}.${sig}`, f.deps)).toBe('invalid');
    expect(await confirmAccount(`${id}.${exp}.${sig.slice(0, -2)}xx`, f.deps)).toBe('invalid');
    expect(await confirmAccount(confirmToken({ id: 'u1', email: 'ann@example.com' }, NOW, 'other'), f.deps)).toBe('invalid');
    expect(f.confirmed).toEqual([]);
  });
  it('the account\'s email changed, or the account is gone: invalid', async () => {
    const moved = accountDeps({ email: 'new@example.com', confirmed: false });
    expect(await confirmAccount(token, moved.deps)).toBe('invalid');
    const gone = accountDeps(null);
    expect(await confirmAccount(confirmToken({ id: 'u9', email: 'x@example.com' }, NOW, SECRET), gone.deps)).toBe('invalid');
    expect([...moved.confirmed, ...gone.confirmed]).toEqual([]);
  });
  it('garbage: invalid, without looking anything up', async () => {
    const f = accountDeps({ email: 'ann@example.com', confirmed: false });
    for (const t of ['', 'abc', 'a.b', 'a.b.c.d', 'u1.notanumber.sig', null]) expect(await confirmAccount(t, f.deps)).toBe('invalid');
    expect(f.confirmed).toEqual([]);
  });
});

function fakes(account: { id: string; confirmed: boolean } | null) {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      origin: 'https://casepace.io',
      now: () => NOW,
      secret: SECRET,
      lookup: async (email: string) => { calls.push(`lookup:${email}`); return account; },
      send: async (to: string, m: { subject: string; text: string }) => { calls.push(`send:${to}:${m.text.includes('confirm=u1.') ? 'link' : 'NO LINK'}`); },
    },
  };
}

describe('sendVerification (right after sign-up)', () => {
  it('emails a link for that account; no Supabase link is asked for', async () => {
    const f = fakes(null);
    await sendVerification({ id: 'u1', email: 'ann@example.com' }, f.deps);
    expect(f.calls).toEqual(['send:ann@example.com:link']);
  });
});

describe('resendVerification', () => {
  it('an unconfirmed account: a new link is sent', async () => {
    const f = fakes({ id: 'u1', confirmed: false });
    expect(await resendVerification('ann@example.com', f.deps)).toBe('sent');
    expect(f.calls).toEqual(['lookup:ann@example.com', 'send:ann@example.com:link']);
  });
  it('no account: says so, sends nothing', async () => {
    const f = fakes(null);
    expect(await resendVerification('ghost@example.com', f.deps)).toBe('no_account');
    expect(f.calls).toEqual(['lookup:ghost@example.com']);
  });
  it('already confirmed: says so, sends nothing', async () => {
    const f = fakes({ id: 'u1', confirmed: true });
    expect(await resendVerification('ann@example.com', f.deps)).toBe('already_confirmed');
    expect(f.calls).toEqual(['lookup:ann@example.com']);
  });
});
