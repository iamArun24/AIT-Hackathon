'use client';
import { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
} from 'recharts';
import { Download, ChartNoAxesCombined, Clock3 } from 'lucide-react';
import type { DirectoryPerson, Workspace } from '@/lib/types';
import { api } from '@/lib/client-api';
import { Empty, ErrorMessage, Field, PersonSearch } from './ui';
interface Analytics {
  total: number;
  average_hours: number;
  volume: { day: string; count: number }[];
  categories: { name: string; count: number }[];
  departments: { name: string; approved: number; rejected: number }[];
  workload: { name: string; role: string; pending: number; approved: number }[];
}
export function Reports({ data }: { data: Workspace }) {
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [error, setError] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [department, setDepartment] = useState('');
  const [hostel, setHostel] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [authority, setAuthority] = useState<DirectoryPerson | null>(null);
  const params = new URLSearchParams();
  if (from) params.set('from', new Date(`${from}T00:00:00`).toISOString());
  if (to) {
    const end = new Date(`${to}T00:00:00`);
    end.setDate(end.getDate() + 1);
    params.set('to', end.toISOString());
  }
  if (department) params.set('department', department);
  if (hostel) params.set('hostel', hostel);
  if (type) params.set('type', type);
  if (status) params.set('status', status);
  if (authority) params.set('authority', authority.id);
  const query = params.toString();
  useEffect(() => {
    let canceled = false;
    if (!data.configured) return;
    api<Analytics>(`admin/analytics?${query}`)
      .then((a) => {
        if (!canceled) {
          setAnalytics(a);
          setError('');
        }
      })
      .catch((e) => !canceled && setError(e.message));
    return () => {
      canceled = true;
    };
  }, [query, data.configured, data.metrics.revision]);
  return (
    <div className="reports">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Campus insights</h2>
            <p>Live aggregates from your institutional records.</p>
          </div>
          <a className="button button-secondary" href={`/api/admin/export?${query}`}>
            <Download size={16} />
            Export CSV
          </a>
        </div>
        <div className="report-filters">
          <Field label="From">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="Through">
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label="Department">
            <select value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="">All departments</option>
              {data.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Hostel">
            <select value={hostel} onChange={(e) => setHostel(e.target.value)}>
              <option value="">All hostels</option>
              {data.hostels.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Type">
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              <option value="HOSTEL_LEAVE">Hostel leave</option>
              <option value="ACADEMIC_OUTPASS">Academic outpass</option>
            </select>
          </Field>
          <Field label="Status">
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {['PENDING', 'APPROVED', 'REJECTED'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <PersonSearch
            label="Assigned authority"
            roles="FACULTY,WARDEN"
            value={authority}
            onChange={setAuthority}
          />
        </div>
        <ErrorMessage message={error} />
        <div className="report-totals">
          <span>
            <ChartNoAxesCombined /> <strong>{analytics?.total ?? '—'}</strong> matching requests
          </span>
          <span>
            <Clock3 />
            <strong>{analytics?.average_hours ?? '—'}h</strong> average decision time
          </span>
        </div>
      </section>
      {analytics?.total ? (
        <>
          <div className="two-columns">
            <section className="panel chart-panel">
              <h2>Request volume</h2>
              <p className="muted">Most recent 60 active dates · {data.settings.timezone}</p>
              <ResponsiveContainer width="100%" height={250}>
                <AreaChart data={analytics.volume}>
                  <defs>
                    <linearGradient id="volume-fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#8064ce" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="#8064ce" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#efedf4" />
                  <XAxis
                    dataKey="day"
                    tick={{ fontSize: 10 }}
                    tickFormatter={(v) => String(v).slice(5)}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="count"
                    stroke="#8064ce"
                    fill="url(#volume-fill)"
                    strokeWidth={3}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </section>
            <section className="panel chart-panel">
              <h2>Requests by category</h2>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={analytics.categories}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#a99adc" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </section>
          </div>
          <section className="panel">
            <div className="panel-heading">
              <h2>Approver workload</h2>
              <span className="muted">Filtered request scope</span>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>AUTHORITY</th>
                    <th>ROLE</th>
                    <th>PENDING</th>
                    <th>APPROVED</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.workload.map((w) => (
                    <tr key={w.name + w.role}>
                      <td>{w.name}</td>
                      <td>{w.role}</td>
                      <td>{w.pending}</td>
                      <td>{w.approved}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="panel">
            <div className="panel-heading">
              <h2>Department outcomes</h2>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>DEPARTMENT</th>
                    <th>APPROVED</th>
                    <th>REJECTED</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.departments.map((d) => (
                    <tr key={d.name}>
                      <td>{d.name}</td>
                      <td>{d.approved}</td>
                      <td>{d.rejected}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <section className="panel">
          <Empty
            icon={<ChartNoAxesCombined />}
            title="Your insights will grow with your campus."
            description="Charts appear once applications match your filters. No sample values are included."
          />
        </section>
      )}
      <p className="muted">
        CSV exports contain up to 1,000 records. Dates in exports are UTC; date filters use your
        device timezone.
      </p>
    </div>
  );
}
