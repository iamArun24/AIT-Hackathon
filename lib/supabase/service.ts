import 'server-only';
import { createClient } from '@supabase/supabase-js';
/** Service-role client for trusted server tasks only (invitations, scheduler). Never sent to a browser. */
export function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new Error(
      'SETUP_REQUIRED: This action needs SUPABASE_SERVICE_ROLE_KEY configured on the server.'
    );
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
