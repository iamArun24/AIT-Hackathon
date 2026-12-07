import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
interface Queued {
  id: string;
  email: string;
  full_name: string;
  title: string;
  message: string;
  related_entity_id: string | null;
}
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );
export function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_FROM_EMAIL);
}
/**
 * Drains the notification email queue through Resend's HTTP API. Each claimed row has its attempt
 * counter raised first (max 3), so a provider outage cannot cause unbounded resends.
 */
export async function deliverWorkflowEmails(db: SupabaseClient, batch = 50) {
  if (!emailConfigured()) return { status: 'not_configured' as const, sent: 0, failed: 0 };
  const { data, error } = await db.rpc('claim_email_batch', { batch_size: batch });
  if (error) throw new Error('DATA_ERROR: Email queue could not be read.');
  const app = process.env.NEXT_PUBLIC_APP_URL ?? '';
  const sent: string[] = [];
  let failed = 0;
  for (const n of (data ?? []) as Queued[]) {
    const link = app ? `${app}/?view=notifications` : '';
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.NOTIFY_FROM_EMAIL,
        to: [n.email],
        subject: `CampusFlow · ${n.title}`,
        text: `Hi ${n.full_name},\n\n${n.message}\n\n${link}`.trim(),
        html: `<p>Hi ${escape(n.full_name)},</p><p>${escape(n.message)}</p>${link ? `<p><a href="${escape(link)}">Open CampusFlow</a></p>` : ''}`,
      }),
    }).catch(() => null);
    if (response?.ok) sent.push(n.id);
    else failed++;
  }
  if (sent.length) await db.rpc('mark_emailed', { ids: sent });
  return { status: 'configured' as const, sent: sent.length, failed };
}
