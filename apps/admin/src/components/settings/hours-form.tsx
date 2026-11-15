'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@mp/ui';
import { closureSchema, openingHoursSchema, type Closure, type OpeningHours } from '@mp/validation';
import { ActionStatus, inputClass, smallButton, useAction } from '@/components/form';
import { browserApi } from '@/lib/api-browser';
import { formatDay } from '@/lib/format';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Monday first, as people in the UK read a week. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const time = inputClass + ' max-w-36';

export function HoursForm({ initial }: { initial: OpeningHours }) {
  const api = browserApi();
  const action = useAction();
  const [hours, setHours] = useState(initial);
  const update = (weekday: number, patch: Partial<OpeningHours[number]>) =>
    setHours((all) => all.map((h) => (h.weekday === weekday ? { ...h, ...patch } : h)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = openingHoursSchema.safeParse(hours);
    if (!parsed.success) {
      action.setError(parsed.error.issues[0]?.message ?? 'Check the times.');
      return;
    }
    await action.run(() => api.admin.saveHours(parsed.data), 'Opening hours saved.');
  }

  return (
    <form onSubmit={submit} className="mt-6 max-w-2xl">
      <h2 className="text-lg">Weekly hours</h2>
      <p className="mt-1 text-sm text-ink-500">
        A closing time at or before the opening time means the shop closes after midnight (for
        example 17:00 to 01:00).
      </p>
      <table className="mt-3 w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-ink-500">
          <tr>
            <th scope="col" className="py-2 pr-3 font-semibold">
              Day
            </th>
            <th scope="col" className="py-2 pr-3 font-semibold">
              Open
            </th>
            <th scope="col" className="py-2 pr-3 font-semibold">
              Opens
            </th>
            <th scope="col" className="py-2 font-semibold">
              Closes
            </th>
          </tr>
        </thead>
        <tbody>
          {WEEK_ORDER.map((weekday) => {
            const day = hours.find((h) => h.weekday === weekday)!;
            const name = DAYS[weekday]!;
            return (
              <tr key={weekday} className="border-t border-ink-900/10">
                <th scope="row" className="py-2 pr-3 font-semibold">
                  {name}
                </th>
                <td className="py-2 pr-3">
                  <label className="flex min-h-11 items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-5 accent-red-500"
                      checked={!day.isClosed}
                      onChange={(e) => update(weekday, { isClosed: !e.target.checked })}
                    />
                    <span className="sr-only">Open on {name}</span>
                    <span aria-hidden="true">{day.isClosed ? 'Closed' : 'Open'}</span>
                  </label>
                </td>
                <td className="py-2 pr-3">
                  <input
                    type="time"
                    aria-label={`${name} opens`}
                    className={time}
                    disabled={day.isClosed}
                    value={day.opens}
                    onChange={(e) => update(weekday, { opens: e.target.value })}
                  />
                </td>
                <td className="py-2">
                  <input
                    type="time"
                    aria-label={`${name} closes`}
                    className={time}
                    disabled={day.isClosed}
                    value={day.closes}
                    onChange={(e) => update(weekday, { closes: e.target.value })}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={action.busy}>
          {action.busy ? 'Saving…' : 'Save opening hours'}
        </Button>
        <ActionStatus error={action.error} message={action.message} />
      </div>
    </form>
  );
}

export function ClosuresEditor({ closures, today }: { closures: Closure[]; today: string }) {
  const api = browserApi();
  const action = useAction();
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const upcoming = closures.filter((c) => c.date >= today);

  async function add(event: FormEvent) {
    event.preventDefault();
    const parsed = closureSchema.safeParse({ date, reason });
    if (!parsed.success) {
      action.setError('Choose a date.');
      return;
    }
    if (await action.run(() => api.admin.addClosure(parsed.data), 'Closed day added.')) {
      setDate('');
      setReason('');
    }
  }

  return (
    <section aria-labelledby="closures-heading" className="mt-10 max-w-2xl">
      <h2 id="closures-heading" className="text-lg">
        Closed days
      </h2>
      <p className="mt-1 text-sm text-ink-500">
        Bank holidays, holidays and other days the shop is shut. Customers cannot book for these
        days.
      </p>
      {upcoming.length === 0 ? (
        <p className="mt-3 text-sm text-ink-500">No closed days coming up.</p>
      ) : (
        <ul className="mt-3 divide-y divide-ink-900/10 rounded-xl border border-ink-900/10">
          {upcoming.map((c) => (
            <li key={c.date} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span>
                <span className="font-semibold">{formatDay(c.date)}</span>
                {c.reason && <span className="text-ink-500"> · {c.reason}</span>}
              </span>
              <button
                type="button"
                className={smallButton}
                disabled={action.busy}
                onClick={() =>
                  action.run(() => api.admin.removeClosure(c.date), 'Closed day removed.')
                }
              >
                Remove<span className="sr-only"> {formatDay(c.date)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="closure-date" className="block text-sm font-semibold">
            Date
          </label>
          <input
            id="closure-date"
            type="date"
            min={today}
            required
            className={inputClass + ' max-w-48'}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="grow">
          <label htmlFor="closure-reason" className="block text-sm font-semibold">
            Reason (optional)
          </label>
          <input
            id="closure-reason"
            maxLength={120}
            className={inputClass}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Christmas Day"
          />
        </div>
        <button type="submit" className={smallButton} disabled={action.busy}>
          Add closed day
        </button>
      </form>
      <div className="mt-2">
        <ActionStatus error={action.error} message={action.message} />
      </div>
    </section>
  );
}
