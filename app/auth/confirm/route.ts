import { NextResponse } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { serverClient } from '@/lib/supabase/server';
/**
 * Email links (invitation, recovery) that carry a token hash. Configure the Supabase email
 * templates to point here: {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type') as EmailOtpType | null;
  if (tokenHash && (type === 'invite' || type === 'recovery')) {
    const db = await serverClient();
    const { error } = await db.auth.verifyOtp({ token_hash: tokenHash, type });
    // Both flows end by choosing a password; an invited user has none yet.
    if (!error) return NextResponse.redirect(new URL('/reset-password', url.origin));
  }
  return NextResponse.redirect(new URL('/login?error=expired', url.origin));
}
