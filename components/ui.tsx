'use client';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useState } from 'react';
import { X, LoaderCircle, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useList } from '@/lib/client-api';
import type { DirectoryPerson } from '@/lib/types';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
export function Button({
  className,
  variant = 'primary',
  busy,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  busy?: boolean;
}) {
  return (
    <button
      {...props}
      disabled={props.disabled || busy}
      className={cn('button', `button-${variant}`, className)}
    >
      {busy && <LoaderCircle size={16} className="spin" />}
      {children}
    </button>
  );
}
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="modal-overlay" />
        <DialogPrimitive.Content className={cn('modal', wide && 'modal-wide')}>
          <div className="modal-heading">
            <div>
              <DialogPrimitive.Title>{title}</DialogPrimitive.Title>
              <DialogPrimitive.Description>
                {description ?? 'CampusFlow · Secure campus permissions'}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="icon-button" aria-label="Close dialog">
              <X size={20} />
            </DialogPrimitive.Close>
          </div>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
export function Badge({ status }: { status: string }) {
  const tone = ['APPROVED', 'RETURNED', 'COMPLETED', 'ACTIVE'].includes(status)
    ? 'green'
    : ['REJECTED', 'REVOKED', 'OVERDUE', 'EMERGENCY'].includes(status)
      ? 'red'
      : ['PENDING', 'OUTSIDE', 'ISSUED'].includes(status)
        ? 'amber'
        : 'gray';
  return (
    <span className={`badge badge-${tone}`}>
      <i />
      {status.replaceAll('_', ' ').toLowerCase()}
    </span>
  );
}
export function Empty({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">{icon}</span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function ErrorMessage({ message }: { message: string }) {
  return message ? (
    <div role="alert" className="error-message">
      {message}
    </div>
  ) : null;
}
export function Pager({
  page,
  size,
  count,
  loading,
  onPage,
  noun = 'records',
}: {
  page: number;
  size: number;
  count: number;
  loading?: boolean;
  onPage: (page: number) => void;
  noun?: string;
}) {
  const pages = Math.max(1, Math.ceil(count / size));
  if (count <= size && page === 1) return null;
  return (
    <div className="table-pagination">
      <span>
        Page {page} of {pages} · {count} {noun}
      </span>
      <div>
        <Button
          variant="ghost"
          aria-label="Previous page"
          disabled={page <= 1 || loading}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft size={16} />
        </Button>
        <Button
          variant="ghost"
          aria-label="Next page"
          disabled={page >= pages || loading}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight size={16} />
        </Button>
      </div>
    </div>
  );
}
export function ListStatus({ loading, error }: { loading: boolean; error: string }) {
  return (
    <>
      {loading && (
        <div className="table-loading" role="status">
          Refreshing campus records…
        </div>
      )}
      <ErrorMessage message={error} />
    </>
  );
}
/**
 * Server-side person search. Works for any directory size: nothing is preloaded, and only the
 * people the caller may see under RLS are returned.
 */
export function PersonSearch({
  label: text,
  roles,
  value,
  onChange,
  required,
  name,
}: {
  label: string;
  /** Comma-separated active roles to match, e.g. "FACULTY,WARDEN". */
  roles?: string;
  value: DirectoryPerson | null;
  onChange: (person: DirectoryPerson | null) => void;
  required?: boolean;
  /** Submits the chosen id with a surrounding form. */
  name?: string;
}) {
  const [search, setSearch] = useState('');
  const active = !value && search.trim().length >= 2;
  const list = useList<DirectoryPerson>(
    'directory',
    { search: search.trim(), role: roles, size: 8, status: 'ACTIVE' },
    undefined,
    active
  );
  return (
    <div className="field person-search">
      <span>{text}</span>
      {name && <input type="hidden" name={name} value={value?.id ?? ''} />}
      {value ? (
        <div className="person-chosen">
          <span>
            <strong>{value.full_name}</strong>
            <small>{value.roll_number ?? value.email}</small>
          </span>
          <button type="button" className="text-button" onClick={() => onChange(null)}>
            Change
          </button>
        </div>
      ) : (
        <>
          <div className="input-with-icon">
            <Search size={16} />
            <input
              aria-label={text}
              placeholder="Type at least 2 letters of a name, email or roll number"
              value={search}
              required={required}
              onChange={(e) => setSearch(e.target.value)}
              // Enter picks nothing here; it must not submit the surrounding form.
              onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            />
          </div>
          {active && (
            <div className="person-results" role="listbox" aria-label={`${text} results`}>
              {list.loading && !list.rows.length ? (
                <small>Searching…</small>
              ) : list.rows.length ? (
                list.rows.map((p) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    key={p.id}
                    onClick={() => {
                      onChange(p);
                      setSearch('');
                    }}
                  >
                    <strong>{p.full_name}</strong>
                    <small>{p.roll_number ?? p.email}</small>
                  </button>
                ))
              ) : (
                <small>{list.error || 'No matching people.'}</small>
              )}
              {list.count > list.rows.length && (
                <small>
                  Showing {list.rows.length} of {list.count}. Keep typing to narrow the search.
                </small>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
