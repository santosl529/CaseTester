// The password-reset email (3 Dec): sent by us (Resend), not by Supabase. The link is ours —
// /auth/confirm?token_hash=…&type=recovery from the admin API's recovery token — so it no longer depends on Supabase's
// dashboard template, and /auth/confirm only shows a Continue button: the token is spent on the click, not by a mail
// scanner opening the link (Willa, Emory, 2 Dec: "That reset link has expired or was already used").
import { describe, it, expect } from 'vitest';
import { resetEmail, sendResetEmail } from '@/lib/site/reset-email';

describe('resetEmail', () => {
  it('carries the link in both parts and says it works once, within an hour', () => {
    const m = resetEmail('https://casepace.io/auth/confirm?token_hash=h&type=recovery');
    expect(m.subject).toBe('Reset your CasePace password');
    expect(m.text).toContain('https://casepace.io/auth/confirm?token_hash=h&type=recovery');
    expect(m.html).toContain('href="https://casepace.io/auth/confirm?token_hash=h&amp;type=recovery"');
    expect(m.text).toMatch(/works once and expires in an hour/);
  });
});

describe('sendResetEmail', () => {
  it('asks Supabase for a recovery token and emails our link', async () => {
    const calls: string[] = [];
    await sendResetEmail('ann@example.com', {
      origin: 'https://casepace.io/',
      generateLink: async (email) => { calls.push(`link:${email}`); return 'tok'; },
      send: async (to, m) => { calls.push(`send:${to}:${m.text.includes('https://casepace.io/auth/confirm?token_hash=tok&type=recovery') ? 'link' : 'NO LINK'}`); },
    });
    expect(calls).toEqual(['link:ann@example.com', 'send:ann@example.com:link']);
  });
});
