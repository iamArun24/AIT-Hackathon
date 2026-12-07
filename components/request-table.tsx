'use client';
import {
  ArrowDownUp,
  ArrowUpRight,
  CalendarDays,
  BookOpen,
  Search,
  SlidersHorizontal,
  FileText,
} from 'lucide-react';
import type { RequestRow, Workspace, Role } from '@/lib/types';
import { dateTime, shortDate, requestId, label } from '@/lib/utils';
import { Badge, Empty, Pager } from './ui';
export interface Filters {
  search: string;
  status: string;
  type: string;
  department: string;
  hostel: string;
  from: string;
  to: string;
  authority: string;
}
export const initialFilters: Filters = {
  search: '',
  status: '',
  type: '',
  department: '',
  hostel: '',
  from: '',
  to: '',
  authority: '',
};
export function RequestTable({
  data,
  role,
  onSelect,
  filters,
  onFilters,
  onPage,
  compact = false,
  view = 'applications',
  loading = false,
}: {
  data: Workspace;
  role: Role;
  onSelect: (r: RequestRow) => void;
  filters: Filters;
  onFilters: (filters: Filters) => void;
  onPage: (page: number) => void;
  compact?: boolean;
  view?: string;
  loading?: boolean;
}) {
  // The server filters by view (approvals, emergency, history); this page is already scoped.
  const rows = data.requests;
  return (
    <section className="panel requests-panel">
      <div className="panel-heading">
        <div>
          <h2>
            {compact
              ? 'Recent applications'
              : view === 'approvals'
                ? 'Your approval queue'
                : view === 'emergency'
                  ? 'Emergency requests'
                  : view === 'history'
                    ? 'Leave history'
                    : 'All applications'}
          </h2>
          <p>
            {compact
              ? 'Every request, one clear journey.'
              : `${data.requestCount} requests in your authorized scope`}
          </p>
        </div>
        {compact ? (
          <button className="text-button" onClick={() => onFilters(initialFilters)}>
            View all <ArrowUpRight size={15} />
          </button>
        ) : (
          <span className="table-count">{data.requestCount} total</span>
        )}
      </div>
      {!compact && (
        <div className="table-toolbar">
          <div className="input-with-icon">
            <Search size={16} />
            <input
              aria-label="Search applications"
              placeholder="Name, roll number, destination or request ID"
              value={filters.search}
              onChange={(e) => onFilters({ ...filters, search: e.target.value })}
            />
          </div>
          <select
            aria-label="Filter status"
            value={filters.status}
            onChange={(e) => onFilters({ ...filters, status: e.target.value })}
          >
            <option value="">All statuses</option>
            {['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'CANCELLED'].map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter permission type"
            value={filters.type}
            onChange={(e) => onFilters({ ...filters, type: e.target.value })}
          >
            <option value="">All types</option>
            <option value="HOSTEL_LEAVE">Hostel leave</option>
            <option value="ACADEMIC_OUTPASS">Academic outpass</option>
          </select>
          <SlidersHorizontal size={17} />
        </div>
      )}
      {loading && (
        <div className="table-loading" role="status">
          Refreshing campus records…
        </div>
      )}
      {rows.length ? (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>
                    REQUEST <ArrowDownUp size={12} />
                  </th>
                  {role !== 'STUDENT' && <th>STUDENT</th>}
                  <th>DEPARTURE</th>
                  <th>STATUS</th>
                  <th>APPROVAL STAGE</th>
                  <th aria-label="Open request" />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, compact ? 5 : 10).map((r) => {
                  const pending = r.approval_steps.filter((s) => s.status === 'PENDING');
                  return (
                    <tr key={r.id} onClick={() => onSelect(r)}>
                      <td>
                        <div className="request-cell">
                          <span
                            className={`type-icon ${r.leave_type === 'ACADEMIC_OUTPASS' ? 'lilac' : 'peach'}`}
                          >
                            {r.leave_type === 'ACADEMIC_OUTPASS' ? (
                              <BookOpen size={18} />
                            ) : (
                              <CalendarDays size={18} />
                            )}
                          </span>
                          <div>
                            <button
                              className="table-link"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelect(r);
                              }}
                            >
                              {label(r.leave_type)}
                            </button>
                            <small>
                              {requestId(r.reference)} · {r.leave_categories?.name}
                            </small>
                          </div>
                          {r.priority === 'EMERGENCY' && (
                            <span className="emergency-dot" title="Emergency priority" />
                          )}
                        </div>
                      </td>
                      {role !== 'STUDENT' && (
                        <td>
                          <strong>{r.profiles?.full_name}</strong>
                          <small>{r.profiles?.roll_number}</small>
                        </td>
                      )}
                      <td>
                        <strong>{shortDate(r.starts_at, data.settings.timezone)}</strong>
                        <small>
                          {dateTime(r.starts_at, data.settings.timezone)
                            .split(',')
                            .slice(1)
                            .join(',')
                            .trim()}
                        </small>
                      </td>
                      <td>
                        <Badge status={r.status} />
                      </td>
                      <td>
                        <div className="mini-progress">
                          {[...new Set(r.approval_steps.map((s) => s.stage_number))]
                            .sort((a, b) => a - b)
                            .map((n) => (
                              <span
                                key={n}
                                className={
                                  r.approval_steps
                                    .filter((s) => s.stage_number === n)
                                    .every((s) => s.status === 'APPROVED')
                                    ? 'complete'
                                    : pending.some((s) => s.stage_number === n)
                                      ? 'in-progress'
                                      : ''
                                }
                              />
                            ))}
                        </div>
                        <small>
                          {pending.length
                            ? pending.map((s) => label(s.approver_role)).join(' + ') + ' review'
                            : r.status === 'APPROVED'
                              ? 'All stages complete'
                              : label(r.status)}
                        </small>
                      </td>
                      <td>
                        <ArrowUpRight size={17} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!compact && (
            <Pager
              page={data.page}
              size={10}
              count={data.requestCount}
              loading={loading}
              onPage={onPage}
              noun="matching requests"
            />
          )}
        </>
      ) : (
        <Empty
          icon={<FileText size={25} />}
          title={
            data.configured
              ? 'A clean slate. Your next journey starts here.'
              : 'Your campus story starts here.'
          }
          description={
            data.configured
              ? 'Requests in this view will appear here with their live approval progress.'
              : 'Connect your Supabase project to start submitting and tracking real applications.'
          }
        />
      )}
    </section>
  );
}
