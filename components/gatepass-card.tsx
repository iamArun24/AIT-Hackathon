'use client';
import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { RefreshCw, ShieldCheck, Clock3, ArrowUpRight, UserRound } from 'lucide-react';
import type { Pass } from '@/lib/types';
import { api } from '@/lib/client-api';
import { canIssueCredential, passState, type PassState } from '@/lib/domain';
import { dateTime, label, requestId } from '@/lib/utils';
import { Badge, Button, ErrorMessage } from './ui';
const placeholder: Record<PassState, string> = {
  UPCOMING: 'Generate a secure QR when you reach the gate',
  READY: 'Generate a secure QR to continue',
  OUTSIDE: 'Generate a fresh QR to record your return',
  OVERDUE: 'Generate a fresh QR to record your return',
  EXPIRED: 'This pass expired before any exit',
  REVOKED: 'This pass was revoked by administration',
  COMPLETED: 'This journey is complete',
};
export function GatepassCard({
  pass,
  timezone,
  onChange,
}: {
  pass: Pass;
  timezone: string;
  onChange?: () => void;
}) {
  const [credential, setCredential] = useState<{ token: string; expires_at: string } | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // Re-derive the pass state as its window opens or closes.
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!credential) return;
    const tick = () =>
      setRemaining(Math.max(0, Math.ceil((Date.parse(credential.expires_at) - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [credential]);
  const state = passState(pass, now);
  const canUse = canIssueCredential(state);
  async function generate() {
    setBusy(true);
    setError('');
    try {
      setCredential(await api(`passes/${pass.id}/qr-token`, {}));
    } catch (e) {
      setError((e as Error).message);
      onChange?.();
    } finally {
      setBusy(false);
    }
  }
  const holder = pass.request?.profiles;
  return (
    <div className="gatepass">
      <div className="gatepass-header">
        <span>
          <ShieldCheck size={19} /> CAMPUSFLOW PASS
        </span>
        <Badge status={state === 'READY' || state === 'UPCOMING' ? pass.pass_status : state} />
      </div>
      <div className="gatepass-identity">
        <div className="avatar">
          <UserRound />
        </div>
        <h3>{holder?.full_name ?? 'Campus pass'}</h3>
        <p>
          {holder?.roll_number ?? 'Roll number not assigned'}
          {pass.request ? ` · ${requestId(pass.request.reference)} · ${label(pass.request.leave_type)}` : ''}
        </p>
      </div>
      <div className="qr-area">
        {canUse && credential && remaining > 0 ? (
          <QRCodeSVG value={credential.token} size={200} marginSize={3} level="M" />
        ) : (
          <div className="qr-placeholder">
            <ShieldCheck size={44} />
            <span>{placeholder[state]}</span>
          </div>
        )}
      </div>
      <div className="qr-countdown">
        <Clock3 size={14} />
        {canUse && remaining > 0
          ? `Credential refresh needed in ${remaining}s`
          : canUse && credential
            ? 'Credential expired. Generate a fresh QR.'
            : 'Credentials are short-lived and single-use.'}
      </div>
      <div className="pass-info">
        <span>
          Movement
          <Badge status={pass.movement} />
        </span>
        <span>
          Departure<strong>{dateTime(pass.valid_from, timezone)}</strong>
        </span>
        <span>
          Expected return<strong>{dateTime(pass.valid_until, timezone)}</strong>
        </span>
      </div>
      {pass.request?.leave_type === 'ACADEMIC_OUTPASS' && canUse && (
        <div className="info-note">
          Single-use same-day outpass · expires automatically after return or when the authorized
          window ends.
        </div>
      )}
      {state === 'OVERDUE' && (
        <div className="info-note">
          Your return is overdue. A fresh QR can still be used to record your return.
        </div>
      )}
      {state === 'UPCOMING' && (
        <div className="info-note">
          Your exit window opens at {dateTime(pass.valid_from, timezone)}. Security cannot record an
          exit before then.
        </div>
      )}
      {state === 'EXPIRED' && (
        <div className="info-note">
          The authorized window closed without an exit. Submit a new request if you still need to
          leave.
        </div>
      )}
      <ErrorMessage message={error} />
      {canUse && (
        <Button className="full-width" busy={busy} onClick={generate}>
          <RefreshCw size={16} />
          {credential ? 'Refresh secure QR' : 'Generate secure QR'}
          <ArrowUpRight size={16} />
        </Button>
      )}
      <p className="pass-note">
        Show your campus ID at the gate. A scan verifies authorization; security confirms the
        movement.
      </p>
    </div>
  );
}
