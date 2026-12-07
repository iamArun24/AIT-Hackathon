'use client';
import { useState } from 'react';
import { ArrowRight, GraduationCap, ShieldCheck, ArrowUpRight, Eye, EyeOff } from 'lucide-react';
import { api } from '@/lib/client-api';
import { Button, ErrorMessage, Field } from './ui';
import { FloatingArt } from './story/floating-art';
import { ReplayStoryButton } from './story/story-gate';
export function AuthForm({
  mode,
  configured,
  expired = false,
}: {
  mode: 'login' | 'recover' | 'reset';
  configured: boolean;
  expired?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    expired
      ? 'Your session or recovery link has expired. Sign in again, or request a new recovery link.'
      : ''
  );
  const [success, setSuccess] = useState('');
  const [visible, setVisible] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api(`auth/${mode}`, values);
      if (mode === 'login') {
        window.location.href = '/';
        return;
      }
      setSuccess(
        mode === 'recover'
          ? 'If this account exists, a password recovery link has been sent. Check your inbox.'
          : 'Your password has been updated. You can return to your dashboard.'
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-layout">
      <section className="auth-story">
        <FloatingArt variant="auth" className="auth-3d" />
        <a href="/" className="brand">
          <span className="brand-symbol">
            <GraduationCap />
          </span>
          Campus<span>Flow</span>
          <em>FOR CAMPUS LIFE</em>
        </a>
        <div className="auth-story-content">
          <span className="eyebrow light">LESS PAPER. MORE POSSIBILITIES.</span>
          <h1>
            Your next move. <br />
            All connected.
          </h1>
          <p>
            From your first request to a welcome back at the gate. One thoughtful space for every
            campus permission.
          </p>
          <div className="auth-route">
            <span>Request</span>
            <ArrowRight />
            <span>Approve</span>
            <ArrowRight />
            <span>Go</span>
          </div>
          <ReplayStoryButton />
        </div>
        <div className="auth-story-footer">
          <ShieldCheck size={19} />
          <span>Secure permissions. Clear accountability.</span>
          <span className="auth-year">CAMPUSFLOW / 01</span>
        </div>
      </section>
      <section className="auth-main">
        <a href="/" className="auth-back">
          Back to CampusFlow <ArrowUpRight size={16} />
        </a>
        <div className="auth-card">
          <span className="eyebrow">YOUR CAMPUS, SIMPLIFIED</span>
          <h2>
            {mode === 'login'
              ? 'Good to see you again.'
              : mode === 'recover'
                ? 'Let’s get you back in.'
                : 'A fresh start.'}
          </h2>
          <p>
            {mode === 'login'
              ? 'Sign in with your campus account to continue.'
              : mode === 'recover'
                ? 'We’ll send a recovery link to your registered email.'
                : 'Choose a new password with at least 12 characters.'}
          </p>
          {!configured && (
            <div className="setup-inline">
              <strong>Connect Supabase to get started</strong>
              <span>
                Add your project URL and publishable key to .env.local, apply the migrations, and
                provision a campus account. See README.md for the exact steps.
              </span>
            </div>
          )}
          <form onSubmit={submit}>
            {mode !== 'reset' && (
              <Field label="College email">
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder={
                    configured ? 'you@college.edu' : 'Locked until Supabase is connected'
                  }
                  required
                  disabled={!configured}
                />
              </Field>
            )}
            {mode !== 'recover' && (
              <Field label="Password">
                <div className="password-input">
                  <input
                    name="password"
                    type={visible ? 'text' : 'password'}
                    autoComplete={mode === 'reset' ? 'new-password' : 'current-password'}
                    minLength={mode === 'reset' ? 12 : 8}
                    placeholder={
                      configured ? 'Enter your password' : 'Locked until Supabase is connected'
                    }
                    required
                    disabled={!configured}
                  />
                  <button
                    type="button"
                    aria-label={visible ? 'Hide password' : 'Show password'}
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </Field>
            )}
            {mode === 'login' && (
              <div className="auth-options">
                <span>
                  <ShieldCheck size={14} /> Secure campus sign-in
                </span>
                <a href="/forgot-password">Forgot password?</a>
              </div>
            )}
            <ErrorMessage message={error} />
            {success && (
              <div className="success-message" role="status">
                {success}
              </div>
            )}
            <Button className="full-width" busy={busy} disabled={!configured}>
              {mode === 'login'
                ? 'Sign in to CampusFlow'
                : mode === 'recover'
                  ? 'Send recovery link'
                  : 'Update password'}
              <ArrowRight size={17} />
            </Button>
          </form>
          <p className="auth-note">
            {mode === 'login' ? (
              'Need an account? Your campus administrator can provision one for you.'
            ) : (
              <a href="/login">Back to sign in</a>
            )}
          </p>
          {mode === 'reset' && success && (
            <a href="/" className="button button-secondary">
              Open dashboard
            </a>
          )}
        </div>
        <footer className="auth-legal">One Campus. Every Permission. Completely Connected.</footer>
      </section>
    </main>
  );
}
