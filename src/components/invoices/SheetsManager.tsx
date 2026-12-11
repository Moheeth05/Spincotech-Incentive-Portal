'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PageHeader, { PageContainer } from '@/components/dashboard/PageHeader';
import { Icon, icons } from '@/components/dashboard/nav';
import Modal from '@/components/ui/Modal';
import Badge from '@/components/ui/Badge';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonBlock } from '@/components/ui/Skeleton';
import { buttonClasses } from '@/components/ui/Button';
import { formatBytes, formatDate, timeAgo } from '@/lib/format';
import type { SheetUpload } from '@/lib/invoice-types';

const ic = {
  download: <Icon size={16}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /></Icon>,
  trash: <Icon size={16}><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></Icon>,
  trashLg: <Icon size={22}><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></Icon>,
  mail: <Icon size={22}><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></Icon>,
  check: <Icon size={18}><path d="M20 6 9 17l-5-5" /></Icon>,
};

const fieldCls =
  'h-9 rounded-lg border border-gray-200 bg-white text-sm text-gray-900 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-colors';

const RESEND_SECONDS = 30;

type DeleteState = {
  sheet: SheetUpload;
  step: 'confirm' | 'otp';
  email: string;
  code: string;
  busy: boolean;
  error: string;
};

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (HTTP ${res.status}).`);
  return data;
}

export default function SheetsManager() {
  const [sheets, setSheets] = useState<SheetUpload[] | null>(null);
  const [error, setError] = useState('');
  const [month, setMonth] = useState('');
  const [query, setQuery] = useState('');
  const [del, setDel] = useState<DeleteState | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [notice, setNotice] = useState('');
  const codeRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/invoices/sheets', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Could not load the uploaded sheets.');
      setSheets(body as SheetUpload[]);
      setError('');
    } catch (e) {
      setError((e as Error).message);
      setSheets((s) => s ?? []);
    }
  }, []);

  useEffect(() => {
    // Initial data sync from the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // Countdown for "Resend code".
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  useEffect(() => {
    if (del?.step === 'otp') codeRef.current?.focus();
  }, [del?.step]);

  const months = useMemo(() => {
    const seen = new Map<string, string>();
    for (const s of sheets ?? []) seen.set(s.month, s.label);
    return [...seen.entries()];
  }, [sheets]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (sheets ?? []).filter(
      (s) => (!month || s.month === month) && (!q || `${s.fileName} ${s.uploadedBy} ${s.label}`.toLowerCase().includes(q))
    );
  }, [sheets, month, query]);

  const patch = (p: Partial<DeleteState>) => setDel((d) => (d ? { ...d, ...p } : d));

  async function sendCode() {
    if (!del) return;
    patch({ busy: true, error: '' });
    try {
      const { email } = await postJson('/api/invoices/sheets/delete-otp', { key: del.sheet.key });
      patch({ step: 'otp', email, code: '', busy: false });
      setResendIn(RESEND_SECONDS);
    } catch (e) {
      patch({ busy: false, error: (e as Error).message });
    }
  }

  async function confirmDelete() {
    if (!del) return;
    if (!/^\d{6}$/.test(del.code)) {
      patch({ error: 'Enter the 6-digit code from your email.' });
      return;
    }
    patch({ busy: true, error: '' });
    try {
      const result = await postJson('/api/invoices/sheets/delete', { key: del.sheet.key, code: del.code });
      const name = del.sheet.fileName;
      setDel(null);
      setNotice(
        result.monthRemoved
          ? `Deleted “${name}”. ${del.sheet.label} has no sheets left, so it no longer appears on the dashboard.`
          : del.sheet.active
            ? `Deleted “${name}”. ${del.sheet.label} now uses its previous upload.`
            : `Deleted “${name}”.`
      );
      load();
    } catch (e) {
      patch({ busy: false, error: (e as Error).message, code: '' });
      codeRef.current?.focus();
    }
  }

  const otherUploadsInMonth = del ? (sheets ?? []).filter((s) => s.month === del.sheet.month && s.key !== del.sheet.key).length : 0;

  return (
    <PageContainer wide>
      <PageHeader
        compact
        title="Uploaded Sheets"
        description="Every Excel sheet uploaded for the invoice dashboard. The active sheet is the one the dashboard shows for that month."
      />

      {notice && (
        <div className="mb-3 flex items-center gap-3 rounded-xl border border-success/30 bg-success-subtle px-4 py-2.5 text-sm text-gray-800 animate-fade-in">
          <span className="text-success">{ic.check}</span>
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="bg-transparent border-0 p-0 cursor-pointer text-gray-500 hover:text-gray-900 text-sm">
            Dismiss
          </button>
        </div>
      )}
      {error && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger-subtle px-4 py-2.5 text-sm text-gray-800">
          <span>{error}</span>
          <button type="button" onClick={load} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            Retry
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-3">
        <label className="relative flex-1 sm:max-w-sm">
          <span className="sr-only">Search sheets</span>
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">{icons.search}</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search file name or uploader…"
            className={`${fieldCls} w-full pl-10 pr-3 placeholder-gray-400`}
          />
        </label>
        <label className="sm:w-52">
          <span className="sr-only">Month</span>
          <select value={month} onChange={(e) => setMonth(e.target.value)} className={`${fieldCls} w-full px-3 cursor-pointer`}>
            <option value="">All months</option>
            {months.map(([m, label]) => (
              <option key={m} value={m}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {sheets && (
          <span className="sm:ml-auto text-sm text-gray-500 tabular-nums">
            {visible.length} sheet{visible.length === 1 ? '' : 's'}
            {month || query ? ` of ${sheets.length}` : ` across ${months.length} month${months.length === 1 ? '' : 's'}`}
          </span>
        )}
      </div>

      {!sheets ? (
        <div className="rounded-xl border border-gray-200 bg-white p-4 flex flex-col gap-3 shadow-card">
          {Array.from({ length: 5 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-8 w-full" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          icon={icons.sheet}
          title={sheets.length === 0 ? 'No sheets uploaded yet' : 'No sheets match'}
          description={sheets.length === 0 ? 'Sheets uploaded from the invoice dashboard will appear here.' : 'Try a different search or month.'}
        />
      ) : (
        <div className="rounded-xl border border-gray-200 bg-white shadow-card overflow-hidden animate-fade-in">
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-[13px]">
              <thead>
                <tr>
                  {['Month', 'File', 'Rows', 'Size', 'Uploaded by', 'Uploaded', 'Status', ''].map((h, i) => (
                    <th
                      key={i}
                      scope="col"
                      className={`bg-gray-50 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 border-b border-gray-200 whitespace-nowrap ${
                        h === 'Rows' || h === 'Size' ? 'text-right' : ''
                      }`}
                    >
                      {h || <span className="sr-only">Actions</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((s, i) => {
                  const newMonth = i === 0 || visible[i - 1].month !== s.month;
                  return (
                    <tr key={s.key} className="group">
                      <td className={`px-3 py-2 whitespace-nowrap group-hover:bg-orange-50 transition-colors ${i ? (newMonth ? 'border-t border-gray-200' : 'border-t border-gray-100') : ''}`}>
                        <span className={newMonth ? 'font-semibold text-gray-900' : 'text-gray-400'}>{s.label}</span>
                      </td>
                      <td className={`px-3 py-2 group-hover:bg-orange-50 transition-colors max-w-[360px] ${i ? (newMonth ? 'border-t border-gray-200' : 'border-t border-gray-100') : ''}`}>
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="text-success shrink-0">{icons.sheet}</span>
                          <span className="truncate font-medium text-gray-900" title={s.fileName}>
                            {s.fileName}
                          </span>
                        </span>
                      </td>
                      <td className={`px-3 py-2 text-right tabular-nums text-gray-700 whitespace-nowrap group-hover:bg-orange-50 transition-colors ${i ? (newMonth ? 'border-t border-gray-200' : 'border-t border-gray-100') : ''}`}>
                        {s.rowCount == null ? '—' : s.rowCount.toLocaleString('en-IN')}
                      </td>
                      <td className={`px-3 py-2 text-right tabular-nums text-gray-700 whitespace-nowrap group-hover:bg-orange-50 transition-colors ${i ? (newMonth ? 'border-t border-gray-200' : 'border-t border-gray-100') : ''}`}>
                        {formatBytes(s.size)}
                      </td>
                      <td className={`px-3 py-2 text-gray-700 whitespace-nowrap group-hover:bg-orange-50 transition-colors ${i ? (newMonth ? 'border-t border-gray-200' : 'border-t border-gray-100') : ''}`}>
                        {s.uploadedBy || '—'}
                      </td>
                      <td className={`px-3 py-2 whitespace-nowrap group-hover:bg-orange-50 transition-colors ${i ? (newMonth ? 'border-t border-gray-200' : 'border-t border-gray-100') : ''}`}>
                        {s.uploadedAt ? (
                          <>
                            <span className="text-gray-900">{formatDate(s.uploadedAt)}</span>
                            <span className="block text-xs text-gray-500">{timeAgo(s.uploadedAt)}</span>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className={`px-3 py-2 whitespace-nowrap group-hover:bg-orange-50 transition-colors ${i ? (newMonth ? 'border-t border-gray-200' : 'border-t border-gray-100') : ''}`}>
                        {s.active ? <Badge tone="accent">Active</Badge> : <Badge tone="neutral">Older upload</Badge>}
                      </td>
                      <td className={`px-3 py-1.5 whitespace-nowrap text-right group-hover:bg-orange-50 transition-colors ${i ? (newMonth ? 'border-t border-gray-200' : 'border-t border-gray-100') : ''}`}>
                        <div className="inline-flex items-center gap-1">
                          <a
                            href={`/api/invoices/sheets/file?key=${encodeURIComponent(s.key)}`}
                            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-gray-600 no-underline hover:bg-gray-100 hover:text-gray-900 transition-colors"
                            title="Download"
                          >
                            {ic.download}
                            <span className="hidden xl:inline">Download</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              setNotice('');
                              setDel({ sheet: s, step: 'confirm', email: '', code: '', busy: false, error: '' });
                            }}
                            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border-0 bg-transparent text-danger cursor-pointer hover:bg-danger-subtle transition-colors"
                            title="Delete"
                          >
                            {ic.trash}
                            <span className="hidden xl:inline">Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={del !== null}
        onClose={() => !del?.busy && setDel(null)}
        tone="danger"
        icon={del?.step === 'otp' ? ic.mail : ic.trashLg}
        title={del?.step === 'otp' ? 'Enter the confirmation code' : 'Delete this sheet?'}
        description={
          del &&
          (del.step === 'confirm' ? (
            <>
              <strong className="text-gray-700">{del.sheet.fileName}</strong> ({del.sheet.label}) will be permanently deleted from storage. This can’t be undone.
              <span className="block mt-2">
                {del.sheet.active
                  ? otherUploadsInMonth > 0
                    ? `This is the active sheet for ${del.sheet.label}. The dashboard will switch to the previous upload for that month.`
                    : `This is the only sheet for ${del.sheet.label}. The month will disappear from the invoice dashboard.`
                  : 'This is an older upload; the dashboard won’t change.'}
              </span>
              <span className="block mt-2">To confirm, we’ll email a one-time code to your address.</span>
            </>
          ) : (
            <>
              We sent a 6-digit code to <strong className="text-gray-700">{del.email}</strong>. Enter it to delete{' '}
              <strong className="text-gray-700">{del.sheet.fileName}</strong>. The code expires in 10 minutes.
            </>
          ))
        }
        footer={
          del && (
            <>
              <button type="button" onClick={() => setDel(null)} disabled={del.busy} className={buttonClasses({ variant: 'secondary' })}>
                Cancel
              </button>
              {del.step === 'confirm' ? (
                <button type="button" onClick={sendCode} disabled={del.busy} className={buttonClasses({ className: 'bg-danger! text-white! hover:bg-danger-hover!' })}>
                  {del.busy ? 'Sending code…' : 'Send code'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={confirmDelete}
                  disabled={del.busy || del.code.length !== 6}
                  className={buttonClasses({ className: 'bg-danger! text-white! hover:bg-danger-hover!' })}
                >
                  {del.busy ? 'Deleting…' : 'Delete sheet'}
                </button>
              )}
            </>
          )
        }
      >
        {del && (del.step === 'otp' || del.error) && (
          <div>
            {del.step === 'otp' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  confirmDelete();
                }}
              >
                <label className="block text-sm font-medium text-gray-700 mb-1.5" htmlFor="delete-otp">
                  Confirmation code
                </label>
                <input
                  ref={codeRef}
                  id="delete-otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={del.code}
                  onChange={(e) => patch({ code: e.target.value.replace(/\D/g, '').slice(0, 6), error: '' })}
                  placeholder="••••••"
                  disabled={del.busy}
                  className={`${fieldCls} w-full h-12 px-4 text-center text-xl tracking-[0.5em] font-semibold tabular-nums`}
                />
                <div className="flex items-center justify-between mt-2 text-xs text-gray-500">
                  <span>Didn’t get it? Check spam, or</span>
                  <button
                    type="button"
                    onClick={sendCode}
                    disabled={del.busy || resendIn > 0}
                    className="bg-transparent border-0 p-0 cursor-pointer text-orange-600 hover:underline disabled:text-gray-400 disabled:no-underline disabled:cursor-default"
                  >
                    {resendIn > 0 ? `resend in ${resendIn}s` : 'resend code'}
                  </button>
                </div>
              </form>
            )}
            {del.error && <p className="text-sm text-danger mt-3 mb-0">{del.error}</p>}
          </div>
        )}
      </Modal>
    </PageContainer>
  );
}
