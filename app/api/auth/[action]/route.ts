import { z } from 'zod';
import { serverClient } from '@/lib/supabase/server';
import { fail, ok, sameOrigin, jsonBody } from '@/lib/api';
import { loginSchema } from '@/lib/validations';
export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  try {
    sameOrigin(request);
    const db = await serverClient();
    const { action } = await params;
    if (action === 'logout') {
      const { error } = await db.auth.signOut();
      if (error) throw new Error('AUTH_ERROR: Sign out failed. Please retry.');
      return ok(null);
    }
    const body = await jsonBody(request);
    if (action === 'login') {
      const b = loginSchema.parse(body);
      const domain = process.env.COLLEGE_EMAIL_DOMAIN;
      if (domain && b.email.split('@')[1]?.toLowerCase() !== domain.toLowerCase())
        throw new Error('AUTH_ERROR: Use your configured college email.');
      const { error } = await db.auth.signInWithPassword(b);
      if (error) {
        if (error.name === 'AuthRetryableFetchError' || /fetch failed/i.test(error.message))
          throw new Error(
            'DATA_ERROR: Authentication service could not be reached. Check network connectivity and restart the dev server if needed.'
          );
        throw new Error(
          'AUTH_ERROR: Email or password is incorrect, or sign-in is temporarily limited.'
        );
      }
      return ok(null);
    }
    if (action === 'recover') {
      const b = z.object({ email: z.email() }).parse(body);
      const { error } = await db.auth.resetPasswordForEmail(b.email, {
        redirectTo: `${process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin}/auth/callback?next=/reset-password`,
      });
      if (error) throw new Error('AUTH_ERROR: Recovery could not be sent. Please retry later.');
      return ok(null, 'If this account exists, a recovery link has been sent.');
    }
    if (action === 'reset') {
      const b = z.object({ password: z.string().min(12).max(200) }).parse(body);
      const {
        data: { user },
      } = await db.auth.getUser();
      if (!user) throw new Error('UNAUTHORIZED: Open a valid password recovery link first.');
      const { error } = await db.auth.updateUser({ password: b.password });
      if (error) throw new Error('AUTH_ERROR: Password could not be updated.');
      return ok(null);
    }
    throw new Error('NOT_FOUND: Unknown authentication action.');
  } catch (error) {
    return fail(error);
  }
}
