import { timingSafeEqual } from 'node:crypto';
import { fail, ok } from '@/lib/api';
import { serviceClient } from '@/lib/supabase/service';
import { deliverWorkflowEmails } from '@/lib/email';
export async function GET(request: Request) {
  try {
    const configured = process.env.CRON_SECRET;
    const supplied = request.headers.get('authorization') ?? '';
    const expected = `Bearer ${configured}`;
    if (
      !configured ||
      configured.length < 32 ||
      supplied.length !== expected.length ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))
    )
      throw new Error('FORBIDDEN: Invalid scheduler credential.');
    const db = serviceClient();
    const { data, error } = await db.rpc('send_return_reminders');
    if (error) throw error;
    const email = await deliverWorkflowEmails(db);
    return ok({ notifications_created: data, email });
  } catch (e) {
    return fail(e);
  }
}
