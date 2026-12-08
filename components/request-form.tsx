'use client';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRight, Info, ShieldCheck, UserRound, MapPin, CalendarClock } from 'lucide-react';
import type { Workspace } from '@/lib/types';
import { api } from '@/lib/client-api';
import {
  DEFAULT_OUTPASS_END,
  DEFAULT_OUTPASS_START,
  defaultOutpassWindow,
  normalizeClockTime,
  validateOutpassWindow,
  zonedParts,
  zonedToIso,
} from '@/lib/domain';
import { Button, ErrorMessage, Field } from './ui';
const baseFields = {
  category_id: z.string().min(1, 'Choose a leave category.'),
  reason: z.string().trim().min(10, 'Give at least 10 characters of context.').max(2000),
  destination: z.string().trim().min(2, 'Enter your destination.').max(300),
  emergency_contact: z.string().max(30),
  emergency: z.boolean(),
};
const leaveSchema = z
  .object({
    ...baseFields,
    starts_at: z.string().min(1, 'Choose a departure time.'),
    expected_return_at: z.string().min(1, 'Choose a return time.'),
  })
  .refine((v) => Date.parse(v.expected_return_at) > Date.parse(v.starts_at), {
    message: 'Return must be later than departure.',
    path: ['expected_return_at'],
  });
const outpassSchema = z
  .object({
    ...baseFields,
    outpass_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose an outpass date.'),
    outpass_start: z.string().regex(/^\d{2}:\d{2}$/, 'Choose a departure time.'),
    outpass_end: z.string().regex(/^\d{2}:\d{2}$/, 'Choose a return time.'),
  })
  .refine((v) => v.outpass_end > v.outpass_start, {
    message: 'Return time must be after departure time on the same day.',
    path: ['outpass_end'],
  });
