'use client';
import { Button } from '@/components/ui';
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="standalone">
      <span className="brand-symbol">C</span>
      <h1>We couldn’t load your campus.</h1>
      <p>
        Check your connection and Supabase migrations, then try again. Your records are still stored
        securely.
      </p>
      <Button onClick={reset}>Try again</Button>
      <a href="/login">Return to sign in</a>
    </main>
  );
}
