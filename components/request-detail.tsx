'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock3,
  ShieldCheck,
  X,
  ArrowRight,
  MapPin,
  CalendarDays,
  Paperclip,
  Upload,
  BookOpen,
} from 'lucide-react';
import type {
  RequestRow,
  Workspace,
  Role,
  Extension,
  ExtensionStep,
  Step,
  TimetableConflict,
  DirectoryPerson,
} from '@/lib/types';
import { api, upload } from '@/lib/client-api';
import {
  canRequestExtension,
  DEFAULT_OUTPASS_END,
  DEFAULT_OUTPASS_START,
  normalizeClockTime,
  validateOutpassWindow,
  zonedParts,
  zonedToIso,
} from '@/lib/domain';
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_TYPES } from '@/lib/attachments';
import { dateTime, label, requestId } from '@/lib/utils';
import { Badge, Button, ErrorMessage, Field, PersonSearch } from './ui';
function StepIcon({ status }: { status: string }) {
  return status === 'APPROVED' ? (
    <Check size={14} />
  ) : status === 'REJECTED' ? (
    <X size={14} />
  ) : (
    <Clock3 size={14} />
  );
}
function stepNote(s: { status: string; decided_at: string | null }, tz: string) {
  if (s.decided_at) return dateTime(s.decided_at, tz);
  if (s.status === 'PENDING') return 'Ready for the assigned approver';
  if (s.status === 'CANCELLED') return 'Closed without a decision';
  return 'Awaiting previous stage';
}
export function RequestDetail({
  request,
  data,
  role,
  onUpdate,
}: {
  request: RequestRow;
  data: Workspace;
  role: Role;
  onUpdate: () => void;
}) {
  const [r, setR] = useState(request);
  const [conflicts, setConflicts] = useState<TimetableConflict[] | null>(null);
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [extend, setExtend] = useState(false);
  const [returnAt, setReturnAt] = useState('');
  const [outpassReturnTime, setOutpassReturnTime] = useState('');
  const [reason, setReason] = useState('');
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [revoke, setRevoke] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED' | null>(null);
  const tz = data.settings.timezone;
  const me = data.profile?.id;
  const pass = r.gate_pass;
  const extensions = r.leave_extensions ?? [];
  const reload = useCallback(async () => {
    try {
      setR(await api<RequestRow>(`requests/${request.id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [request.id]);
  useEffect(() => {
    void reload();
    api<TimetableConflict[]>(`requests/${request.id}/timetable`)
      .then(setConflicts)
      .catch(() => setConflicts(null));
  }, [reload, request.id]);
  const step = r.approval_steps.find(
    (s) => s.assigned_approver_id === me && s.status === 'PENDING'
  );
  async function action(path: string, body: unknown, close = true) {
    setBusy(true);
    setError('');
    try {
      await api(path, body);
      setDecision(null);
      setConfirmWithdraw(false);
      setExtend(false);
      setRevoke(false);
      setRemarks('');
      if (close) onUpdate();
      else await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="detail">
      <div className="detail-top">
        <span className="eyebrow">{requestId(r.reference)}</span>
        <Badge status={r.status} />
        {r.priority === 'EMERGENCY' && <Badge status="EMERGENCY" />}
      </div>
      <h3>{label(r.leave_type)}</h3>
      <p className="muted">
        {r.profiles?.full_name ?? 'Student'}
        {r.profiles?.roll_number ? ` · ${r.profiles.roll_number}` : ''}
        {r.leave_categories ? ` · ${r.leave_categories.name}` : ''}
      </p>
      <div className="detail-grid">
        <div>
          <CalendarDays size={16} />
          <span>
            Departure<strong>{dateTime(r.starts_at, tz)}</strong>
          </span>
        </div>
        <div>
          <Clock3 size={16} />
          <span>
            Expected return<strong>{dateTime(r.expected_return_at, tz)}</strong>
          </span>
        </div>
        <div>
          <MapPin size={16} />
          <span>
            Destination<strong>{r.destination}</strong>
          </span>
        </div>
        <div>
          <ShieldCheck size={16} />
          <span>
            Applied policy
            <strong>
              {r.policy_snapshot?.name ?? 'Policy'} · v{r.policy_version}
            </strong>
          </span>
        </div>
      </div>
      <div className="reason-box">
        <span className="eyebrow">REASON</span>
        <p>{r.reason}</p>
      </div>
      {conflicts && conflicts.length > 0 && (
        <div className="info-note conflict-note">
          <BookOpen size={17} />
          <div>
            <strong>
              {conflicts.length} timetabled class{conflicts.length > 1 ? 'es' : ''} during this
              absence
            </strong>
            <ul>
              {conflicts.slice(0, 8).map((c, i) => (
                <li key={i}>
                  {c.date} · {c.starts_at.slice(0, 5)}–{c.ends_at.slice(0, 5)} · {c.title}
                </li>
              ))}
            </ul>
            {conflicts.length > 8 && <small>And {conflicts.length - 8} more.</small>}
          </div>
        </div>
      )}
      <Attachments
        request={r}
        canUpload={role === 'STUDENT' && r.status === 'PENDING' && r.student_id === me}
        onUploaded={reload}
      />
      <h4 className="section-label">Approval journey</h4>
      <ol className="timeline">
        <li className="done">
          <span className="timeline-icon">
            <Check size={14} />
          </span>
          <div>
            <strong>Application submitted</strong>
            <small>{dateTime(r.submitted_at, tz)}</small>
          </div>
        </li>
        {[...r.approval_steps]
          .sort((a, b) => a.stage_number - b.stage_number)
          .map((s) => (
            <li
              key={s.id}
              className={s.status === 'APPROVED' ? 'done' : s.status === 'PENDING' ? 'current' : ''}
            >
              <span className="timeline-icon">
                <StepIcon status={s.status} />
              </span>
              <div>
                <strong>
                  Stage {s.stage_number} · {label(s.approver_role)} <Badge status={s.status} />
                </strong>
                <small>{stepNote(s, tz)}</small>
                {s.decision_remarks && <p>{s.decision_remarks}</p>}
                {role === 'ADMIN' && ['PENDING', 'WAITING'].includes(s.status) && (
                  <Reassign kind="APPROVAL" step={s} onDone={() => void reload()} />
                )}
              </div>
            </li>
          ))}
        <li className={pass ? 'done' : ''}>
          <span className="timeline-icon">
            <ShieldCheck size={14} />
          </span>
          <div>
            <strong>Digital gatepass {pass ? 'issued' : 'issuance'}</strong>
            <small>
              {pass
                ? `${label(pass.movement)} · ${label(pass.pass_status)}`
                : 'Issued when every mandatory stage is approved'}
            </small>
          </div>
        </li>
      </ol>
      {extensions.length > 0 && <h4 className="section-label">Leave extensions</h4>}
      {extensions.map((e) => (
        <ExtensionCard
          key={e.id}
          extension={e}
          me={me}
          role={role}
          tz={tz}
          busy={busy}
          onDecide={(decision, text) =>
            action(`extensions/${e.id}/decision`, { decision, remarks: text })
          }
          onReassigned={() => void reload()}
        />
      ))}
      {step && r.status === 'PENDING' && (
        <div className="decision-box">
          <h4>Your decision is needed</h4>
          <Field label="Remarks (required for rejection)">
            <textarea
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              maxLength={2000}
              rows={3}
              placeholder="Add a note for the student"
            />
          </Field>
          {decision ? (
            <div className="confirmation">
              <p>
                Confirm {decision === 'APPROVED' ? 'approval' : 'rejection'} of{' '}
                {requestId(r.reference)}? This decision is recorded in the audit trail.
              </p>
              <div className="button-row">
                <Button variant="ghost" onClick={() => setDecision(null)}>
                  Back
                </Button>
                <Button
                  variant={decision === 'REJECTED' ? 'danger' : 'primary'}
                  busy={busy}
                  onClick={() => action(`approvals/${step.id}/decision`, { decision, remarks })}
                >
                  Confirm {decision === 'APPROVED' ? 'approval' : 'rejection'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="button-row">
              <Button variant="danger" onClick={() => setDecision('REJECTED')}>
                <X size={16} />
                Reject
              </Button>
              <Button onClick={() => setDecision('APPROVED')}>
                <Check size={16} />
                Approve request
              </Button>
            </div>
          )}
        </div>
      )}
      {role === 'STUDENT' && r.status === 'PENDING' && (
        <div className="button-row">
          {confirmWithdraw ? (
            <>
              <span>Withdraw this pending request?</span>
              <Button variant="ghost" onClick={() => setConfirmWithdraw(false)}>
                Keep request
              </Button>
              <Button
                variant="danger"
                busy={busy}
                onClick={() => action(`requests/${r.id}/withdraw`, {})}
              >
                Confirm withdrawal
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={() => setConfirmWithdraw(true)}>
              Withdraw request
            </Button>
          )}
        </div>
      )}
      {role === 'STUDENT' &&
        r.status === 'APPROVED' &&
        canRequestExtension(pass) &&
        !extensions.some((e) => e.status === 'PENDING') && (
          <div>
            {!extend ? (
              <Button variant="secondary" onClick={() => setExtend(true)}>
                Request an extension <ArrowRight size={16} />
              </Button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const isOutpass = r.leave_type === 'ACADEMIC_OUTPASS';
                  const minW = normalizeClockTime(
                    data.settings.outpass_start_time,
                    DEFAULT_OUTPASS_START
                  );
                  const maxW = normalizeClockTime(
                    data.settings.outpass_end_time,
                    DEFAULT_OUTPASS_END
                  );
                  const outpassDate = zonedParts(r.starts_at, tz).date;
                  const nextReturnIso = isOutpass
                    ? zonedToIso(outpassDate, outpassReturnTime, tz)
                    : new Date(returnAt).toISOString();
                  if (Date.parse(nextReturnIso) <= Date.parse(r.expected_return_at)) {
                    setError('Choose a return later than your current expected return.');
                    return;
                  }
                  if (isOutpass) {
                    const problem = validateOutpassWindow(r.starts_at, nextReturnIso, tz, minW, maxW);
                    if (problem) {
                      setError(problem);
                      return;
                    }
                  }
                  void action(
                    `requests/${r.id}/extension`,
                    { return_at: nextReturnIso, reason },
                    false
                  );
                }}
              >
                <p className="muted">
                  A longer absence is re-checked against campus policy and may need more approvers
                  than your original request.
                  {r.leave_type === 'ACADEMIC_OUTPASS'
                    ? ` Academic outpasses must remain on ${zonedParts(r.starts_at, tz).date} and end by ${normalizeClockTime(data.settings.outpass_end_time, DEFAULT_OUTPASS_END)} (${tz}).`
                    : ''}
                </p>
                {r.leave_type === 'ACADEMIC_OUTPASS' ? (
                  <Field
                    label={`New expected return time (${zonedParts(r.starts_at, tz).date}, up to ${normalizeClockTime(data.settings.outpass_end_time, DEFAULT_OUTPASS_END)})`}
                  >
                    <input
                      type="time"
                      required
                      min={zonedParts(r.expected_return_at, tz).time}
                      max={normalizeClockTime(
                        data.settings.outpass_end_time,
                        DEFAULT_OUTPASS_END
                      )}
                      value={outpassReturnTime}
                      onChange={(e) => setOutpassReturnTime(e.target.value)}
                    />
                  </Field>
                ) : (
                  <Field label="New expected return · device timezone">
                    <input
                      type="datetime-local"
                      required
                      value={returnAt}
                      onChange={(e) => setReturnAt(e.target.value)}
                    />
                  </Field>
                )}
                <Field label="Why do you need more time?">
                  <textarea
                    required
                    minLength={10}
                    maxLength={2000}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </Field>
                <div className="button-row">
                  <Button type="button" variant="ghost" onClick={() => setExtend(false)}>
                    Cancel
                  </Button>
                  <Button busy={busy}>Submit extension request</Button>
                </div>
              </form>
            )}
          </div>
        )}
      {role === 'ADMIN' && pass && !['COMPLETED', 'REVOKED'].includes(pass.pass_status) && (
        <div>
          {!revoke ? (
            <Button variant="danger" onClick={() => setRevoke(true)}>
              Revoke gatepass
            </Button>
          ) : (
            <div className="confirmation">
              <p>Revocation blocks new exits. An already-outside student can still return.</p>
              <Field label="Document the reason">
                <textarea
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  minLength={5}
                  maxLength={2000}
                />
              </Field>
              <div className="button-row">
                <Button variant="ghost" onClick={() => setRevoke(false)}>
                  Back
                </Button>
                <Button
                  variant="danger"
                  busy={busy}
                  disabled={revokeReason.trim().length < 5}
                  onClick={() => action(`passes/${pass.id}/revoke`, { reason: revokeReason })}
                >
                  Confirm revocation
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      <ErrorMessage message={error} />
    </div>
  );
}
function ExtensionCard({
  extension: e,
  me,
  role,
  tz,
  busy,
  onDecide,
  onReassigned,
}: {
  extension: Extension;
  me: string | undefined;
  role: Role;
  tz: string;
  busy: boolean;
  onDecide: (decision: 'APPROVED' | 'REJECTED', remarks: string) => void;
  onReassigned: () => void;
}) {
  const [remarks, setRemarks] = useState('');
  const steps = [...e.extension_steps].sort((a, b) => a.stage_number - b.stage_number);
  // Extensions created before staged routing were assigned to one reviewer.
  const mine =
    e.status === 'PENDING' &&
    (steps.some((s) => s.assigned_approver_id === me && s.status === 'PENDING') ||
      (!steps.length && e.assigned_approver_id === me));
  return (
    <div className="extension-card">
      <strong>Extension to {dateTime(e.requested_return_at, tz)}</strong>
      <Badge status={e.status} />
      <p>{e.reason}</p>
      {e.policy_snapshot && (
        <small>
          Routed under {e.policy_snapshot.name} · v{e.policy_version}
          {e.total_hours ? ` · ${e.total_hours} hours in total` : ''}
        </small>
      )}
      {steps.length > 0 && (
        <ol className="timeline compact-timeline">
          {steps.map((s) => (
            <li
              key={s.id}
              className={s.status === 'APPROVED' ? 'done' : s.status === 'PENDING' ? 'current' : ''}
            >
              <span className="timeline-icon">
                <StepIcon status={s.status} />
              </span>
              <div>
                <strong>
                  Stage {s.stage_number} · {label(s.approver_role)} <Badge status={s.status} />
                </strong>
                <small>{stepNote(s, tz)}</small>
                {s.decision_remarks && <p>{s.decision_remarks}</p>}
                {role === 'ADMIN' &&
                  e.status === 'PENDING' &&
                  ['PENDING', 'WAITING'].includes(s.status) && (
                    <Reassign kind="EXTENSION" step={s} onDone={onReassigned} />
                  )}
              </div>
            </li>
          ))}
        </ol>
      )}
      {e.remarks && <small>{e.remarks}</small>}
      {mine && (
        <>
          <Field label="Extension remarks (required for rejection)">
            <textarea
              value={remarks}
              onChange={(v) => setRemarks(v.target.value)}
              maxLength={2000}
            />
          </Field>
          <div className="button-row">
            <Button
              variant="secondary"
              busy={busy}
              disabled={remarks.trim().length < 3}
              onClick={() => onDecide('REJECTED', remarks)}
            >
              Reject extension
            </Button>
            <Button busy={busy} onClick={() => onDecide('APPROVED', remarks)}>
              Approve extension
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
function Reassign({
  kind,
  step,
  onDone,
}: {
  kind: 'APPROVAL' | 'EXTENSION';
  step: Step | ExtensionStep;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [person, setPerson] = useState<DirectoryPerson | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!open)
    return (
      <button type="button" className="text-button" onClick={() => setOpen(true)}>
        Reassign this step
      </button>
    );
  return (
    <div className="confirmation">
      <PersonSearch
        label={`New ${label(step.approver_role).toLowerCase()} approver`}
        roles={step.approver_role}
        value={person}
        onChange={setPerson}
      />
      <Field label="Reason for reassignment">
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          minLength={5}
          maxLength={2000}
        />
      </Field>
      <ErrorMessage message={error} />
      <div className="button-row">
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button
          busy={busy}
          disabled={!person || reason.trim().length < 5}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              await api('admin/reassign', {
                kind,
                step_id: step.id,
                approver_id: person!.id,
                reason,
              });
              setOpen(false);
              onDone();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Confirm reassignment
        </Button>
      </div>
    </div>
  );
}
function Attachments({
  request: r,
  canUpload,
  onUploaded,
}: {
  request: RequestRow;
  canUpload: boolean;
  onUploaded: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const files = r.request_attachments ?? [];
  if (!files.length && !canUpload) return null;
  return (
    <div className="attachments">
      <h4 className="section-label">Supporting documents</h4>
      {files.length ? (
        <ul>
          {files.map((f) => (
            <li key={f.id}>
              <Paperclip size={14} />
              <a href={`/api/attachments/${f.id}`} target="_blank" rel="noopener noreferrer">
                {f.file_name}
              </a>
              <small>{Math.max(1, Math.round(f.size_bytes / 1024))} KB</small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No documents attached.</p>
      )}
      {canUpload && files.length < 5 && (
        <label className="button button-secondary upload-button">
          <Upload size={15} />
          {busy ? 'Uploading…' : 'Add a document'}
          <input
            type="file"
            hidden
            disabled={busy}
            accept={Object.keys(ATTACHMENT_TYPES).join(',')}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setError('');
              if (file.size > ATTACHMENT_MAX_BYTES) {
                setError('Documents must be 5 MB or smaller.');
                return;
              }
              setBusy(true);
              try {
                await upload(`requests/${r.id}/attachments`, file);
                onUploaded();
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
      )}
      {canUpload && <small className="muted">PDF, PNG or JPEG · up to 5 MB · 5 documents</small>}
      <ErrorMessage message={error} />
    </div>
  );
}
