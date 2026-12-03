// The password-reset email (3 Dec): sent by us (lib/email/send.ts), not by Supabase. The link is ours —
// /auth/confirm?token_hash=…&type=recovery, from the admin API's recovery token, as the manual script makes — so it no
// longer depends on Supabase's dashboard template or on the browser that asked. /auth/confirm only leads to a Continue
// button (/auth/reset); the token is spent on the click, so a mail scanner opening the link first no longer uses it up
// (Willa, Emory, 2 Dec: "That reset link has expired or was already used"). The caller looks the account up first:
// asking Supabase for a link for an unknown email can create that account (probe, 11 Nov).
import { resetLink } from '@/lib/site/password-reset';

export type ResetEmailDeps = {
  origin: string;
  generateLink: (email: string) => Promise<string>;   // the hashed recovery token
  send: (to: string, msg: { subject: string; text: string; html: string }) => Promise<void>;
};

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function resetEmail(link: string) {
  const subject = 'Reset your CasePace password';
  const text = `Open this link to set a new password for your CasePace account:\n\n${link}\n\nThe link works once and expires in an hour. If you didn't ask for this, ignore this email: your password stays as it is.`;
  const html = `<p>Open this link to set a new password for your CasePace account:</p>
<p><a href="${escapeHtml(link)}">Set a new password</a></p>
<p>The link works once and expires in an hour. If you didn't ask for this, ignore this email: your password stays as it is.</p>`;
  return { subject, text, html };
}

export async function sendResetEmail(email: string, deps: ResetEmailDeps): Promise<void> {
  const token = await deps.generateLink(email);
  await deps.send(email, resetEmail(resetLink(deps.origin, token)));
}

// The real dependencies (server only, imported lazily); null without an email sender (RESEND_API_KEY), and then the
// forgot-password route falls back to Supabase's own email.
export async function resetEmailDeps(origin: string): Promise<ResetEmailDeps | null> {
  const { emailConfig, sendEmail } = await import('@/lib/email/send');
  const cfg = emailConfig();
  if (!cfg) return null;
  const { createAdminSupabaseClient } = await import('@/lib/supabase/admin');
  return {
    origin,
    generateLink: async (email) => {
      const { data, error } = await createAdminSupabaseClient().auth.admin.generateLink({ type: 'recovery', email });
      if (error || !data?.properties?.hashed_token) throw error ?? new Error('no recovery token returned');
      return data.properties.hashed_token;
    },
    send: (to, msg) => sendEmail(cfg, { to, ...msg }),
  };
}
