'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GraduationCap,
  LayoutDashboard,
  CalendarDays,
  BookOpen,
  ClipboardList,
  QrCode,
  History,
  Bell,
  UserRound,
  HelpCircle,
  ChevronDown,
  ArrowUpRight,
  ArrowRight,
  Plus,
  Search,
  Menu,
  X,
  LogOut,
  Settings2,
  ShieldCheck,
  Clock3,
  CheckCircle2,
  FileText,
  Users,
  GitBranch,
  Building2,
  ChartNoAxesCombined,
  ScanLine,
  DoorOpen,
  AlertTriangle,
  CalendarClock,
  RefreshCw,
  ChevronRight,
  ExternalLink,
  Inbox,
  Check,
  CornerUpRight,
  Leaf,
  Layers3,
  Command,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type {
  Workspace,
  Role,
  RequestRow,
  Pass,
  GateEvent,
  Extension,
  Notification,
} from '@/lib/types';
import { browserClient } from '@/lib/supabase/client';
import { api, useList } from '@/lib/client-api';
import { cn, dateTime, initials, label, requestId } from '@/lib/utils';
import { Badge, Button, Empty, Modal, Field, ErrorMessage, Pager, ListStatus } from './ui';
import { RequestForm } from './request-form';
import { RequestDetail } from './request-detail';
import { GatepassCard } from './gatepass-card';
import { GuardScanner } from './guard-scanner';
import { RequestTable, initialFilters, type Filters } from './request-table';
import {
  PolicyPanel,
  PeoplePanel,
  AssignmentsPanel,
  FacilitiesPanel,
  SettingsPanel,
  AuditPanel,
  DiagnosticsPanel,
  TimetablePanel,
} from './admin-panels';
import { Reports } from './reports';
import { FloatingArt } from './story/floating-art';
import { ReplayStoryButton } from './story/story-gate';
interface Nav {
  id: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  action?: 'HOSTEL_LEAVE' | 'ACADEMIC_OUTPASS';
}
function navigation(role: Role, data: Workspace): Nav[] {
  if (role === 'STUDENT')
    return [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      ...(data.profile?.residency_type !== 'DAY_SCHOLAR'
        ? [{ id: 'leave', label: 'Apply for leave', icon: CalendarDays, action: 'HOSTEL_LEAVE' as const }]
        : []),
      { id: 'outpass', label: 'Academic outpass', icon: BookOpen, action: 'ACADEMIC_OUTPASS' },
      {
        id: 'applications',
        label: 'My applications',
        icon: ClipboardList,
        count: data.metrics.pending,
      },
      { id: 'passes', label: 'Digital gatepasses', icon: QrCode },
      { id: 'extensions', label: 'Leave extensions', icon: CalendarClock },
      { id: 'history', label: 'Leave history', icon: History },
    ];
  if (role === 'GUARD')
    return [
      { id: 'scanner', label: 'QR scanner', icon: ScanLine },
      { id: 'events', label: 'Movement ledger', icon: DoorOpen },
    ];
  if (role === 'ADMIN')
    return [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'applications', label: 'Applications', icon: ClipboardList },
      { id: 'people', label: 'Campus people', icon: Users },
      { id: 'assignments', label: 'Approver assignments', icon: Users },
      { id: 'policies', label: 'Approval policies', icon: GitBranch },
      { id: 'facilities', label: 'Campus directory', icon: Building2 },
      { id: 'events', label: 'Gate movements', icon: DoorOpen },
      { id: 'reports', label: 'Reports & insights', icon: ChartNoAxesCombined },
      { id: 'audit', label: 'Audit trail', icon: ShieldCheck },
      { id: 'settings', label: 'Settings', icon: Settings2 },
    ];
  return [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    {
      id: 'approvals',
      label: 'Pending approvals',
      icon: ClipboardList,
      count: data.metrics.actionable,
    },
    { id: 'applications', label: 'Assigned requests', icon: FileText },
    ...(role === 'WARDEN'
      ? [
          { id: 'outside', label: 'Students outside', icon: DoorOpen, count: data.metrics.outside },
          {
            id: 'overdue',
            label: 'Overdue returns',
            icon: AlertTriangle,
            count: data.metrics.overdue,
          },
          { id: 'emergency', label: 'Emergency requests', icon: CalendarClock },
        ]
      : []),
    {
      id: 'extensions',
      label: 'Leave extensions',
      icon: CalendarClock,
      count: data.metrics.extensions,
    },
    { id: 'history', label: 'Request history', icon: History },
  ];
}
const titles: Record<string, string> = {
  overview: 'Overview',
  applications: 'Applications',
  passes: 'Digital gatepasses',
  history: 'Leave history',
  notifications: 'Notifications',
  profile: 'My profile',
  help: 'Help & guidance',
  scanner: 'Gate verification',
  events: 'Movement ledger',
  approvals: 'Pending approvals',
  outside: 'Students outside',
  overdue: 'Overdue returns',
  extensions: 'Leave extensions',
  emergency: 'Emergency requests',
  people: 'Campus people',
  assignments: 'Approver assignments',
  policies: 'Approval policies',
  facilities: 'Campus directory',
  reports: 'Reports & insights',
  audit: 'Audit trail',
  settings: 'Institution settings',
};
export function WorkspaceApp({ initial, role }: { initial: Workspace; role: Role }) {
  const [data, setData] = useState(initial);
  const [view, setView] = useState(role === 'GUARD' ? 'scanner' : 'overview');
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [page, setPage] = useState(1);
  const [mobile, setMobile] = useState(false);
  const [form, setForm] = useState<'HOSTEL_LEAVE' | 'ACADEMIC_OUTPASS' | null>(null);
  const [selected, setSelected] = useState<RequestRow | null>(null);
  const [setup, setSetup] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastSync, setLastSync] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const requestCounter = useRef(0);
  const searchInput = useRef<HTMLInputElement>(null);
  // Reference tables (gates, policies, settings…) are re-fetched only after an edit.
  const needReference = useRef(false);
  const refresh = useCallback(async () => {
    if (!initial.configured) return;
    const seq = ++requestCounter.current;
    setLoading(true);
    const reference = needReference.current;
    const params = new URLSearchParams({
      role,
      page: String(page),
      view,
      reference: reference ? '1' : '0',
    });
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    try {
      const fresh = await api<Partial<Workspace>>(`workspace?${params}`);
      if (seq === requestCounter.current) {
        if (reference) needReference.current = false;
        setData((prev) => ({ ...prev, ...fresh }));
        setError('');
        setLastSync(
          new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: (fresh.settings ?? initial.settings).timezone,
          })
        );
      }
    } catch (e) {
      if (seq === requestCounter.current) setError((e as Error).message);
    } finally {
      if (seq === requestCounter.current) setLoading(false);
    }
  }, [role, page, filters, view, initial.configured]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  /** After an administrative or profile edit, reload reference data as well. */
  const refreshAll = useCallback(() => {
    needReference.current = true;
    void refreshRef.current();
  }, []);
  useEffect(() => {
    const timer = setTimeout(refresh, 300);
    return () => clearTimeout(timer);
  }, [refresh]);
  useEffect(() => {
    const url = new URL(window.location.href);
    const next = url.searchParams.get('view');
    if (next && titles[next]) setView(next);
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        searchInput.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);
  useEffect(() => {
    if (!data.configured || !data.profile) return;
    const db = browserClient();
    const id = data.profile.id;
    let timeout: ReturnType<typeof setTimeout>;
    const update = () => {
      clearTimeout(timeout);
      timeout = setTimeout(() => void refreshRef.current(), 500);
    };
    const channel = db
      .channel(`campusflow-${id}-${role}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${id}` },
        update
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: role === 'STUDENT' ? 'leave_requests' : 'approval_steps',
          filter:
            role === 'STUDENT'
              ? `student_id=eq.${id}`
              : role === 'FACULTY' || role === 'WARDEN'
                ? `assigned_approver_id=eq.${id}`
                : undefined,
        },
        update
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: role === 'STUDENT' ? 'leave_extensions' : 'extension_steps',
          filter:
            role === 'FACULTY' || role === 'WARDEN' ? `assigned_approver_id=eq.${id}` : undefined,
        },
        update
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'gate_passes',
          filter: role === 'STUDENT' ? `student_id=eq.${id}` : undefined,
        },
        update
      )
      .subscribe();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') void refreshRef.current();
    }, 30000);
    const focus = () => void refreshRef.current();
    window.addEventListener('focus', focus);
    return () => {
      clearTimeout(timeout);
      clearInterval(poll);
      window.removeEventListener('focus', focus);
      void db.removeChannel(channel);
    };
  }, [data.configured, data.profile?.id, role]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 5000);
    return () => clearTimeout(t);
  }, [toast]);
  function navigate(next: string) {
    setView(next);
    setPage(1);
    setFilters(initialFilters);
    setMobile(false);
    window.history.replaceState(null, '', `${window.location.pathname}?view=${next}`);
  }
  function apply(type: 'HOSTEL_LEAVE' | 'ACADEMIC_OUTPASS') {
    setMobile(false);
    if (!data.configured) {
      setSetup(true);
      return;
    }
    setForm(type);
  }
  async function open(id: string) {
    try {
      setSelected(await api<RequestRow>(`requests/${id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function notification(id: string, target: string | null) {
    try {
      await api(`notifications/${id}/read`, {});
      void refresh();
      if (target) await open(target);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const nav = navigation(role, data);
  // Greet by given name, skipping honorifics such as "Dr." or "Prof.".
  const firstName =
    data.profile?.full_name
      .split(' ')
      .find((w) => w && !/^(dr|prof|mr|mrs|ms|shri|smt)\.?$/i.test(w)) ?? 'there';
  const today = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: data.settings.timezone,
  }).format(new Date());
  return (
    <div className="app-layout">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      {mobile && (
        <button
          aria-label="Close navigation overlay"
          className="sidebar-backdrop"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={cn('sidebar', mobile && 'sidebar-open')}>
        <a className="brand" href="/">
          <span className="brand-symbol">
            <GraduationCap size={24} />
          </span>
          Campus<span>Flow</span>
          <span className="brand-dot" />
        </a>
        <button
          className="mobile-close icon-button"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        >
          <X />
        </button>
        <div className="workspace-selector">
          <span className="workspace-icon">
            <Building2 size={18} />
          </span>
          <div>
            <strong>Campus workspace</strong>
            <span>{label(role)} portal</span>
          </div>
          <ChevronDown size={15} />
          {data.roles.length > 1 && (
            <select
              aria-label="Switch authorized role"
              value={role}
              onChange={(e) => (window.location.href = `/${e.target.value.toLowerCase()}`)}
            >
              <option value={role}>{label(role)}</option>
              {[...new Set(data.roles.map((r) => r.role))]
                .filter((r) => r !== role)
                .map((r) => (
                  <option key={r} value={r}>
                    {label(r)}
                  </option>
                ))}
            </select>
          )}
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav aria-label="Main navigation">
          {nav.map((n) => (
            <button
              key={n.id}
              className={cn('nav-item', view === n.id && 'nav-active')}
              onClick={() => (n.action ? apply(n.action) : navigate(n.id))}
            >
              <n.icon size={19} strokeWidth={1.75} />
              <span>{n.label}</span>
              {n.count ? (
                <em>{n.count}</em>
              ) : n.action ? (
                <Plus size={13} className="nav-plus" />
              ) : null}
            </button>
          ))}
        </nav>
        <div className="nav-label second-label">PERSONAL</div>
        <nav aria-label="Personal navigation">
          {[
            { id: 'notifications', label: 'Notifications', icon: Bell, count: data.metrics.unread },
            { id: 'profile', label: 'My profile', icon: UserRound },
            { id: 'help', label: 'Help & guidance', icon: HelpCircle },
          ].map((n) => (
            <button
              key={n.id}
              className={cn('nav-item', view === n.id && 'nav-active')}
              onClick={() => navigate(n.id)}
            >
              <n.icon size={19} strokeWidth={1.75} />
              <span>{n.label}</span>
              {n.count ? <em>{n.count}</em> : null}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-tip">
            <span className="tip-icon">
              <Leaf size={18} />
            </span>
            <h4>A little less paperwork.</h4>
            <p>
              A little more peace of mind.
              <br />
              Your campus, connected.
            </p>
            <span className="tip-decoration">✳</span>
            <ReplayStoryButton className="tip-replay">Replay the story</ReplayStoryButton>
          </div>
          <div className="sidebar-profile">
            <span className="avatar small">
              {data.profile ? initials(data.profile.full_name) : <UserRound size={18} />}
            </span>
            <div>
              <strong>{data.profile?.full_name ?? 'Your campus account'}</strong>
              <span>
                {data.profile?.roll_number ??
                  (data.configured ? label(role) : 'Connect to get started')}
              </span>
            </div>
            <button
              className="icon-button"
              aria-label={data.configured ? 'Sign out' : 'Open sign in'}
              disabled={signingOut}
              onClick={async () => {
                if (!data.configured) {
                  window.location.href = '/login';
                  return;
                }
                setSigningOut(true);
                try {
                  await api('auth/logout', {});
                  window.location.href = '/login';
                } catch (e) {
                  setError((e as Error).message);
                  setSigningOut(false);
                }
              }}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobile(true)}
            >
              <Menu size={21} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>{titles[view]}</strong>
          </div>
          <div className="topbar-actions">
            <div className="global-search">
              <Search size={16} />
              <input
                ref={searchInput}
                aria-label="Quick search applications"
                placeholder="Search anything..."
                value={filters.search}
                onChange={(e) => {
                  setFilters({ ...filters, search: e.target.value });
                  setPage(1);
                  if (view !== 'applications') setView('applications');
                }}
              />
              <kbd>
                <Command size={10} />K
              </kbd>
            </div>
            <button
              className="notification-button icon-button"
              aria-label={`Notifications, ${data.metrics.unread} unread`}
              onClick={() => navigate('notifications')}
            >
              <Bell size={19} />
              {data.metrics.unread > 0 && <i />}
            </button>
            <span className="topbar-divider" />
            <button
              className="avatar small top-avatar"
              aria-label="Open profile"
              onClick={() => navigate('profile')}
            >
              {data.profile ? initials(data.profile.full_name) : <UserRound size={17} />}
            </button>
          </div>
        </header>
        <main id="main-content" className="main-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {role === 'STUDENT'
                  ? 'A LITTLE CLARITY FOR YOUR CAMPUS DAY'
                  : role === 'GUARD'
                    ? 'CONFIDENT DECISIONS AT EVERY GATE'
                    : 'YOUR CAMPUS, IN FOCUS'}
              </div>
              <h1>
                {view === 'overview' ? `Hey ${firstName}, welcome back` : titles[view]}
                {view === 'overview' && <span className="greeting-dot">.</span>}
              </h1>
              <p>
                {view === 'overview'
                  ? 'Here’s what’s happening with your campus permissions.'
                  : role === 'GUARD'
                    ? 'Verify authorization. Check identity. Record the movement.'
                    : 'Everything you need, in one connected workspace.'}
              </p>
            </div>
            <div className="date-chip">
              <CalendarDays size={16} />
              <span>{today}</span>
            </div>
          </div>
          {!data.configured && (
            <div className="setup-banner">
              <span>
                <span className="status-dot amber" />
                <strong>Your workspace is ready.</strong> Connect Supabase to bring your campus
                online.
              </span>
              <button onClick={() => setSetup(true)}>
                Finish setup
                <ArrowUpRight size={15} />
              </button>
            </div>
          )}
          {error && (
            <div className="error-banner" role="alert">
              <AlertTriangle size={18} />
              <span>{error}</span>
              <a href="/login">Sign in</a>
              <button className="text-button" onClick={() => void refresh()}>
                Retry
              </button>
            </div>
          )}
          <div className="view-stage" key={view}>
            {view === 'overview' && (
              <>
                <div className="overview-grid">
                  <div className="overview-primary">
                    <Hero
                      role={role}
                      residency={data.profile?.residency_type}
                      onApply={apply}
                      onNavigate={navigate}
                    />
                    <Metrics data={data} role={role} />
                    <RequestTable
                      data={data}
                      role={role}
                      onSelect={setSelected}
                      filters={filters}
                      onFilters={() => navigate('applications')}
                      onPage={setPage}
                      compact
                      loading={loading}
                    />
                  </div>
                  <aside className="overview-secondary">
                    <section className="panel quick-actions">
                      <div className="panel-heading">
                        <h2>Make your next move</h2>
                        <span className="small-star">✳</span>
                      </div>
                      {role === 'STUDENT' ? (
                        <>
                          {data.profile?.residency_type !== 'DAY_SCHOLAR' && (
                            <ActionCard
                              icon={CalendarDays}
                              title="Hostel leave"
                              description="A little time away from campus."
                              color="peach"
                              onClick={() => apply('HOSTEL_LEAVE')}
                            />
                          )}
                          <ActionCard
                            icon={BookOpen}
                            title="Academic outpass"
                            description="Same-day outpass · single use within college hours."
                            color="lilac"
                            onClick={() => apply('ACADEMIC_OUTPASS')}
                          />
                          <ActionCard
                            icon={QrCode}
                            title="Your digital pass"
                            description="Approved? You’re almost on your way."
                            color="mint"
                            onClick={() => navigate('passes')}
                          />
                        </>
                      ) : (
                        <>
                          <ActionCard
                            icon={ClipboardList}
                            title={role === 'ADMIN' ? 'Campus applications' : 'Review your queue'}
                            description="Every request deserves a clear answer."
                            color="lilac"
                            onClick={() =>
                              navigate(role === 'ADMIN' ? 'applications' : 'approvals')
                            }
                          />
                          <ActionCard
                            icon={DoorOpen}
                            title="Verified movement"
                            description="Real exits. Recorded returns."
                            color="mint"
                            onClick={() => navigate(role === 'WARDEN' ? 'outside' : 'events')}
                          />
                          <ActionCard
                            icon={role === 'ADMIN' ? GitBranch : CalendarClock}
                            title={role === 'ADMIN' ? 'Policy configuration' : 'Leave extensions'}
                            description="Keep campus operations moving."
                            color="peach"
                            onClick={() => navigate(role === 'ADMIN' ? 'policies' : 'extensions')}
                          />
                        </>
                      )}
                    </section>
                    <section className="panel journey-guide">
                      <div className="panel-heading">
                        <h2>A clear path forward</h2>
                        <ShieldCheck size={17} />
                      </div>
                      <p>
                        One request. Every permission.
                        <br />
                        Here’s how it comes together.
                      </p>
                      {[
                        {
                          icon: FileText,
                          title: 'Make it official',
                          description: 'Submit your dates and details.',
                        },
                        {
                          icon: Users,
                          title: 'The right people, automatically',
                          description: 'Your campus policy sets the route.',
                        },
                        {
                          icon: QrCode,
                          title: 'Your pass to go',
                          description: 'All approvals in. Secure QR ready.',
                        },
                        {
                          icon: DoorOpen,
                          title: 'Out and safely back',
                          description: 'Security confirms both movements.',
                        },
                      ].map((s, i) => (
                        <div className="guide-step" key={s.title}>
                          <span>
                            <s.icon size={16} />
                          </span>
                          <div>
                            <strong>{s.title}</strong>
                            <small>{s.description}</small>
                          </div>
                          {i < 3 && <i />}
                        </div>
                      ))}
                    </section>
                    <section className="support-card">
                      <HelpCircle size={22} />
                      <div>
                        <h3>A question along the way?</h3>
                        <p>We’ll point you in the right direction.</p>
                      </div>
                      <button
                        aria-label="Open help"
                        className="icon-button"
                        onClick={() => navigate('help')}
                      >
                        <ArrowUpRight size={20} />
                      </button>
                    </section>
                  </aside>
                </div>
                <div className="campus-note">
                  <span className="live-dot" />
                  <span>
                    {data.configured
                      ? `Campus records · ${lastSync ? `Last synced ${lastSync}` : 'Refreshes every 30 seconds'}`
                      : 'Built for a connected campus'}
                  </span>
                  <span>Thoughtful permissions. Less friction.</span>
                </div>
              </>
            )}
            {['applications', 'approvals', 'history', 'emergency'].includes(view) && (
              <RequestTable
                data={data}
                role={role}
                onSelect={setSelected}
                filters={filters}
                onFilters={(f) => {
                  setFilters(f);
                  setPage(1);
                }}
                onPage={setPage}
                view={view}
                loading={loading}
              />
            )}
            {view === 'passes' && (
              <PassesView data={data} onNavigate={navigate} onChange={() => void refresh()} />
            )}
            {view === 'scanner' && role === 'GUARD' && (
              <GuardScanner data={data} onUpdate={() => void refresh()} />
            )}
            {view === 'notifications' && (
              <NotificationsView
                data={data}
                onOpen={(id, target) => void notification(id, target)}
                onChange={() => void refresh()}
              />
            )}
            {view === 'profile' && (
              <ProfilePanel data={data} onUpdate={refreshAll} onSetup={() => setSetup(true)} />
            )}
            {view === 'help' && <HelpPanel onApply={() => apply('ACADEMIC_OUTPASS')} />}
            {view === 'people' && role === 'ADMIN' && (
              <PeoplePanel data={data} onUpdate={refreshAll} />
            )}
            {view === 'assignments' && role === 'ADMIN' && (
              <AssignmentsPanel data={data} onUpdate={refreshAll} />
            )}
            {view === 'policies' && role === 'ADMIN' && (
              <PolicyPanel data={data} onUpdate={refreshAll} />
            )}
            {view === 'facilities' && role === 'ADMIN' && (
              <FacilitiesPanel data={data} onUpdate={refreshAll} />
            )}
            {view === 'settings' && role === 'ADMIN' && (
              <div className="stacked-panels">
                <DiagnosticsPanel data={data} />
                <SettingsPanel data={data} onUpdate={refreshAll} />
                <TimetablePanel data={data} />
              </div>
            )}
            {view === 'audit' && role === 'ADMIN' && <AuditPanel data={data} />}
            {view === 'reports' && role === 'ADMIN' && <Reports data={data} />}
            {view === 'events' && <MovementLedger data={data} />}
            {(view === 'outside' || view === 'overdue') && (
              <OutsidePanel
                data={data}
                overdue={view === 'overdue'}
                onSelect={(id) => void open(id)}
              />
            )}
            {view === 'extensions' && (
              <ExtensionsView data={data} role={role} onSelect={(id) => void open(id)} />
            )}
          </div>
        </main>
        <footer className="app-footer">
          <span>
            CampusFlow <i>·</i> One campus. Completely connected.
          </span>
          <span>
            <ShieldCheck size={12} /> Secure by design
          </span>
        </footer>
      </div>
      <Modal
        open={!!form}
        onClose={() => setForm(null)}
        title={form === 'HOSTEL_LEAVE' ? 'A little time away.' : 'Your academic outpass.'}
        description="Tell us about your plans. We’ll route your request to the right people."
        wide
      >
        {form && (
          <RequestForm
            data={data}
            type={form}
            onDone={() => {
              setForm(null);
              setToast('Request submitted. Your approval journey has started.');
              navigate('applications');
              void refresh();
            }}
          />
        )}
      </Modal>
      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? requestId(selected.reference) : 'Request details'}
        wide
      >
        {selected && (
          <RequestDetail
            key={selected.id}
            request={selected}
            data={data}
            role={role}
            onUpdate={() => {
              setSelected(null);
              setToast('Your action has been recorded.');
              void refresh();
            }}
          />
        )}
      </Modal>
      <SetupModal open={setup} onClose={() => setSetup(false)} />
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={19} />
          {toast}
          <button
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setToast('')}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
function Hero({
  role,
  residency,
  onApply,
  onNavigate,
}: {
  role: Role;
  residency?: 'HOSTELLER' | 'DAY_SCHOLAR';
  onApply: (type: 'HOSTEL_LEAVE' | 'ACADEMIC_OUTPASS') => void;
  onNavigate: (v: string) => void;
}) {
  return (
    <section className="hero">
      <div className="hero-grid" />
      <div className="hero-copy">
        <div className="hero-tag">
          <span /> CAMPUS LIFE, CONNECTED
        </div>
        <h2>
          {role === 'STUDENT' ? (
            <>
              Big plans.
              <br />
              Less paperwork.
            </>
          ) : (
            <>
              One campus.
              <br />A clearer picture.
            </>
          )}
        </h2>
        <p>
          {role === 'STUDENT'
            ? 'A trip home, a quick errand, a day away. Get your permissions in place and be on your way.'
            : 'Bring requests, approvals and verified movement together. The right information for your next decision.'}
        </p>
        <Button
          onClick={() =>
            role === 'STUDENT'
              ? onApply(residency === 'DAY_SCHOLAR' ? 'ACADEMIC_OUTPASS' : 'HOSTEL_LEAVE')
              : onNavigate(role === 'ADMIN' ? 'reports' : 'approvals')
          }
        >
          {role === 'STUDENT'
            ? 'Create a new request'
            : role === 'ADMIN'
              ? 'Explore campus insights'
              : 'Review pending requests'}
          <ArrowUpRight size={17} />
        </Button>
        <span className="hero-caption">
          <ShieldCheck size={13} />
          Built around you. Backed by your campus.
        </span>
      </div>
      <FloatingArt variant="hero" className="hero-3d" fallback={<HeroIllustration />} />
    </section>
  );
}
function HeroIllustration() {
  return (
    <>
      <div className="hero-art">
        <div className="art-orbit" />
        <div className="art-orbit small-orbit" />
        <span className="art-spark one">✳</span>
        <span className="art-spark two">✧</span>
        <div className="floating-chip top-chip">
          <span>
            <Check size={12} />
          </span>
          Every step, connected
        </div>
        <div className="illustration-pass">
          <div className="illustration-top">
            <GraduationCap size={17} />
            <span>CAMPUSFLOW</span>
            <ArrowUpRight size={14} />
          </div>
          <span className="illustration-label">YOUR NEXT JOURNEY</span>
          <div className="illustration-title">
            A clear
            <br />
            way forward.
          </div>
          <div className="illustration-seal">
            <ShieldCheck size={36} strokeWidth={1.4} />
          </div>
          <div className="illustration-bottom">
            <span>REQUEST → APPROVE → GO</span>
            <div className="barcode">|||| ||| | || ||| ||</div>
          </div>
        </div>
        <div className="floating-chip bottom-chip">
          <span>
            <Leaf size={13} />
          </span>
          Paperless feels good.
        </div>
        <span className="art-dashed-path" />
      </div>
    </>
  );
}
function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      from.current = value;
      return;
    }
    const start = performance.now();
    const origin = from.current;
    let frame = requestAnimationFrame(function step(now) {
      const k = Math.min(1, (now - start) / 1100);
      const eased = 1 - Math.pow(1 - k, 4);
      setShown(Math.round(origin + (value - origin) * eased));
      if (k < 1) frame = requestAnimationFrame(step);
      else from.current = value;
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{String(shown).padStart(2, '0')}</>;
}
function Metrics({ data, role }: { data: Workspace; role: Role }) {
  const m = data.metrics;
  const cards =
    role === 'STUDENT'
      ? [
          {
            label: 'Total applications',
            value: m.total,
            icon: Layers3,
            tone: 'lilac',
            note: 'Your campus journeys',
          },
          {
            label: 'Awaiting approval',
            value: m.pending,
            icon: Clock3,
            tone: 'peach',
            note: 'With your approvers',
          },
          {
            label: 'Approved requests',
            value: m.approved,
            icon: CheckCircle2,
            tone: 'mint',
            note: 'Permissions in place',
          },
          {
            label: 'Active gatepasses',
            value: m.active,
            icon: QrCode,
            tone: 'blue',
            note: 'Ready when you are',
          },
        ]
      : [
          {
            label: 'Pending approvals',
            value: role === 'ADMIN' ? m.pending : m.actionable,
            icon: Clock3,
            tone: 'peach',
            note: 'Ready for review',
          },
          {
            label: 'Approved requests',
            value: m.approved,
            icon: CheckCircle2,
            tone: 'mint',
            note: 'Across your scope',
          },
          {
            label: 'Students outside',
            value: m.outside,
            icon: DoorOpen,
            tone: 'lilac',
            note: 'Verified active exits',
          },
          {
            label: 'Overdue returns',
            value: m.overdue,
            icon: AlertTriangle,
            tone: 'blue',
            note: 'Awaiting verified return',
          },
        ];
  return (
    <div className="metrics-grid">
      {cards.map((c) => (
        <section className="metric-card" key={c.label}>
          <div>
            <span>{c.label}</span>
            <span className={`metric-icon ${c.tone}`}>
              <c.icon size={17} />
            </span>
          </div>
          <strong>{data.configured ? <CountUp value={c.value} /> : '—'}</strong>
          <small>{c.note}</small>
        </section>
      ))}
    </div>
  );
}
function ActionCard({
  icon: Icon,
  title,
  description,
  color,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  color: string;
  onClick: () => void;
}) {
  return (
    <button className="quick-action" onClick={onClick}>
      <span className={`type-icon ${color}`}>
        <Icon size={19} />
      </span>
      <div>
        <strong>{title}</strong>
        <small>{description}</small>
      </div>
      <ArrowUpRight size={16} />
    </button>
  );
}
function SetupModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Bring your campus online."
      description="CampusFlow uses a real Supabase backend. No simulated records are shown."
      wide
    >
      <div className="setup-steps">
        {[
          {
            title: 'Create a Supabase project',
            text: 'Copy the project URL and publishable key into .env.local using .env.example. Keep the service-role key server-side only.',
          },
          {
            title: 'Apply the SQL migrations',
            text: 'Run supabase db push after linking your project, or run all ordered SQL files in supabase/migrations through the Supabase SQL editor.',
          },
          {
            title: 'Provision your campus accounts',
            text: 'Follow README.md for the development-only seed. It creates Auth accounts, verified profiles, scoped roles, assignments and example institutional policies.',
          },
          {
            title: 'Restart and sign in',
            text: 'Run npm run dev. Use a provisioned campus account to complete the student → faculty → warden → gate journey.',
          },
        ].map((s, i) => (
          <div key={s.title}>
            <span>{i + 1}</span>
            <div>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="info-note">
        <ShieldCheck size={18} />
        <span>
          The full setup, security boundaries, deployment steps and verification results are
          documented in the repository.
        </span>
      </div>
      <div className="form-footer">
        <span>One campus. Every permission. Connected.</span>
        <a className="button button-primary" href="/login">
          Open sign in <ArrowRight size={16} />
        </a>
      </div>
    </Modal>
  );
}
function ProfilePanel({
  data,
  onUpdate,
  onSetup,
}: {
  data: Workspace;
  onUpdate: () => void;
  onSetup: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const p = data.profile;
  return (
    <div className="two-columns">
      <section className="panel padded">
        <div className="profile-header">
          <span className="avatar">{p ? initials(p.full_name) : <UserRound />}</span>
          <div>
            <h2>{p?.full_name ?? 'Your campus profile'}</h2>
            <p>{p?.email ?? 'Connect Supabase to load your verified identity.'}</p>
          </div>
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!data.configured) {
              onSetup();
              return;
            }
            setBusy(true);
            setError('');
            try {
              await api('profile', Object.fromEntries(new FormData(e.currentTarget)));
              setSuccess('Profile updated.');
              onUpdate();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Full name">
            <input
              name="full_name"
              defaultValue={p?.full_name ?? ''}
              required
              minLength={2}
              maxLength={100}
            />
          </Field>
          <Field label="Phone (optional)">
            <input name="phone" type="tel" maxLength={30} defaultValue={p?.phone ?? ''} />
          </Field>
          <ErrorMessage message={error} />
          {success && <div className="success-message">{success}</div>}
          <Button busy={busy}>Save profile</Button>
        </form>
      </section>
      <section className="panel padded">
        <span className="eyebrow">VERIFIED BY YOUR CAMPUS</span>
        <h2>Your institutional details</h2>
        <dl className="verify-facts">
          {[
            ['Roll number', p?.roll_number],
            ['Department', data.departments.find((d) => d.id === p?.department_id)?.name],
            ['Residency', p ? label(p.residency_type) : null],
            ['Hostel', data.hostels.find((h) => h.id === p?.hostel_id)?.name],
            ['Room', data.rooms.find((r) => r.id === p?.room_id)?.name],
            ['Year / section', p ? `${p.year ?? '—'} / ${p.section ?? '—'}` : null],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v ?? 'Not assigned'}</dd>
            </div>
          ))}
        </dl>
        <p className="muted">
          An administrator manages your verified academic and hostel information, role assignments
          and account status.
        </p>
        <a className="button button-secondary" href="/forgot-password">
          Reset your password <ArrowUpRight size={16} />
        </a>
      </section>
    </div>
  );
}
function HelpPanel({ onApply }: { onApply: () => void }) {
  return (
    <section className="panel help-panel">
      <span className="eyebrow">A LITTLE GUIDANCE GOES A LONG WAY</span>
      <h2>Campus permissions, made clear.</h2>
      <p>
        From a quick academic outpass to a trip home, every request follows your campus’s configured
        approval policy.
      </p>
      {[
        {
          q: 'How does my request reach the right approver?',
          a: 'The policy engine matches your request type, residency, duration and institutional rules. It resolves verified faculty and warden assignments, then creates the required approval stages.',
        },
        {
          q: 'When can I use my gatepass?',
          a: 'Your gatepass is issued after every mandatory approver agrees. Academic outpasses are single-use for that same day inside college hours (07:00–22:00 by default) and expire after return or when the window closes.',
        },
        {
          q: 'Does approval mean I am recorded outside?',
          a: 'Your movement changes only when an authenticated guard verifies your credential, checks your identity and confirms your exit. Your return requires a fresh credential and confirmation.',
        },
        {
          q: 'What if I am returning late?',
          a: 'You can still generate a fresh return credential while recorded outside. Security can record a late return even after the expected return time. Request an extension if you need more time.',
        },
        {
          q: 'What if the camera or internet is unavailable?',
          a: 'Security can enter the QR credential manually. Server verification and confirmation require a connection. An offline scan never authorizes an exit or claims to have recorded movement.',
        },
        {
          q: 'Who can see my reason?',
          a: 'Your request is available to you, authorized assigned approvers, scoped hostel wardens and institutional administrators. Security sees only the minimum identity and authorization information.',
        },
      ].map((item) => (
        <details key={item.q}>
          <summary>
            {item.q}
            <Plus size={17} />
          </summary>
          <p>{item.a}</p>
        </details>
      ))}
      <div className="help-footer">
        <HelpCircle size={24} />
        <div>
          <h3>Need help with a specific request?</h3>
          <p>
            Contact your assigned faculty, hostel office or campus administrator. Include your
            CampusFlow request ID.
          </p>
        </div>
      </div>
      <div className="button-row help-actions">
        <ReplayStoryButton />
        <Button onClick={onApply}>
          Start an academic outpass <ArrowUpRight size={16} />
        </Button>
      </div>
    </section>
  );
}
function MovementLedger({ data }: { data: Workspace }) {
  const [search, setSearch] = useState('');
  const [direction, setDirection] = useState('');
  const [late, setLate] = useState(false);
  const list = useList<GateEvent>(
    'events',
    { search, direction, late: late ? '1' : '' },
    data.metrics.revision
  );
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Verified gate events</h2>
          <p>{list.count} authorized events · authoritative database timestamps</p>
        </div>
        <DoorOpen size={21} />
      </div>
      <div className="table-toolbar">
        <div className="input-with-icon">
          <Search size={16} />
          <input
            aria-label="Search movements"
            placeholder="Student name, roll number or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter direction"
          value={direction}
          onChange={(e) => setDirection(e.target.value)}
        >
          <option value="">Exits and returns</option>
          <option value="EXIT">Exits</option>
          <option value="RETURN">Returns</option>
        </select>
        <label className="checkbox-row inline">
          <input type="checkbox" checked={late} onChange={(e) => setLate(e.target.checked)} />
          Late returns only
        </label>
      </div>
      <ListStatus loading={list.loading} error={list.error} />
      {list.rows.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>STUDENT</th>
                <th>MOVEMENT</th>
                <th>GATE</th>
                <th>RECORDED</th>
                <th>RETURN</th>
              </tr>
            </thead>
            <tbody>
              {list.rows.map((e) => (
                <tr key={e.id}>
                  <td>
                    <strong>{e.student?.full_name ?? 'Student'}</strong>
                    <small>{e.student?.roll_number}</small>
                  </td>
                  <td>
                    <Badge status={e.direction} />
                  </td>
                  <td>{e.gate?.name ?? 'Gate'}</td>
                  <td>{dateTime(e.recorded_at, data.settings.timezone)}</td>
                  <td>
                    {e.direction === 'RETURN' ? (
                      e.late ? (
                        <Badge status="OVERDUE" />
                      ) : (
                        'On time'
                      )
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        list.loaded && (
          <Empty
            icon={<DoorOpen size={26} />}
            title="Every exit. Every welcome back."
            description="Confirmed guard movements appear here. Approval alone never creates a movement event."
          />
        )
      )}
      <Pager {...list} onPage={list.setPage} noun="events" />
    </section>
  );
}
function OutsidePanel({
  data,
  overdue,
  onSelect,
}: {
  data: Workspace;
  overdue: boolean;
  onSelect: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const list = useList<Pass>(overdue ? 'overdue' : 'outside', { search }, data.metrics.revision);
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>{overdue ? 'Overdue returns' : 'Verified outside students'}</h2>
          <p>
            {list.count} {overdue ? 'overdue' : 'active'} exits in your scope. A return is recorded
            only by security.
          </p>
        </div>
        <DoorOpen size={22} />
      </div>
      <div className="table-toolbar">
        <div className="input-with-icon">
          <Search size={16} />
          <input
            aria-label="Search students outside"
            placeholder="Student name, roll number or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>
      <ListStatus loading={list.loading} error={list.error} />
      {list.rows.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>STUDENT</th>
                <th>EXPECTED RETURN</th>
                <th>MOVEMENT</th>
                <th>ATTENTION</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.rows.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.student?.full_name ?? 'Student'}</strong>
                    <small>
                      {p.student?.roll_number}
                      {p.request ? ` · ${requestId(p.request.reference)}` : ''}
                    </small>
                  </td>
                  <td>{dateTime(p.valid_until, data.settings.timezone)}</td>
                  <td>
                    <Badge status={p.movement} />
                  </td>
                  <td>
                    {Date.parse(p.valid_until) < Date.now() ? (
                      <Badge status="OVERDUE" />
                    ) : (
                      'Within permission window'
                    )}
                  </td>
                  <td>
                    <Button variant="ghost" onClick={() => onSelect(p.request_id)}>
                      View request <ArrowUpRight size={15} />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        list.loaded && (
          <Empty
            icon={<ShieldCheck size={27} />}
            title={overdue ? 'No overdue returns recorded.' : 'No students recorded outside.'}
            description="Counts and lists come from verified gate events. Scheduled leave dates do not imply physical movement."
          />
        )
      )}
      <Pager {...list} onPage={list.setPage} noun="students" />
    </section>
  );
}
function PassesView({
  data,
  onNavigate,
  onChange,
}: {
  data: Workspace;
  onNavigate: (view: string) => void;
  onChange: () => void;
}) {
  const list = useList<Pass>('passes', { size: 6 }, data.metrics.revision, data.configured);
  return (
    <>
      <div className="info-note">
        <ShieldCheck size={19} />
        <span>
          A pass appears only after all required approvals. Generate a fresh QR before exit and
          again before return.
        </span>
      </div>
      {data.configured && <ListStatus loading={list.loading} error={list.error} />}
      {list.rows.length > 0 && (
        <div className="passes-grid">
          {list.rows.map((p) => (
            <GatepassCard
              key={p.id}
              pass={p}
              timezone={data.settings.timezone}
              onChange={() => {
                void list.reload();
                onChange();
              }}
            />
          ))}
        </div>
      )}
      {!list.rows.length && (!data.configured || list.loaded) && (
        <section className="panel">
          <Empty
            icon={<QrCode size={28} />}
            title="Your pass is a few approvals away."
            description="Fully approved applications receive a digital gatepass automatically."
            action={
              <Button variant="secondary" onClick={() => onNavigate('applications')}>
                View applications <ArrowRight size={15} />
              </Button>
            }
          />
        </section>
      )}
      <Pager {...list} onPage={list.setPage} noun="passes" />
    </>
  );
}
function NotificationsView({
  data,
  onOpen,
  onChange,
}: {
  data: Workspace;
  onOpen: (id: string, target: string | null) => void;
  onChange: () => void;
}) {
  const [unread, setUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = useList<Notification>(
    'notifications',
    { unread: unread ? '1' : '' },
    `${data.metrics.unread}:${data.metrics.revision}`,
    data.configured
  );
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Your campus inbox</h2>
          <p>
            {data.metrics.unread} unread · {list.count} {unread ? 'unread' : 'total'}
          </p>
        </div>
        <div className="button-row">
          <label className="checkbox-row inline">
            <input type="checkbox" checked={unread} onChange={(e) => setUnread(e.target.checked)} />
            Unread only
          </label>
          {data.metrics.unread > 0 && (
            <Button
              variant="secondary"
              busy={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  await api('notifications/read-all', {});
                  onChange();
                  void list.reload();
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Mark all as read
            </Button>
          )}
        </div>
      </div>
      <ErrorMessage message={error} />
      {data.configured && <ListStatus loading={list.loading} error={list.error} />}
      {list.rows.length ? (
        <div className="notifications-list">
          {list.rows.map((n) => (
            <button
              className={cn('notification-row', !n.read_at && 'unread')}
              key={n.id}
              onClick={() => onOpen(n.id, n.related_entity_id)}
            >
              <span className="type-icon lilac">
                <Bell size={18} />
              </span>
              <div>
                <strong>{n.title}</strong>
                <p>{n.message}</p>
                <small>{dateTime(n.created_at, data.settings.timezone)}</small>
              </div>
              {!n.read_at && <i className="live-dot" />}
              <ArrowUpRight size={16} />
            </button>
          ))}
        </div>
      ) : (
        (!data.configured || list.loaded) && (
          <Empty
            icon={<Inbox size={27} />}
            title="A quiet moment in your inbox."
            description="Submission updates, approval decisions and campus movement confirmations will arrive here."
          />
        )
      )}
      <Pager {...list} onPage={list.setPage} noun="notifications" />
    </section>
  );
}
function ExtensionsView({
  data,
  role,
  onSelect,
}: {
  data: Workspace;
  role: Role;
  onSelect: (requestId: string) => void;
}) {
  const approver = role === 'FACULTY' || role === 'WARDEN';
  const [mine, setMine] = useState(approver);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const list = useList<Extension>(
    'extensions',
    { mine: mine ? '1' : '', status, search },
    data.metrics.revision,
    data.configured
  );
  const me = data.profile?.id;
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Extension requests</h2>
          <p>
            {list.count} {mine ? 'awaiting your review' : 'in your scope'}. A longer absence is
            re-routed through every approver its total duration requires.
          </p>
        </div>
        <CalendarClock size={21} />
      </div>
      <div className="table-toolbar">
        {role !== 'STUDENT' && (
          <div className="input-with-icon">
            <Search size={16} />
            <input
              aria-label="Search extensions"
              placeholder="Student name, roll number or request ID"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
        <select
          aria-label="Filter extension status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          {['PENDING', 'APPROVED', 'REJECTED'].map((s) => (
            <option key={s} value={s}>
              {label(s)}
            </option>
          ))}
        </select>
        {approver && (
          <label className="checkbox-row inline">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
            Awaiting my decision
          </label>
        )}
      </div>
      {data.configured && <ListStatus loading={list.loading} error={list.error} />}
      {list.rows.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>REQUEST</th>
                {role !== 'STUDENT' && <th>STUDENT</th>}
                <th>PROPOSED RETURN</th>
                <th>STATUS</th>
                <th>CURRENT STAGE</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.rows.map((e) => {
                const open = e.extension_steps.filter((s) => s.status === 'PENDING');
                const waitingOnMe = open.some((s) => s.assigned_approver_id === me);
                return (
                  <tr key={e.id}>
                    <td>
                      <strong>{e.request ? requestId(e.request.reference) : 'Request'}</strong>
                      <small>{e.request ? label(e.request.leave_type) : ''}</small>
                    </td>
                    {role !== 'STUDENT' && (
                      <td>
                        <strong>{e.request?.student?.full_name ?? 'Student'}</strong>
                        <small>{e.request?.student?.roll_number}</small>
                      </td>
                    )}
                    <td>{dateTime(e.requested_return_at, data.settings.timezone)}</td>
                    <td>
                      <Badge status={e.status} />
                    </td>
                    <td>
                      <small>
                        {e.status !== 'PENDING'
                          ? label(e.status)
                          : open.length
                            ? `${open.map((s) => label(s.approver_role)).join(' + ')} review${waitingOnMe ? ' · you' : ''}`
                            : 'Awaiting review'}
                      </small>
                    </td>
                    <td>
                      <Button variant="ghost" onClick={() => onSelect(e.request_id)}>
                        {waitingOnMe ? 'Review' : 'Open'} <ArrowUpRight size={15} />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        (!data.configured || list.loaded) && (
          <Empty
            icon={<CalendarClock />}
            title={mine ? 'No extensions are waiting for you.' : 'No extension requests yet.'}
            description="Students can request more time on an approved request. Each extension is routed through every approver its total duration requires."
          />
        )
      )}
      <Pager {...list} onPage={list.setPage} noun="extensions" />
    </section>
  );
}
