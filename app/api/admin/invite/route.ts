import { identity } from '@/lib/auth';
import { fail, jsonBody, ok, sameOrigin } from '@/lib/api';
import { inviteSchema } from '@/lib/validations';
import { serviceClient } from '@/lib/supabase/service';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { profile } = await identity('ADMIN');
    const body = inviteSchema.parse(await jsonBody(request));
    const domain = process.env.COLLEGE_EMAIL_DOMAIN;
    if (domain && body.email.split('@')[1]?.toLowerCase() !== domain.toLowerCase())
      throw new Error(`INVALID_INPUT: Invitations are limited to @${domain} addresses.`);
    const service = serviceClient();
    const origin = process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin;
    const invited = await service.auth.admin.inviteUserByEmail(body.email, {
      redirectTo: `${origin}/auth/callback?next=/reset-password`,
      data: { invited_by: profile.id },
    });
    if (invited.error || !invited.data.user)
      throw new Error(
        /already/i.test(invited.error?.message ?? '')
          ? 'CONFLICT: An account with this email already exists.'
          : 'AUTH_ERROR: The invitation could not be sent. Check Auth email settings.'
      );
    // The database re-checks that the inviting actor is an active administrator.
    const provisioned = await service.rpc('admin_provision', {
      actor: profile.id,
      new_user: invited.data.user.id,
      payload: body,
    });
    if (provisioned.error) {
      await service.auth.admin.deleteUser(invited.data.user.id);
      throw new Error(provisioned.error.message);
    }
    return ok({ id: invited.data.user.id }, 'Invitation sent.');
  } catch (error) {
    return fail(error);
  }
}
