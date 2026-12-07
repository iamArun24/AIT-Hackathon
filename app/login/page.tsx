import { AuthForm } from '@/components/auth-form';
import { configured } from '@/lib/supabase/server';
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return <AuthForm mode="login" configured={configured()} expired={error === 'expired'} />;
}
