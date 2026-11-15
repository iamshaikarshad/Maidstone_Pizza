'use client';

import { Button } from '@mp/ui';
import type { ShopSettings } from '@mp/validation';
import { ActionStatus, useAction } from '@/components/form';
import { browserApi } from '@/lib/api-browser';

/** Pause or restart online ordering in one tap, from the dashboard. */
export function PauseSwitch({ settings }: { settings: ShopSettings }) {
  const api = browserApi();
  const action = useAction();
  const paused = settings.orderingPaused;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant={paused ? 'secondary' : 'outline'}
        disabled={action.busy}
        onClick={() =>
          action.run(
            () => api.admin.saveSettings({ ...settings, orderingPaused: !paused }),
            paused ? 'Online ordering is back on.' : 'Online ordering is paused.',
          )
        }
      >
        {paused ? 'Start taking orders' : 'Pause online ordering'}
      </Button>
      <ActionStatus error={action.error} message={action.message} />
    </div>
  );
}
