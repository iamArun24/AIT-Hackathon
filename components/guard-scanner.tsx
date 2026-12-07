'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ScanLine,
  ShieldCheck,
  UserRound,
  ArrowUpRight,
  LogIn,
  LogOut,
  WifiOff,
  CheckCircle2,
  Search,
} from 'lucide-react';
import type { Html5Qrcode } from 'html5-qrcode';
import type { Workspace, Verification, GateEvent, GuardMatch } from '@/lib/types';
import { api } from '@/lib/client-api';
import { dateTime } from '@/lib/utils';
import { Badge, Button, ErrorMessage, Field } from './ui';
export function GuardScanner({ data, onUpdate }: { data: Workspace; onUpdate: () => void }) {
  const [camera, setCamera] = useState(false);
  const [devices, setDevices] = useState<{ id: string; label: string }[]>([]);
  const [selected, setSelected] = useState('');
  const [token, setToken] = useState('');
  const [gate, setGate] = useState(data.gates.find((g) => g.active)?.id ?? '');
  const [verified, setVerified] = useState<Verification | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [identity, setIdentity] = useState(false);
  const [online, setOnline] = useState(true);
  const [event, setEvent] = useState<GateEvent | null>(null);
  const [seconds, setSeconds] = useState(0);
  const scanner = useRef<Html5Qrcode | null>(null);
  const command = useRef(crypto.randomUUID());
  const verifying = useRef(false);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
      const current = scanner.current;
      if (current?.isScanning) void current.stop().catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!verified) return;
    const tick = () =>
      setSeconds(
        Math.max(0, Math.ceil((Date.parse(verified.token_expires_at) - Date.now()) / 1000))
      );
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [verified]);
  async function stop() {
    if (scanner.current?.isScanning) await scanner.current.stop();
    setCamera(false);
  }
  async function verify(value: string) {
    if (verifying.current) return;
    verifying.current = true;
    setBusy(true);
    setError('');
    setVerified(null);
    setEvent(null);
    setIdentity(false);
    try {
      if (!navigator.onLine) throw new Error('You’re offline. Reconnect before verifying a pass.');
      const result = await api<Verification>('gate/verify', { token: value.trim() });
      setToken(value.trim());
      setVerified(result);
      command.current = crypto.randomUUID();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      verifying.current = false;
    }
  }
  async function start() {
    setError('');
    try {
      if (!window.isSecureContext)
        throw new Error('Camera access requires HTTPS or localhost. Use manual verification here.');
      const { Html5Qrcode } = await import('html5-qrcode');
      const cameras = await Html5Qrcode.getCameras();
      setDevices(cameras);
      if (!cameras.length)
        throw new Error('No camera is available. Use the manual credential field.');
      const current = (scanner.current ??= new Html5Qrcode('campusflow-scanner'));
      await current.start(
        selected || { facingMode: 'environment' },
        { fps: 8, qrbox: { width: 230, height: 230 } },
        (value) => {
          void stop().then(() => verify(value));
        },
        () => {}
      );
      setCamera(true);
    } catch (e) {
      setError(
        `Camera unavailable. Check browser permission or use manual verification. ${(e as Error).message ?? ''}`
      );
    }
  }
  async function confirm() {
    if (!verified || !identity) return;
    setBusy(true);
    setError('');
    try {
      if (!navigator.onLine)
        throw new Error(
          'Reconnect to record this movement. No offline confirmation has been made.'
        );
      const result = await api<GateEvent>('gate/confirm', {
        token,
        gate_id: gate,
        direction: verified.action,
        command_id: command.current,
      });
      setEvent(result);
      setVerified(null);
      setIdentity(false);
      onUpdate();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="scanner-layout">
      <section className="panel scanner-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">SECURE GATE OPERATIONS</span>
            <h2>Scan. Verify. Confirm.</h2>
          </div>
          <ScanLine size={22} />
        </div>
        {!online && (
          <div className="error-message">
            <WifiOff size={18} /> You’re offline. Verification and movement confirmation require a
            connection.
          </div>
        )}
        <div className={`camera-frame ${camera ? 'camera-active' : ''}`}>
          <div id="campusflow-scanner" />
          {!camera && (
            <div className="camera-placeholder">
              <div className="scan-brackets">
                <ScanLine size={58} strokeWidth={1} />
              </div>
              <h3>Ready for the next journey</h3>
              <p>Position the student’s QR inside the frame.</p>
            </div>
          )}
          <div className="scan-corner tl" />
          <div className="scan-corner tr" />
          <div className="scan-corner bl" />
          <div className="scan-corner br" />
        </div>
        <div className="scanner-controls">
          {devices.length > 1 && (
            <select
              aria-label="Camera"
              value={selected}
              disabled={camera}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">Rear camera (automatic)</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          )}
          <Button onClick={camera ? stop : start} disabled={!data.configured || !online || busy}>
            <Camera size={17} />
            {camera ? 'Stop camera' : 'Start camera'}
          </Button>
        </div>
        <div className="divider-label">OR VERIFY MANUALLY</div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verify(token);
          }}
        >
          <Field label="Secure QR credential">
            <textarea
              rows={2}
              value={token}
              onChange={(e) => {
                setToken(e.target.value);
                setVerified(null);
              }}
              placeholder="Paste the 64-character credential"
              autoComplete="off"
              spellCheck={false}
              maxLength={64}
              required
            />
          </Field>
          <Button
            variant="secondary"
            className="full-width"
            busy={busy}
            disabled={!data.configured || !online || token.length !== 64}
          >
            Verify pass <ArrowUpRight size={16} />
          </Button>
        </form>
        <IdentityLookup data={data} online={online} />
      </section>
      <section className="panel verification-panel">
        <div className="panel-heading">
          <h2>Verification result</h2>
          <ShieldCheck size={20} />
        </div>
        <Field label="Operating gate">
          <select value={gate} onChange={(e) => setGate(e.target.value)}>
            {!data.gates.length && <option value="">No gates configured</option>}
            {data.gates
              .filter((g) => g.active)
              .map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
          </select>
        </Field>
        <ErrorMessage message={error} />
        {event ? (
          <div className="gate-success" role="status">
            <CheckCircle2 size={46} />
            <h3>{event.direction === 'EXIT' ? 'Exit recorded' : 'Welcome back'}</h3>
            <p>{dateTime(event.recorded_at, data.settings.timezone)}</p>
            {event.late && <Badge status="OVERDUE" />}
            <p>The movement is saved in the campus ledger.</p>
          </div>
        ) : verified ? (
          <div className="verified-result">
            <div className={verified.late ? 'result-banner amber' : 'result-banner'}>
              <ShieldCheck size={18} />
              {verified.late
                ? 'Late return · authorized to record'
                : 'Credential verified by server'}
              <small>{seconds > 0 ? `${seconds}s remaining` : 'Expired · rescan required'}</small>
            </div>
            <div className="guard-identity">
              {verified.photo_url ? (
                <img
                  src={verified.photo_url}
                  alt="Student identity photograph"
                  width={80}
                  height={80}
                />
              ) : (
                <span className="avatar">
                  <UserRound size={34} />
                </span>
              )}
              <h3>{verified.student_name}</h3>
              <p>{verified.roll_number}</p>
              {!verified.photo_url && (
                <small>Photo unavailable. Check the student’s campus ID.</small>
              )}
            </div>
            <dl className="verify-facts">
              <div>
                <dt>Category</dt>
                <dd>{verified.category}</dd>
              </div>
              <div>
                <dt>Movement</dt>
                <dd>
                  <Badge status={verified.movement} />
                </dd>
              </div>
              <div>
                <dt>Pass status</dt>
                <dd>
                  <Badge status={verified.pass_status} />
                </dd>
              </div>
              <div>
                <dt>Expected return</dt>
                <dd>{dateTime(verified.valid_until, data.settings.timezone)}</dd>
              </div>
            </dl>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={identity}
                onChange={(e) => setIdentity(e.target.checked)}
              />
              <span>I have checked the student’s campus ID and identity.</span>
            </label>
            <Button
              className="full-width"
              busy={busy}
              disabled={!identity || !gate || !online || seconds === 0}
              onClick={confirm}
            >
              {verified.action === 'EXIT' ? <LogOut size={18} /> : <LogIn size={18} />}Confirm{' '}
              {verified.action.toLowerCase()}
            </Button>
            <small className="muted">
              A scan alone does not record movement. Confirmation consumes this credential.
            </small>
          </div>
        ) : (
          <div className="empty">
            <ShieldCheck size={48} strokeWidth={1} />
            <h3>Every movement, accounted for.</h3>
            <p>
              Scan a student’s pass to check their identity, authorization and next permitted
              movement.
            </p>
            <span className="secure-caption">
              <span className="live-dot" /> Server verification required
            </span>
          </div>
        )}
      </section>
    </div>
  );
}
/**
 * Find a student's pass by roll number or name when they cannot show a QR yet. Informational
 * only: recording movement still requires a fresh credential from the student's own device.
 */
function IdentityLookup({ data, online }: { data: Workspace; online: boolean }) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<GuardMatch[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <details className="identity-lookup">
      <summary>
        <Search size={15} /> Look up a student without a QR
      </summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            setMatches(await api<GuardMatch[]>('gate/lookup', { query: query.trim() }));
          } catch (err) {
            setError((err as Error).message);
            setMatches(null);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Roll number or name">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            minLength={3}
            maxLength={80}
            required
            autoComplete="off"
          />
        </Field>
        <Button
          variant="secondary"
          busy={busy}
          disabled={!data.configured || !online || query.trim().length < 3}
        >
          Search passes
        </Button>
      </form>
      <ErrorMessage message={error} />
      {matches &&
        (matches.length ? (
          <ul className="lookup-results">
            {matches.map((m) => (
              <li key={m.pass_id}>
                <strong>{m.student_name}</strong>
                <small>
                  {m.roll_number ?? 'No roll number'} · {m.category} · until{' '}
                  {dateTime(m.valid_until, data.settings.timezone)}
                </small>
                <span>
                  <Badge status={m.late ? 'OVERDUE' : m.movement} />
                  {m.next_action ? (
                    <small>Next: {m.next_action.toLowerCase()} · ask for a fresh QR</small>
                  ) : (
                    <small>Exit window not open yet</small>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No usable pass matches. The student may need a new request.</p>
        ))}
    </details>
  );
}
