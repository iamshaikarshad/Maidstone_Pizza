'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@mp/ui';
import { STAFF_ROLES, type StaffMember } from '@mp/validation';
import { ActionStatus, Field, inputClass, smallButton, useAction } from '@/components/form';
import { browserApi } from '@/lib/api-browser';
import { formatDateTime } from '@/lib/format';

type StaffRole = StaffMember['role'];

export const ROLE_LABELS: Record<StaffRole, string> = {
  kitchen: 'Kitchen: the kitchen screen only',
  manager: 'Manager: kitchen, orders, refunds, menu, offers, settings, reports',
  admin: 'Admin: everything, including staff access',
};

function StaffRow({ member, isMe }: { member: StaffMember; isMe: boolean }) {
  const api = browserApi();
  const action = useAction();
  const [role, setRole] = useState<StaffRole>(member.role);
  const [confirming, setConfirming] = useState(false);

  return (
    <li className="rounded-xl border border-ink-900/10 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="break-all font-semibold">
            {member.email}
            {isMe && <span className="font-normal text-ink-500"> (you)</span>}
          </p>
          <p className="text-xs text-ink-500">
            {member.lastSignInAt
              ? `Last signed in ${formatDateTime(member.lastSignInAt)}`
              : 'Has not signed in yet'}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor={`role-${member.userId}`} className="sr-only">
              Access for {member.email}
            </label>
            <select
              id={`role-${member.userId}`}
              className={inputClass + ' w-auto'}
              value={role}
              onChange={(e) => setRole(e.target.value as StaffRole)}
            >
              {STAFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r[0]!.toUpperCase() + r.slice(1)}
                </option>
              ))}
            </select>
          </div>
          {role !== member.role && (
            <button
              type="button"
              className={smallButton}
              disabled={action.busy}
              onClick={() =>
                action.run(
                  () => api.admin.setStaffRole({ email: member.email, role }),
                  'Saved. It takes effect the next time they sign in, or within an hour.',
                )
              }
            >
              Save
            </button>
          )}
          {confirming ? (
            <>
              <button
                type="button"
                className={smallButton + ' bg-red-50 text-red-700'}
                disabled={action.busy}
                onClick={() =>
                  action.run(
                    () => api.admin.setStaffRole({ email: member.email, role: null }),
                    'Access removed. It ends within an hour, when their sign-in next refreshes.',
                  )
                }
              >
                Yes, remove access
              </button>
              <button type="button" className={smallButton} onClick={() => setConfirming(false)}>
                Keep
              </button>
            </>
          ) : (
            <button type="button" className={smallButton} onClick={() => setConfirming(true)}>
              Remove access<span className="sr-only"> for {member.email}</span>
            </button>
          )}
        </div>
      </div>
      <div className="mt-2">
        <ActionStatus error={action.error} message={action.message} />
      </div>
    </li>
  );
}

export function StaffManager({ staff, myId }: { staff: StaffMember[]; myId: string }) {
  const api = browserApi();
  const action = useAction();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('kitchen');

  async function add(event: FormEvent) {
    event.preventDefault();
    if (
      await action.run(
        () => api.admin.setStaffRole({ email, role }),
        `${email} now has ${role} access. It takes effect the next time they sign in.`,
      )
    ) {
      setEmail('');
    }
  }

  return (
    <div className="mt-6 max-w-3xl">
      <ul className="space-y-3">
        {staff.map((member) => (
          <StaffRow key={member.userId} member={member} isMe={member.userId === myId} />
        ))}
      </ul>

      <form
        onSubmit={add}
        className="mt-8 space-y-3 rounded-xl border border-dashed border-ink-900/20 p-4"
      >
        <h2 className="text-lg">Give someone access</h2>
        <p className="text-sm text-ink-500">
          They need an account first: ask them to create one on the website with this email, then
          add them here.
        </p>
        <Field id="staff-email" title="Their email">
          <input
            id="staff-email"
            type="email"
            required
            autoComplete="off"
            className={inputClass}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <fieldset>
          <legend className="text-sm font-semibold">Access</legend>
          {STAFF_ROLES.map((r) => (
            <label key={r} className="flex min-h-11 items-center gap-3">
              <input
                type="radio"
                name="new-role"
                className="size-5 accent-red-500"
                checked={role === r}
                onChange={() => setRole(r)}
              />
              {ROLE_LABELS[r]}
            </label>
          ))}
        </fieldset>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={action.busy}>
            Give access
          </Button>
          <ActionStatus error={action.error} message={action.message} />
        </div>
      </form>
    </div>
  );
}
