'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  Trash2,
  ArrowRight,
  ShieldCheck,
  Search,
  Settings2,
  Users,
  GitBranch,
  Check,
  UserPlus,
  RefreshCw,
  AlertTriangle,
  Upload,
} from 'lucide-react';
import type {
  Workspace,
  Policy,
  Stage,
  Conditions,
  PersonRow,
  DirectoryPerson,
  Assignment,
  Audit,
  Diagnostics,
  TimetableBlock,
} from '@/lib/types';
import { roles } from '@/lib/types';
import { api, useList } from '@/lib/client-api';
import { label, dateTime } from '@/lib/utils';
import {
  DEFAULT_OUTPASS_END,
  DEFAULT_OUTPASS_START,
  matchesPolicy,
  normalizeClockTime,
  parseTimetable,
  weekdays,
} from '@/lib/domain';
import {
  Badge,
  Button,
  Modal,
  Field,
  ErrorMessage,
  Empty,
  Pager,
  ListStatus,
  PersonSearch,
} from './ui';
type Update = () => void;
function useMutation(onUpdate: Update) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  async function mutate(path: string, body: unknown) {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await api(path, body);
      setSuccess('Saved. The change has been recorded in the audit trail.');
      onUpdate();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, success, mutate, setError };
}
function Result({ error, success }: { error: string; success: string; [key: string]: unknown }) {
  return (
    <>
      <ErrorMessage message={error} />
      {success && (
        <div className="success-message" role="status">
          <Check size={16} />
          {success}
        </div>
      )}
    </>
  );
}
export function PolicyPanel({ data, onUpdate }: { data: Workspace; onUpdate: Update }) {
  const [edit, setEdit] = useState<Policy | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [priority, setPriority] = useState(100);
  const [active, setActive] = useState(true);
  const [conditions, setConditions] = useState<Conditions>({});
  const [stages, setStages] = useState<Stage[]>([{ stage: 1, role: 'FACULTY' }]);
  const [student, setStudent] = useState<DirectoryPerson | null>(null);
  const [hours, setHours] = useState(2);
  const [emergency, setEmergency] = useState(false);
  const [kind, setKind] = useState('ACADEMIC_OUTPASS');
  const [confirm, setConfirm] = useState(false);
  const mutation = useMutation(onUpdate);
  function open(p: Policy | null) {
    setEdit(p);
    setName(p?.name ?? '');
    setPriority(p?.priority ?? 100);
    setActive(p?.active ?? true);
    setConditions(p?.conditions ?? {});
    setStages(p?.stages ?? [{ stage: 1, role: 'FACULTY' }]);
    setConfirm(false);
  }
  function condition(key: keyof Conditions, value: string) {
    setConditions((prev) => {
      const next = { ...prev };
      if (value === '') {
        delete next[key];
        return next;
      }
      return {
        ...next,
        [key]:
          key === 'emergency'
            ? value === 'true'
            : ['min_hours', 'max_hours'].includes(key)
              ? Number(value)
              : value,
      };
    });
  }
  return (
    <>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Approval policies</h2>
            <p>Explicit rules. Predictable routing. Preserved history.</p>
          </div>
          <Button onClick={() => open(null)}>
            <Plus size={16} />
            Create policy
          </Button>
        </div>
        {data.policies.length ? (
          <div className="policy-list">
            {data.policies.map((p) => (
              <div className="policy-row" key={p.id}>
                <span className="type-icon lilac">
                  <GitBranch size={19} />
                </span>
                <div>
                  <strong>
                    {p.name}{' '}
                    <small>
                      v{p.version} · Priority {p.priority}
                    </small>
                  </strong>
                  <div className="route-chips">
                    {p.stages.map((s, i) => (
                      <span key={i}>
                        {i > 0 && <ArrowRight size={12} />}
                        <b>{s.stage}</b>
                        {label(s.role)}
                      </span>
                    ))}
                  </div>
                  <small>
                    {Object.entries(p.conditions)
                      .map(([k, v]) => `${label(k)}: ${String(v)}`)
                      .join(' · ') || 'Matches all requests'}
                  </small>
                </div>
                <Badge status={p.active ? 'ACTIVE' : 'INACTIVE'} />
                <Button variant="secondary" onClick={() => open(p)}>
                  New version
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setEdit(p);
                    setConfirm(true);
                  }}
                >
                  {p.active ? 'Deactivate' : 'Activate'}
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <Empty
            icon={<GitBranch />}
            title="Set the rules for your campus."
            description="Add a policy with conditions and mandatory approvers. Requests without a matching route fail safely."
          />
        )}
      </section>
      <Modal
        open={edit !== undefined && !confirm}
        onClose={() => setEdit(undefined)}
        title={edit ? 'Create a new policy version' : 'Build an approval policy'}
        description="Existing requests keep the policy snapshot and approvers assigned at submission."
        wide
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await mutation.mutate('admin/policies', {
                name,
                priority,
                active,
                conditions,
                stages,
              })
            )
              setEdit(undefined);
          }}
        >
          <div className="form-grid">
            <Field label="Policy name">
              <input
                required
                minLength={3}
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="Priority (lower wins)">
              <input
                type="number"
                min={0}
                max={10000}
                required
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value))}
              />
            </Field>
            <Field label="Request type">
              <select
                value={conditions.leave_type ?? ''}
                onChange={(e) => condition('leave_type', e.target.value)}
              >
                <option value="">Any type</option>
                <option value="ACADEMIC_OUTPASS">Academic outpass</option>
                <option value="HOSTEL_LEAVE">Hostel leave</option>
              </select>
            </Field>
            <Field label="Residency">
              <select
                value={conditions.residency_type ?? ''}
                onChange={(e) => condition('residency_type', e.target.value)}
              >
                <option value="">Any residency</option>
                <option value="HOSTELLER">Hostel resident</option>
                <option value="DAY_SCHOLAR">Day scholar</option>
              </select>
            </Field>
            <Field label="Department">
              <select
                value={conditions.department_id ?? ''}
                onChange={(e) => condition('department_id', e.target.value)}
              >
                <option value="">Any department</option>
                {data.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Hostel">
              <select
                value={conditions.hostel_id ?? ''}
                onChange={(e) => condition('hostel_id', e.target.value)}
              >
                <option value="">Any hostel</option>
                {data.hostels.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Minimum duration (hours)">
              <input
                type="number"
                min={0}
                step="0.5"
                value={conditions.min_hours ?? ''}
                onChange={(e) => condition('min_hours', e.target.value)}
              />
            </Field>
            <Field label="Maximum duration (hours)">
              <input
                type="number"
                min={0.1}
                step="0.5"
                value={conditions.max_hours ?? ''}
                onChange={(e) => condition('max_hours', e.target.value)}
              />
            </Field>
            <Field label="Emergency classification">
              <select
                value={conditions.emergency === undefined ? '' : String(conditions.emergency)}
                onChange={(e) => condition('emergency', e.target.value)}
              >
                <option value="">Any priority</option>
                <option value="true">Emergency only</option>
                <option value="false">Normal only</option>
              </select>
            </Field>
          </div>
          <h4>Mandatory approval stages</h4>
          <p className="muted">
            Use the same stage number for parallel approvals. Every approver in a stage must
            approve.
          </p>
          {stages.map((s, i) => (
            <div className="stage-builder" key={i}>
              <Field label="Stage">
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={s.stage}
                  onChange={(e) =>
                    setStages(
                      stages.map((v, j) => (j === i ? { ...v, stage: Number(e.target.value) } : v))
                    )
                  }
                />
              </Field>
              <Field label="Assigned role">
                <select
                  value={s.role}
                  onChange={(e) =>
                    setStages(
                      stages.map((v, j) =>
                        j === i ? { ...v, role: e.target.value as Stage['role'] } : v
                      )
                    )
                  }
                >
                  <option value="FACULTY">Assigned faculty</option>
                  <option value="WARDEN">Assigned warden</option>
                </select>
              </Field>
              <button
                className="icon-button"
                type="button"
                aria-label="Remove stage"
                disabled={stages.length === 1}
                onClick={() => setStages(stages.filter((_, j) => j !== i))}
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            disabled={stages.length >= 10}
            onClick={() =>
              setStages([
                ...stages,
                { stage: Math.max(...stages.map((s) => s.stage)) + 1, role: 'WARDEN' },
              ])
            }
          >
            <Plus size={15} />
            Add stage
          </Button>
          <div className="policy-preview">
            <h4>Preview policy conditions</h4>
            <div className="form-grid">
              <PersonSearch label="Student" roles="STUDENT" value={student} onChange={setStudent} />
              <Field label="Request type">
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="ACADEMIC_OUTPASS">Academic outpass</option>
                  <option value="HOSTEL_LEAVE">Hostel leave</option>
                </select>
              </Field>
              <Field label="Duration in hours">
                <input
                  type="number"
                  value={hours}
                  min={0.1}
                  step="0.5"
                  onChange={(e) => setHours(Number(e.target.value))}
                />
              </Field>
            </div>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={emergency}
                onChange={(e) => setEmergency(e.target.checked)}
              />
              Emergency request
            </label>
            {student && (
              <p>
                {matchesPolicy(conditions, student, kind, hours, emergency)
                  ? 'Conditions match this profile and request.'
                  : 'Conditions do not match this profile and request.'}{' '}
                Approver availability is revalidated on submission.
              </p>
            )}
          </div>
          <label className="checkbox-row">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Activate this new version (replaces previous active versions with the same name)
          </label>
          <Result {...mutation} />
          <div className="form-footer">
            <span>
              <ShieldCheck size={15} />
              Changes are versioned and audited.
            </span>
            <Button busy={mutation.busy}>Save policy version</Button>
          </div>
        </form>
      </Modal>
      <Modal
        open={confirm && edit !== undefined && edit !== null}
        onClose={() => {
          setConfirm(false);
          setEdit(undefined);
        }}
        title={`${edit?.active ? 'Deactivate' : 'Activate'} this policy?`}
      >
        <p>
          This changes routing for new submissions. Existing requests retain their original
          workflows.
        </p>
        <Result {...mutation} />
        <Button
          busy={mutation.busy}
          onClick={async () => {
            if (
              await mutation.mutate('admin/manage', {
                operation: 'toggle_policy',
                payload: { id: edit?.id, active: !edit?.active },
              })
            ) {
              setConfirm(false);
              setEdit(undefined);
            }
          }}
        >
          Confirm change
        </Button>
      </Modal>
    </>
  );
}

export function PeoplePanel({ data, onUpdate }: { data: Workspace; onUpdate: Update }) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [status, setStatus] = useState('');
  const [revision, setRevision] = useState(0);
  const list = useList<PersonRow>('people', { search, role: roleFilter, status }, revision);
  const [personId, setPersonId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<PersonRow | null>(null);
  const [tab, setTab] = useState<'profile' | 'roles'>('profile');
  const [invite, setInvite] = useState(false);
  const changed = () => {
    setRevision((n) => n + 1);
    onUpdate();
  };
  const mutation = useMutation(changed);
  const [disable, setDisable] = useState<string | null>(null);
  // Keep the open person in sync with the latest page after a change.
  const person = list.rows.find((p) => p.id === personId) ?? snapshot;
  const scopeName = (id: string | null) =>
    id
      ? ([...data.hostels, ...data.departments, ...data.gates].find((s) => s.id === id)?.name ?? id)
      : '';
  return (
    <>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Campus people</h2>
            <p>Verified profiles and explicitly authorized access · {list.count} matching people</p>
          </div>
          <Button onClick={() => setInvite(true)}>
            <UserPlus size={16} />
            Invite person
          </Button>
        </div>
        <div className="table-toolbar">
          <div className="input-with-icon">
            <Search size={16} />
            <input
              placeholder="Find a name, email or roll number"
              aria-label="Search people"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            aria-label="Filter role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
          >
            <option value="">All roles</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {label(r)}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter account status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All accounts</option>
            <option value="ACTIVE">Active</option>
            <option value="DISABLED">Disabled</option>
          </select>
        </div>
        <ListStatus loading={list.loading} error={list.error} />
        {list.rows.length > 0 && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>PERSON</th>
                  <th>RESIDENCY</th>
                  <th>AUTHORIZED ROLES</th>
                  <th>ACCOUNT</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.rows.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.full_name}</strong>
                      <small>{p.roll_number ?? p.email}</small>
                    </td>
                    <td>{label(p.residency_type)}</td>
                    <td>
                      {p.user_roles
                        .filter((r) => r.active)
                        .map((r) => (
                          <span key={r.id} className="role-tag">
                            {label(r.role)}
                          </span>
                        ))}
                    </td>
                    <td>
                      <Badge status={p.account_status} />
                    </td>
                    <td>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setPersonId(p.id);
                          setSnapshot(p);
                          setTab('profile');
                        }}
                      >
                        Manage
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.loaded && !list.rows.length && (
          <Empty
            icon={<Users />}
            title={
              search || roleFilter || status ? 'No matching people.' : 'Bring your campus together.'
            }
            description="Invite verified campus members by email. Public sign-up never grants campus privileges."
          />
        )}
        <Pager {...list} onPage={list.setPage} noun="people" />
      </section>
      <InviteModal data={data} open={invite} onClose={() => setInvite(false)} onDone={changed} />
      <Modal
        open={!!person}
        onClose={() => {
          setPersonId(null);
          setSnapshot(null);
        }}
        title={`Manage ${person?.full_name ?? 'person'}`}
        wide
      >
        <div className="tabs">
          <button className={tab === 'profile' ? 'active' : ''} onClick={() => setTab('profile')}>
            Verified profile
          </button>
          <button className={tab === 'roles' ? 'active' : ''} onClick={() => setTab('roles')}>
            Roles & scopes
          </button>
        </div>
        {person && tab === 'profile' && (
          <form
            key={person.id}
            onSubmit={async (e) => {
              e.preventDefault();
              const f = Object.fromEntries(new FormData(e.currentTarget));
              await mutation.mutate('admin/manage', {
                operation: 'profile',
                payload: {
                  id: person.id,
                  ...f,
                  hostel_id: f.hostel_id || null,
                  room_id: f.room_id || null,
                  department_id: f.department_id || null,
                },
              });
            }}
          >
            <div className="form-grid">
              <Field label="Residency">
                <select name="residency_type" defaultValue={person.residency_type}>
                  <option value="DAY_SCHOLAR">Day scholar</option>
                  <option value="HOSTELLER">Hostel resident</option>
                </select>
              </Field>
              <Field label="Department">
                <select name="department_id" defaultValue={person.department_id ?? ''}>
                  <option value="">Unassigned</option>
                  {data.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Hostel">
                <select name="hostel_id" defaultValue={person.hostel_id ?? ''}>
                  <option value="">No hostel</option>
                  {data.hostels.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Room">
                <select name="room_id" defaultValue={person.room_id ?? ''}>
                  <option value="">No room</option>
                  {data.rooms.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} · {data.hostels.find((h) => h.id === d.hostel_id)?.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Account status">
                <select name="account_status" defaultValue={person.account_status}>
                  <option value="ACTIVE">Active</option>
                  <option value="DISABLED">Disabled</option>
                </select>
              </Field>
            </div>
            <p className="muted">
              Profile changes are audited. Disabling an account blocks its sessions from campus data
              and actions.
            </p>
            <Button busy={mutation.busy}>Save verified profile</Button>
          </form>
        )}
        {person && tab === 'roles' && (
          <>
            <div className="role-list">
              {person.user_roles
                .filter((r) => r.active)
                .map((r) => (
                  <div key={r.id}>
                    <span>
                      <strong>{label(r.role)}</strong>
                      <small>
                        {label(r.scope_type)}
                        {r.scope_id ? ` · ${scopeName(r.scope_id)}` : ''}
                      </small>
                    </span>
                    <Button variant="ghost" onClick={() => setDisable(r.id)}>
                      Remove
                    </Button>
                  </div>
                ))}
              {!person.user_roles.some((r) => r.active) && (
                <p className="muted">No active roles. This account cannot open any dashboard.</p>
              )}
            </div>
            <RoleForm
              data={data}
              busy={mutation.busy}
              onSubmit={(payload) =>
                mutation.mutate('admin/manage', {
                  operation: 'role',
                  payload: { ...payload, user_id: person.id },
                })
              }
            />
          </>
        )}
        <Result {...mutation} />
      </Modal>
      <Modal open={!!disable} onClose={() => setDisable(null)} title="Remove this role assignment?">
        <p>
          The account will lose this role’s authority immediately. Historical decisions will remain.
        </p>
        <Result {...mutation} />
        <Button
          variant="danger"
          busy={mutation.busy}
          onClick={async () => {
            if (
              await mutation.mutate('admin/manage', {
                operation: 'disable_role',
                payload: { id: disable },
              })
            )
              setDisable(null);
          }}
        >
          Confirm removal
        </Button>
      </Modal>
    </>
  );
}
type Scope = 'INSTITUTION' | 'HOSTEL' | 'DEPARTMENT' | 'GATE';
/** Role + scope pickers where the location list always matches the chosen scope type. */
function ScopeFields({
  data,
  role,
  onRole,
  scope,
  onScope,
}: {
  data: Workspace;
  role: string;
  onRole: (role: string) => void;
  scope: Scope;
  onScope: (scope: Scope) => void;
}) {
  const places =
    scope === 'HOSTEL' ? data.hostels : scope === 'DEPARTMENT' ? data.departments : data.gates;
  return (
    <>
      <Field label="Role">
        <select
          name="role"
          value={role}
          onChange={(e) => {
            onRole(e.target.value);
            if (e.target.value === 'ADMIN') onScope('INSTITUTION');
          }}
        >
          {roles.map((r) => (
            <option key={r} value={r}>
              {label(r)}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Scope type">
        <select
          name="scope_type"
          value={scope}
          disabled={role === 'ADMIN'}
          onChange={(e) => onScope(e.target.value as Scope)}
        >
          <option value="INSTITUTION">Institution</option>
          <option value="HOSTEL">Hostel</option>
          <option value="DEPARTMENT">Department</option>
          <option value="GATE">Gate</option>
        </select>
      </Field>
      {scope !== 'INSTITUTION' && (
        <Field label={`${label(scope)} scope`}>
          <select name="scope_id" required defaultValue="">
            <option value="">Choose a {label(scope).toLowerCase()}</option>
            {places.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
      )}
    </>
  );
}
function RoleForm({
  data,
  busy,
  onSubmit,
}: {
  data: Workspace;
  busy: boolean;
  onSubmit: (payload: Record<string, unknown>) => Promise<boolean>;
}) {
  const [role, setRole] = useState('STUDENT');
  const [scope, setScope] = useState<Scope>('INSTITUTION');
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget));
        await onSubmit({
          role,
          scope_type: scope,
          scope_id: scope === 'INSTITUTION' ? null : f.scope_id || null,
        });
      }}
    >
      <h4>Add an authorized role</h4>
      <div className="form-grid">
        <ScopeFields data={data} role={role} onRole={setRole} scope={scope} onScope={setScope} />
      </div>
      <Button busy={busy}>Grant authorized role</Button>
    </form>
  );
}
function InviteModal({
  data,
  open,
  onClose,
  onDone,
}: {
  data: Workspace;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [role, setRole] = useState('STUDENT');
  const [scope, setScope] = useState<Scope>('INSTITUTION');
  const [residency, setResidency] = useState('DAY_SCHOLAR');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  return (
    <Modal
      open={open}
      onClose={() => {
        setSent('');
        setError('');
        onClose();
      }}
      title="Invite a campus member"
      description="They receive an email link to set a password. Access starts with the role you grant here."
      wide
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
          setBusy(true);
          setError('');
          setSent('');
          try {
            await api('admin/invite', {
              email: f.email.trim(),
              full_name: f.full_name,
              role,
              scope_type: scope,
              scope_id: scope === 'INSTITUTION' ? null : f.scope_id || null,
              roll_number: f.roll_number || null,
              residency_type: residency,
              department_id: f.department_id || null,
              hostel_id: residency === 'HOSTELLER' ? f.hostel_id || null : null,
              year: f.year ? Number(f.year) : null,
              section: f.section || null,
            });
            setSent(`Invitation sent to ${f.email}.`);
            form.reset();
            onDone();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="form-grid">
          <Field label="College email">
            <input name="email" type="email" required maxLength={200} autoComplete="off" />
          </Field>
          <Field label="Full name">
            <input name="full_name" required minLength={2} maxLength={100} />
          </Field>
          <ScopeFields data={data} role={role} onRole={setRole} scope={scope} onScope={setScope} />
          <Field label="Residency">
            <select value={residency} onChange={(e) => setResidency(e.target.value)}>
              <option value="DAY_SCHOLAR">Day scholar</option>
              <option value="HOSTELLER">Hostel resident</option>
            </select>
          </Field>
          {residency === 'HOSTELLER' && (
            <Field label="Hostel">
              <select name="hostel_id" required defaultValue="">
                <option value="">Choose hostel</option>
                {data.hostels.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Department (optional)">
            <select name="department_id" defaultValue="">
              <option value="">Unassigned</option>
              {data.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          {role === 'STUDENT' && (
            <>
              <Field label="Roll number (optional)">
                <input name="roll_number" maxLength={40} />
              </Field>
              <Field label="Year (optional)">
                <input name="year" type="number" min={1} max={8} />
              </Field>
              <Field label="Section (optional)">
                <input name="section" maxLength={20} />
              </Field>
            </>
          )}
        </div>
        <ErrorMessage message={error} />
        {sent && (
          <div className="success-message" role="status">
            <Check size={16} />
            {sent}
          </div>
        )}
        <div className="form-footer">
          <span>
            <ShieldCheck size={15} />
            Requires the server-side service key and Auth email delivery.
          </span>
          <Button busy={busy}>Send invitation</Button>
        </div>
      </form>
    </Modal>
  );
}

export function AssignmentsPanel({ data, onUpdate }: { data: Workspace; onUpdate: Update }) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<'student_id' | 'hostel_id' | 'department_id'>('student_id');
  const [approver, setApprover] = useState<DirectoryPerson | null>(null);
  const [student, setStudent] = useState<DirectoryPerson | null>(null);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState('1');
  const [revision, setRevision] = useState(0);
  const list = useList<Assignment>('assignments', { search, active }, revision);
  const [disable, setDisable] = useState<string | null>(null);
  const mutation = useMutation(() => {
    setRevision((n) => n + 1);
    onUpdate();
  });
  return (
    <>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Approver assignments</h2>
            <p>
              Student assignments take precedence, then hostel, then department. Ambiguous matches
              block submission.
            </p>
          </div>
          <Button
            onClick={() => {
              setApprover(null);
              setStudent(null);
              setOpen(true);
            }}
          >
            <Plus size={16} />
            Add assignment
          </Button>
        </div>
        <div className="table-toolbar">
          <div className="input-with-icon">
            <Search size={16} />
            <input
              placeholder="Approver or student name, email or roll number"
              aria-label="Search assignments"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            aria-label="Filter assignment status"
            value={active}
            onChange={(e) => setActive(e.target.value)}
          >
            <option value="1">Active</option>
            <option value="0">Inactive</option>
            <option value="">All</option>
          </select>
        </div>
        <ListStatus loading={list.loading} error={list.error} />
        {list.rows.length > 0 && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>APPROVER</th>
                  <th>ROLE</th>
                  <th>SCOPE</th>
                  <th>STATUS</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.rows.map((a) => (
                  <tr key={a.id}>
                    <td>{a.approver?.full_name ?? 'Unknown'}</td>
                    <td>{label(a.role)}</td>
                    <td>
                      {a.student
                        ? `Student · ${a.student.full_name}${a.student.roll_number ? ` (${a.student.roll_number})` : ''}`
                        : a.hostel
                          ? `Hostel · ${a.hostel.name}`
                          : a.department
                            ? `Department · ${a.department.name}`
                            : 'Unknown'}
                    </td>
                    <td>
                      <Badge status={a.active ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                    <td>
                      {a.active && (
                        <Button variant="ghost" onClick={() => setDisable(a.id)}>
                          Deactivate
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.loaded && !list.rows.length && (
          <Empty
            icon={<GitBranch />}
            title="Give every request a clear destination."
            description="Assign mentors and wardens to students, hostels or departments. Required approvers must have an active matching role and scope."
          />
        )}
        <Pager {...list} onPage={list.setPage} noun="assignments" />
      </section>
      <Modal open={open} onClose={() => setOpen(false)} title="Assign an approver">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const f = Object.fromEntries(new FormData(e.currentTarget));
            const target = scope === 'student_id' ? student?.id : f.target;
            if (!approver || !target) {
              mutation.setError('Choose an approver and an assigned scope.');
              return;
            }
            if (
              await mutation.mutate('admin/manage', {
                operation: 'assignment',
                payload: {
                  approver_id: approver.id,
                  role: f.role,
                  student_id: null,
                  hostel_id: null,
                  department_id: null,
                  [scope]: target,
                },
              })
            )
              setOpen(false);
          }}
        >
          <PersonSearch
            label="Approver"
            roles="FACULTY,WARDEN"
            value={approver}
            onChange={setApprover}
          />
          <Field label="Role">
            <select name="role">
              <option value="FACULTY">Faculty</option>
              <option value="WARDEN">Warden</option>
            </select>
          </Field>
          <Field label="Assign by">
            <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
              <option value="student_id">Individual student</option>
              <option value="hostel_id">Hostel</option>
              <option value="department_id">Department</option>
            </select>
          </Field>
          {scope === 'student_id' ? (
            <PersonSearch label="Student" roles="STUDENT" value={student} onChange={setStudent} />
          ) : (
            <Field label="Assigned scope">
              <select name="target" required defaultValue="">
                <option value="">Choose a scope</option>
                {(scope === 'hostel_id' ? data.hostels : data.departments).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Result {...mutation} />
          <Button busy={mutation.busy}>Save assignment</Button>
        </form>
      </Modal>
      <Modal open={!!disable} onClose={() => setDisable(null)} title="Deactivate this assignment?">
        <p>
          This changes routing for new requests. Pending stages retain their original assigned
          approver; reassign them from the request if needed.
        </p>
        <Result {...mutation} />
        <Button
          variant="danger"
          onClick={async () => {
            if (
              await mutation.mutate('admin/manage', {
                operation: 'disable_assignment',
                payload: { id: disable },
              })
            )
              setDisable(null);
          }}
          busy={mutation.busy}
        >
          Confirm deactivation
        </Button>
      </Modal>
    </>
  );
}

export function FacilitiesPanel({ data, onUpdate }: { data: Workspace; onUpdate: Update }) {
  const [operation, setOperation] = useState('department');
  const [toggle, setToggle] = useState<{ operation: string; id: string; active: boolean } | null>(
    null
  );
  const mutation = useMutation(onUpdate);
  return (
    <div className="two-columns">
      <section className="panel padded">
        <span className="eyebrow">CAMPUS DIRECTORY</span>
        <h2>Make the campus yours.</h2>
        <p className="muted">
          Create the reference records used by verified profiles, policies and gate operations.
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const f = Object.fromEntries(new FormData(e.currentTarget));
            await mutation.mutate('admin/manage', {
              operation,
              payload: { ...f, sensitive: f.sensitive === 'on' },
            });
          }}
        >
          <Field label="Record type">
            <select value={operation} onChange={(e) => setOperation(e.target.value)}>
              {['department', 'hostel', 'room', 'gate', 'category'].map((o) => (
                <option key={o} value={o}>
                  {label(o)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Name">
            <input name="name" required minLength={operation === 'room' ? 1 : 2} maxLength={100} />
          </Field>
          {operation === 'room' && (
            <Field label="Hostel">
              <select name="hostel_id" required>
                <option value="">Choose hostel</option>
                {data.hostels.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {operation === 'category' && (
            <label className="checkbox-row">
              <input type="checkbox" name="sensitive" />
              Sensitive category
            </label>
          )}
          <Result {...mutation} />
          <Button busy={mutation.busy}>
            <Plus size={16} />
            Create {operation}
          </Button>
        </form>
      </section>
      <section className="panel padded">
        <h2>Campus records</h2>
        {[
          { title: 'Departments', items: data.departments },
          { title: 'Hostels', items: data.hostels },
          { title: 'Rooms (up to 500)', items: data.rooms },
          { title: 'Campus gates', items: data.gates },
          { title: 'Leave categories', items: data.categories },
        ].map((group) => (
          <div className="directory-group" key={group.title}>
            <h4>
              {group.title} <small>{group.items.length}</small>
            </h4>
            {group.items.length ? (
              group.items.map((item) => (
                <div key={item.id}>
                  <span>{item.name}</span>
                  {item.active !== undefined && (
                    <>
                      <Badge status={item.active ? 'ACTIVE' : 'INACTIVE'} />
                      <button
                        className="text-button"
                        onClick={() =>
                          setToggle({
                            operation:
                              group.title === 'Campus gates' ? 'toggle_gate' : 'toggle_category',
                            id: item.id,
                            active: !item.active,
                          })
                        }
                      >
                        {item.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </>
                  )}
                </div>
              ))
            ) : (
              <p className="muted">No records configured.</p>
            )}
          </div>
        ))}
      </section>
      <Modal open={!!toggle} onClose={() => setToggle(null)} title="Change record availability?">
        <p>This affects new requests or gate operations using this record.</p>
        <Result {...mutation} />
        <Button
          busy={mutation.busy}
          onClick={async () => {
            if (
              toggle &&
              (await mutation.mutate('admin/manage', {
                operation: toggle.operation,
                payload: { id: toggle.id, active: toggle.active },
              }))
            )
              setToggle(null);
          }}
        >
          Confirm change
        </Button>
      </Modal>
    </div>
  );
}

export function SettingsPanel({ data, onUpdate }: { data: Workspace; onUpdate: Update }) {
  const mutation = useMutation(onUpdate);
  const [confirm, setConfirm] = useState<Record<string, unknown> | null>(null);
  return (
    <section className="panel padded settings-panel">
      <span className="eyebrow">INSTITUTIONAL CONFIGURATION</span>
      <h2>Rules that fit your campus.</h2>
      <p className="muted">
        These are configurable operational rules, not official institutional policy.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget));
          setConfirm({
            ...f,
            max_days: Number(f.max_days),
            token_seconds: Number(f.token_seconds),
            reminder_minutes: Number(f.reminder_minutes),
            emergency_contact_required: f.emergency_contact_required === 'on',
            blocked_dates: String(f.blocked_dates)
              .split(',')
              .map((d) => d.trim())
              .filter(Boolean),
          });
        }}
      >
        <div className="form-grid">
          <Field label="Institutional timezone">
            <input name="timezone" defaultValue={data.settings.timezone} required />
          </Field>
          <Field label="Maximum duration (days)">
            <input
              type="number"
              name="max_days"
              min={1}
              max={365}
              defaultValue={data.settings.max_days}
              required
            />
          </Field>
          <Field label="QR credential lifetime (seconds)">
            <input
              type="number"
              name="token_seconds"
              min={30}
              max={300}
              defaultValue={data.settings.token_seconds}
              required
            />
          </Field>
          <Field label="Return reminder lead time (minutes)">
            <input
              type="number"
              name="reminder_minutes"
              min={0}
              max={1440}
              defaultValue={data.settings.reminder_minutes}
              required
            />
          </Field>
          <Field label="Outpass window start (college default 07:00)">
            <input
              type="time"
              name="outpass_start_time"
              defaultValue={normalizeClockTime(
                data.settings.outpass_start_time,
                DEFAULT_OUTPASS_START
              )}
              required
            />
          </Field>
          <Field label="Outpass window end (college default 22:00)">
            <input
              type="time"
              name="outpass_end_time"
              defaultValue={normalizeClockTime(data.settings.outpass_end_time, DEFAULT_OUTPASS_END)}
              required
            />
          </Field>
          <Field
            label="Restricted dates"
            hint="Comma-separated YYYY-MM-DD dates. Blocks new requests and extensions spanning these dates."
          >
            <input
              name="blocked_dates"
              defaultValue={data.settings.blocked_dates.join(', ')}
              placeholder="2026-11-01, 2026-11-02"
            />
          </Field>
          <Field label="Verified timetable source (reference URL)">
            <input
              type="url"
              name="timetable_source"
              defaultValue={data.settings.timetable_source ?? ''}
              placeholder="https://college.edu/timetable"
            />
          </Field>
        </div>
        <label className="checkbox-row">
          <input
            type="checkbox"
            name="emergency_contact_required"
            defaultChecked={data.settings.emergency_contact_required}
          />
          Require an emergency contact for all requests
        </label>
        <div className="info-note">
          <Settings2 size={18} />
          <span>
            Imported timetable classes are shown to approvers as conflicts for human review.
            Scheduled reminders and workflow email require the cron endpoint and secret described in
            DEPLOYMENT.md.
          </span>
        </div>
        <Result {...mutation} />
        <Button>Review settings change</Button>
      </form>
      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title="Apply these institutional settings?"
      >
        <p>
          These settings affect new submissions, QR generation and return reminders. Approval
          workflows already assigned remain intact.
        </p>
        <pre className="review-settings">{JSON.stringify(confirm, null, 2)}</pre>
        <Result {...mutation} />
        <Button
          busy={mutation.busy}
          onClick={async () => {
            if (await mutation.mutate('admin/settings', confirm)) setConfirm(null);
          }}
        >
          Confirm settings
        </Button>
      </Modal>
    </section>
  );
}

export function AuditPanel({ data }: { data: Workspace }) {
  const [search, setSearch] = useState('');
  const [entity, setEntity] = useState('');
  const list = useList<Audit>('audit', { search, entity }, data.metrics.revision);
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Accountability, by design.</h2>
          <p>
            {list.count} append-only audit events. Ordinary campus roles cannot edit this ledger.
          </p>
        </div>
        <ShieldCheck size={22} />
      </div>
      <div className="table-toolbar">
        <div className="input-with-icon">
          <Search size={16} />
          <input
            placeholder="Action, explanation or actor name"
            aria-label="Search audit trail"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter audit entity"
          value={entity}
          onChange={(e) => setEntity(e.target.value)}
        >
          <option value="">All records</option>
          {['REQUEST', 'APPROVAL', 'EXTENSION', 'PASS', 'PROFILE', 'POLICY', 'CONFIG'].map((v) => (
            <option key={v} value={v}>
              {label(v)}
            </option>
          ))}
        </select>
      </div>
      <ListStatus loading={list.loading} error={list.error} />
      {list.rows.length > 0 && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>EVENT</th>
                <th>ACTOR</th>
                <th>TARGET</th>
                <th>RECORDED</th>
                <th>EXPLANATION</th>
              </tr>
            </thead>
            <tbody>
              {list.rows.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{label(a.action)}</strong>
                    <small>{a.entity_type}</small>
                  </td>
                  <td>{a.actor?.full_name ?? (a.actor_id ? a.actor_id.slice(0, 8) : 'System')}</td>
                  <td>
                    <code>{a.entity_id?.slice(0, 8) ?? 'Institution'}</code>
                  </td>
                  <td>{dateTime(a.occurred_at, data.settings.timezone)}</td>
                  <td>{a.explanation ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.loaded && !list.rows.length && (
        <Empty
          icon={<ShieldCheck />}
          title="A clear record of every important action."
          description="Submissions, decisions, movement confirmations and privileged changes appear here."
        />
      )}
      <Pager {...list} onPage={list.setPage} noun="events" />
    </section>
  );
}

/** Read-only configuration health: routing gaps that would block real students. */
export function DiagnosticsPanel({ data }: { data: Workspace }) {
  const [report, setReport] = useState<Diagnostics | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      setReport(await api<Diagnostics>('admin/diagnostics'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    if (data.configured) void run();
  }, [run, data.configured]);
  const gaps = report
    ? [
        !report.active_policies && 'No active approval policy: every submission will be refused.',
        !report.active_gates && 'No active gate: guards cannot record movement.',
        !report.active_categories && 'No active leave category: students cannot submit.',
        report.gates_without_guard.length > 0 &&
          `Gates without an active guard: ${report.gates_without_guard.join(', ')}.`,
        report.hostels_without_warden.length > 0 &&
          `Hostels without an active warden: ${report.hostels_without_warden.join(', ')}.`,
        report.assignments_without_role > 0 &&
          `${report.assignments_without_role} active assignment(s) point to someone without the matching role.`,
        report.students_without_faculty_route.length > 0 &&
          `${report.students_without_faculty_route.length}${report.students_without_faculty_route.length >= 25 ? '+' : ''} student(s) have no unambiguous faculty approver.`,
        report.hostellers_without_warden_route.length > 0 &&
          `${report.hostellers_without_warden_route.length}${report.hostellers_without_warden_route.length >= 25 ? '+' : ''} hostel resident(s) have no unambiguous warden.`,
        report.demo_records > 0 &&
          `${report.demo_records} demo account(s) exist. Remove them before institutional use.`,
      ].filter((g): g is string => Boolean(g))
    : [];
  const unrouted = report
    ? [...report.students_without_faculty_route, ...report.hostellers_without_warden_route]
    : [];
  return (
    <section className="panel padded">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">CONFIGURATION HEALTH</span>
          <h2>Ready for real students?</h2>
        </div>
        <Button variant="secondary" busy={busy} onClick={() => void run()}>
          <RefreshCw size={15} />
          Re-check
        </Button>
      </div>
      <ErrorMessage message={error} />
      {report && (
        <>
          <dl className="verify-facts">
            {[
              ['Active administrators', report.active_admins],
              ['Active students', report.active_students],
              ['Active policies', report.active_policies],
              ['Active gates', report.active_gates],
              ['Schema version', report.schema_version],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          {gaps.length ? (
            <ul className="health-gaps">
              {gaps.map((g) => (
                <li key={g}>
                  <AlertTriangle size={15} />
                  {g}
                </li>
              ))}
            </ul>
          ) : (
            <div className="success-message" role="status">
              <Check size={16} />
              Every checked student has a complete approval route.
            </div>
          )}
          {unrouted.length > 0 && (
            <details>
              <summary>Show affected students</summary>
              <ul className="health-gaps">
                {unrouted.map((u, i) => (
                  <li key={`${u.id}-${i}`}>
                    <strong>{u.name}</strong> · {u.problem.replace(/^[A-Z_]+:\s*/, '')}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

export function TimetablePanel({ data }: { data: Workspace }) {
  const [text, setText] = useState('');
  const [revision, setRevision] = useState(0);
  const list = useList<TimetableBlock>('timetable', { active: '1' }, revision);
  const mutation = useMutation(() => setRevision((n) => n + 1));
  const dept = (id: string | null) =>
    id ? (data.departments.find((d) => d.id === id)?.name ?? 'Department') : 'All departments';
  return (
    <section className="panel padded">
      <span className="eyebrow">TIMETABLE</span>
      <h2>Class schedule for conflict checks</h2>
      <p className="muted">
        Approvers see timetabled classes that fall inside a requested absence. This is guidance for
        a human decision; it never blocks or approves a request by itself.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const parsed = parseTimetable(text, data.departments);
          if (parsed.problems.length) {
            mutation.setError(parsed.problems.slice(0, 5).join(' '));
            return;
          }
          if (!parsed.rows.length) {
            mutation.setError('Add at least one class line.');
            return;
          }
          if (
            await mutation.mutate('admin/timetable', { operation: 'import', payload: parsed.rows })
          )
            setText('');
        }}
      >
        <Field
          label="Import classes"
          hint="One class per line: weekday, start, end, title, department (optional), year (optional), section (optional). Example: Mon, 09:00, 10:00, Data Structures, Computer Science, 2, A"
        >
          <textarea
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Mon, 09:00, 10:00, Data Structures, Computer Science, 2, A"
          />
        </Field>
        <Result {...mutation} />
        <Button busy={mutation.busy}>
          <Upload size={15} />
          Import classes
        </Button>
      </form>
      <ListStatus loading={list.loading} error={list.error} />
      {list.rows.length > 0 && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>DAY</th>
                <th>TIME</th>
                <th>CLASS</th>
                <th>AUDIENCE</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.rows.map((b) => (
                <tr key={b.id}>
                  <td>{weekdays[b.weekday - 1]}</td>
                  <td>
                    {b.starts_at.slice(0, 5)}–{b.ends_at.slice(0, 5)}
                  </td>
                  <td>{b.title}</td>
                  <td>
                    {dept(b.department_id)}
                    {b.year ? ` · Year ${b.year}` : ''}
                    {b.section ? ` · ${b.section}` : ''}
                  </td>
                  <td>
                    <Button
                      variant="ghost"
                      busy={mutation.busy}
                      onClick={() =>
                        void mutation.mutate('admin/timetable', {
                          operation: 'disable',
                          payload: { id: b.id },
                        })
                      }
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.loaded && !list.rows.length && <p className="muted">No classes imported yet.</p>}
      <Pager {...list} onPage={list.setPage} noun="classes" />
    </section>
  );
}
