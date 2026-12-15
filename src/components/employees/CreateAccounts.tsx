'use client';

import { useState } from 'react';
import Modal from '@/components/ui/Modal';
import { buttonClasses } from '@/components/ui/Button';
import { icons } from '@/components/dashboard/nav';
import { SKIP_LABELS, type AccountPlanResponse, type AccountSkipReason } from '@/lib/employee-account-types';

/**
 * Super Admin action: create a Sales login for every employee in the current Employee Master.
 * Opens with a preview (nothing written), creates only after confirming.
 */
export default function CreateAccounts() {
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<AccountPlanResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showSkipped, setShowSkipped] = useState(false);

  async function call(method: 'GET' | 'POST') {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/employees/accounts', { method, cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Request failed.');
      setPlan(body as AccountPlanResponse);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const start = () => {
    setPlan(null);
    setShowSkipped(false);
    setOpen(true);
    call('GET');
  };

  const done = plan?.created !== undefined;
  const skippedReasons = plan ? (Object.entries(plan.skipped) as [AccountSkipReason, number][]).filter(([, n]) => n > 0) : [];
  const skippedRows = plan?.rows.filter((r) => r.reason) ?? [];

  return (
    <>
      <button type="button" onClick={start} className={buttonClasses({ className: 'bg-orange-600! text-white! hover:bg-orange-700!' })}>
        {icons.userPlus}
        Create Sales logins
      </button>
      <Modal
        open={open}
        onClose={() => !busy && setOpen(false)}
        size="lg"
        icon={icons.userPlus}
        title={done ? 'Sales logins created' : 'Create Sales logins for employees'}
        description={
          done
            ? undefined
            : 'Every employee in the current Employee Master gets an account with the Sales role. They log in with their email; the password is their 10-digit mobile number followed by @123 (for example 9876543210@123).'
        }
        footer={
          done ? (
            <button type="button" onClick={() => setOpen(false)} className={buttonClasses({ variant: 'secondary' })}>
              Close
            </button>
          ) : (
            <>
              <button type="button" onClick={() => setOpen(false)} disabled={busy} className={buttonClasses({ variant: 'secondary' })}>
                Cancel
              </button>
              <button
                type="button"
                onClick={() => call('POST')}
                disabled={busy || !plan || plan.toCreate === 0}
                className={buttonClasses({ className: 'bg-orange-600! text-white! hover:bg-orange-700!' })}
              >
                {busy && plan ? 'Creating…' : `Create ${plan ? plan.toCreate.toLocaleString('en-IN') : ''} account${plan?.toCreate === 1 ? '' : 's'}`}
              </button>
            </>
          )
        }
      >
        {error && <p className="m-0 mb-3 text-sm text-danger">{error}</p>}
        {!plan ? (
          !error && <p className="m-0 text-sm text-gray-500">Checking the Employee Master…</p>
        ) : !plan.source ? (
          <p className="m-0 text-sm text-gray-600">No Employee Master is in use yet. Upload one on the Uploads page first.</p>
        ) : (
          <div className="flex flex-col gap-3 text-sm">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-orange-200 bg-orange-50 px-3.5 py-3">
                <p className="m-0 text-[13px] text-gray-600">{done ? 'Accounts created' : 'Will be created'}</p>
                <p className="m-0 mt-1 text-xl font-semibold text-gray-900 tabular-nums">{(done ? plan.created! : plan.toCreate).toLocaleString('en-IN')}</p>
              </div>
              <div className="rounded-xl border border-gray-200 px-3.5 py-3">
                <p className="m-0 text-[13px] text-gray-600">Skipped</p>
                <p className="m-0 mt-1 text-xl font-semibold text-gray-900 tabular-nums">{skippedRows.length.toLocaleString('en-IN')}</p>
              </div>
            </div>
            {skippedReasons.length > 0 && (
              <ul className="m-0 p-0 list-none rounded-xl border border-gray-200 divide-y divide-gray-100">
                {skippedReasons.map(([reason, n]) => (
                  <li key={reason} className="flex justify-between gap-3 px-3 py-2">
                    <span className="text-gray-700">{SKIP_LABELS[reason]}</span>
                    <span className="tabular-nums font-medium text-gray-900">{n.toLocaleString('en-IN')}</span>
                  </li>
                ))}
              </ul>
            )}
            {skippedRows.length > 0 && (
              <div>
                <button type="button" onClick={() => setShowSkipped((s) => !s)} className="bg-transparent border-0 p-0 text-[13px] text-orange-600 cursor-pointer hover:underline">
                  {showSkipped ? 'Hide' : 'Show'} skipped employees
                </button>
                {showSkipped && (
                  <ul className="m-0 mt-2 p-0 list-none rounded-xl border border-gray-200 divide-y divide-gray-100 max-h-60 overflow-y-auto text-[13px]">
                    {skippedRows.map((r) => (
                      <li key={`${r.code}-${r.email}`} className="flex justify-between gap-3 px-3 py-1.5">
                        <span className="truncate text-gray-800">
                          {r.code} · {r.name}
                          {r.email && <span className="text-gray-400"> · {r.email}</span>}
                        </span>
                        <span className="shrink-0 text-gray-500">{SKIP_LABELS[r.reason!]}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {!done && (
              <p className="m-0 text-[13px] text-gray-500">
                Existing accounts are left exactly as they are. No emails are sent — share the login details with the employees yourself. Running this again later only adds employees who don’t have an account yet.
              </p>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