type LeaveValues = z.infer<typeof leaveSchema>;
type OutpassValues = z.infer<typeof outpassSchema>;
type FormValues = LeaveValues & OutpassValues;
export function RequestForm({
  data,
  type,
  onDone,
}: {
  data: Workspace;
  type: 'HOSTEL_LEAVE' | 'ACADEMIC_OUTPASS';
  onDone: (id: string) => void;
}) {
  const key = useRef(crypto.randomUUID());
  const [error, setError] = useState('');
  const tz = data.settings.timezone;
  const minWindow = normalizeClockTime(data.settings.outpass_start_time, DEFAULT_OUTPASS_START);
  const maxWindow = normalizeClockTime(data.settings.outpass_end_time, DEFAULT_OUTPASS_END);
  const initialOutpass = defaultOutpassWindow(Date.now(), tz, minWindow, maxWindow);
  const todayDate = zonedParts(Date.now(), tz).date;
  const isOutpass = type === 'ACADEMIC_OUTPASS';
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(isOutpass ? outpassSchema : leaveSchema) as never,
    defaultValues: {
      category_id: '',
      reason: '',
      destination: '',
      starts_at: '',
      expected_return_at: '',
      outpass_date: initialOutpass.date,
      outpass_start: initialOutpass.startTime,
      outpass_end: initialOutpass.endTime,
      emergency_contact: '',
      emergency: false,
    },
  });
  const profile = data.profile;
  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        setError('');
        const startsAt = isOutpass
          ? zonedToIso(values.outpass_date, values.outpass_start, tz)
          : new Date(values.starts_at).toISOString();
        const expectedReturnAt = isOutpass
          ? zonedToIso(values.outpass_date, values.outpass_end, tz)
          : new Date(values.expected_return_at).toISOString();
        if (isOutpass) {
          const problem = validateOutpassWindow(startsAt, expectedReturnAt, tz, minWindow, maxWindow);
          if (problem) {
            setError(problem);
            return;
          }
        }
        try {
          const id = await api<string>('requests', {
            category_id: values.category_id,
            reason: values.reason,
            destination: values.destination,
            emergency_contact: values.emergency_contact,
            emergency: values.emergency,
            leave_type: type,
            starts_at: startsAt,
            expected_return_at: expectedReturnAt,
            idempotency_key: key.current,
          });
          onDone(id);
        } catch (e) {
          setError((e as Error).message);
        }
      })}
    >
      <div className="verified-profile">
        <span className="avatar">
          <UserRound size={22} />
        </span>
        <div>
          <strong>{profile?.full_name}</strong>
          <span>
            {profile?.roll_number ?? 'Roll number not assigned'} ·{' '}
            {data.departments.find((d) => d.id === profile?.department_id)?.name ??
              'Department not assigned'}
          </span>
        </div>
        <span className="verified-label">
          <ShieldCheck size={14} />
          Verified profile
        </span>
      </div>
      <div className="form-section-label">
        <MapPin size={15} /> REQUEST DETAILS
      </div>
      <div className="form-grid">
        <Field label="Leave category">
          <select {...register('category_id')}>
            <option value="">Select a category</option>
            {data.categories
              .filter((c) => c.active)
              .map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Destination">
          <input {...register('destination')} placeholder="Where are you headed?" />
        </Field>
        <Field label="Reason for your request">
          <textarea
            {...register('reason')}
            rows={3}
            placeholder="A little context helps your approver make a decision."
          />
        </Field>
      </div>
      <div className="form-section-label">
        <CalendarClock size={15} /> {isOutpass ? 'SAME-DAY OUTPASS WINDOW' : 'YOUR TIME AWAY'}
      </div>
      <div className="form-grid">
        {isOutpass ? (
          <>
            <Field label={`Outpass date (${tz})`} hint="Valid for this single calendar day only.">
              <input {...register('outpass_date')} type="date" min={todayDate} />
            </Field>
            <Field
              label={`Departure time (${minWindow}–${maxWindow})`}
              hint={`College window opens at ${minWindow}`}
            >
              <input {...register('outpass_start')} type="time" min={minWindow} max={maxWindow} />
            </Field>
            <Field
              label={`Expected return (${minWindow}–${maxWindow})`}
              hint={`Must return by ${maxWindow} on the same day`}
            >
              <input {...register('outpass_end')} type="time" min={minWindow} max={maxWindow} />
            </Field>
          </>
        ) : (
          <>
            <Field label="Departure · your device timezone">
              <input {...register('starts_at')} type="datetime-local" />
            </Field>
            <Field label="Expected return · your device timezone">
              <input {...register('expected_return_at')} type="datetime-local" />
            </Field>
          </>
        )}
        <Field
          label={`Emergency contact${data.settings.emergency_contact_required ? ' *' : ' (optional)'}`}
        >
          <input
            {...register('emergency_contact')}
            type="tel"
            required={data.settings.emergency_contact_required}
            placeholder="Phone number"
          />
        </Field>
      </div>
      <label className="checkbox-row">
        <input type="checkbox" {...register('emergency')} />
        <div>
          <strong>This is an emergency request</strong>
          <span>
            Prioritizes notifications to your assigned approver. All approvals are still required.
          </span>
        </div>
      </label>
      <div className="info-note">
        <Info size={17} />
        <span>
          {isOutpass ? (
            <>
              Academic outpass is single-use and valid only on the selected day between {minWindow}{' '}
              and {maxWindow} ({tz}). It expires after your confirmed return or once the window
              closes.{' '}
              {!data.settings.timetable_source
                ? 'Timetable integration has not been configured.'
                : ''}
            </>
          ) : (
            <>
              Your campus policy determines the approval route. Maximum duration:{' '}
              {data.settings.max_days} days.
            </>
          )}
        </span>
      </div>
      <ErrorMessage
        message={
          error ||
          Object.values(errors)
            .map((e) => e?.message)
            .filter(Boolean)
            .join(' ')
        }
      />
      <div className="form-footer">
        <span>
          <ShieldCheck size={15} /> Securely routed. Always trackable.
        </span>
        <Button type="submit" busy={isSubmitting}>
          Submit request
          <ArrowRight size={17} />
        </Button>
      </div>
    </form>
  );
}
