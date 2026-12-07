'use client';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRight, Info, ShieldCheck, UserRound, MapPin, CalendarClock } from 'lucide-react';
import type { Workspace } from '@/lib/types';
import { api } from '@/lib/client-api';
import { Button, ErrorMessage, Field } from './ui';
const formSchema = z
  .object({
    category_id: z.string().min(1, 'Choose a leave category.'),
    reason: z.string().trim().min(10, 'Give at least 10 characters of context.').max(2000),
    destination: z.string().trim().min(2, 'Enter your destination.').max(300),
    starts_at: z.string().min(1, 'Choose a departure time.'),
    expected_return_at: z.string().min(1, 'Choose a return time.'),
    emergency_contact: z.string().max(30),
    emergency: z.boolean(),
  })
  .refine((v) => Date.parse(v.expected_return_at) > Date.parse(v.starts_at), {
    message: 'Return must be later than departure.',
    path: ['expected_return_at'],
  });
type Values = z.infer<typeof formSchema>;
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
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      category_id: '',
      reason: '',
      destination: '',
      starts_at: '',
      expected_return_at: '',
      emergency_contact: '',
      emergency: false,
    },
  });
  const profile = data.profile;
  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        setError('');
        try {
          const id = await api<string>('requests', {
            ...values,
            leave_type: type,
            starts_at: new Date(values.starts_at).toISOString(),
            expected_return_at: new Date(values.expected_return_at).toISOString(),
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
        <CalendarClock size={15} /> YOUR TIME AWAY
      </div>
      <div className="form-grid">
        <Field label="Departure · your device timezone">
          <input {...register('starts_at')} type="datetime-local" />
        </Field>
        <Field label="Expected return · your device timezone">
          <input {...register('expected_return_at')} type="datetime-local" />
        </Field>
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
          Your campus policy determines the approval route. Maximum duration:{' '}
          {data.settings.max_days} days.{' '}
          {type === 'ACADEMIC_OUTPASS' && !data.settings.timetable_source
            ? 'Timetable integration has not been configured.'
            : ''}
        </span>
      </div>
      <ErrorMessage
        message={
          error ||
          Object.values(errors)
            .map((e) => e.message)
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
