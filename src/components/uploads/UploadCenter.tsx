'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PageHeader, { PageContainer } from '@/components/dashboard/PageHeader';
import { icons } from '@/components/dashboard/nav';
import Modal from '@/components/ui/Modal';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonBlock } from '@/components/ui/Skeleton';
import { buttonClasses } from '@/components/ui/Button';
import { formatBytes, formatDate, timeAgo } from '@/lib/format';
import { CATEGORY_LABELS, IN_PROGRESS_STATUSES, STATUS_LABELS, UPLOAD_CATEGORIES, type UploadCategory, type UploadDetail, type UploadView } from '@/lib/upload-types';
import UploadCard from './UploadCard';
import { CATEGORY_META, fieldCls, ic, periodText, recordsText, StatusPill, summaryRows } from './shared';

const RESEND_SECONDS = 30;

type RemoveState = {
  upload: UploadView;
  action: 'archive' | 'delete';
  step: 'confirm' | 'otp';
  reason: string;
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

export default function UploadCenter() {
  const [uploads, setUploads] = useState<UploadView[] | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'all' | UploadCategory>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [detail, setDetail] = useState<UploadDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [remove, setRemove] = useState<RemoveState | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [notice, setNotice] = useState('');
  const codeRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/uploads', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Could not load uploads.');
      setUploads(body as UploadView[]);
      setError('');
    } catch (e) {
      setError((e as Error).message);
      setUploads((u) => u ?? []);
    }
  }, []);

  useEffect(() => {
    // Initial data sync from the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // Keep the history fresh while something is still processing (e.g. started in another tab).
  const anyBusy = (uploads ?? []).some((u) => IN_PROGRESS_STATUSES.includes(u.status));
  useEffect(() => {
    if (!anyBusy) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [anyBusy, load]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  useEffect(() => {
    if (remove?.step === 'otp') codeRef.current?.focus();
  }, [remove?.step]);

  const visible = useMemo(
    () => (uploads ?? []).filter((u) => (tab === 'all' || u.category === tab) && (showArchived || u.status !== 'archived')),
    [uploads, tab, showArchived]
  );
  const archivedCount = (uploads ?? []).filter((u) => u.status === 'archived' && (tab === 'all' || u.category === tab)).length;

  async function openDetails(id: string) {
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/uploads/${id}`, { cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message);
      setDetail(body as UploadDetail);
    } catch (e) {
      setNotice('');
      setError((e as Error).message || 'Could not load the upload details.');
    } finally {
      setDetailLoading(false);
    }
  }

  const patch = (p: Partial<RemoveState>) => setRemove((r) => (r ? { ...r, ...p } : r));

  async function sendCode() {
    if (!remove) return;
    if (remove.action === 'archive' && remove.reason.trim().length < 5) {
      patch({ error: 'Give a reason for archiving (at least 5 characters).' });
      return;
    }
    patch({ busy: true, error: '' });
    try {
      const { email } = await postJson(`/api/uploads/${remove.upload.id}/otp`, { action: remove.action });
      patch({ step: 'otp', email, code: '', busy: false });
      setResendIn(RESEND_SECONDS);
    } catch (e) {
      patch({ busy: false, error: (e as Error).message });
    }
  }

  async function confirmRemove() {
    if (!remove) return;
    if (!/^\d{6}$/.test(remove.code)) {
      patch({ error: 'Enter the 6-digit code from your email.' });
      return;
    }
    patch({ busy: true, error: '' });
    try {
      const result = await postJson(`/api/uploads/${remove.upload.id}/remove`, { action: remove.action, code: remove.code, reason: remove.reason.trim() });
      const name = remove.upload.fileName;
      setRemove(null);
      setNotice(
        remove.action === 'delete'
          ? `Deleted the stored file “${name}”. Its history is kept.`
          : `Archived “${name}”.${result.restored ? ` “${result.restored}” is back in use.` : ''}`
      );
      load();
    } catch (e) {
      patch({ busy: false, error: (e as Error).message, code: '' });
      codeRef.current?.focus();
    }
  }

  return (
    <PageContainer wide>
      <PageHeader
        compact
        title="Uploads"
        description="The source files behind incentive claims, and the Employee Master. Data is used only after its upload reaches “Ready for use”."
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

      <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-3 mb-5">
        {UPLOAD_CATEGORIES.map((c, i) => (
          <UploadCard key={c} category={c} uploads={uploads} onChanged={load} onShowDetails={openDetails} index={i} />
        ))}
      </div>

      {/* History */}
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <h2 className="text-base! font-semibold text-gray-900! m-0! tracking-normal!">Upload history</h2>
        <div className="inline-flex rounded-lg border border-gray-200 p-0.5 bg-gray-50" role="group" aria-label="Category">
          {(['all', ...UPLOAD_CATEGORIES] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              aria-pressed={tab === t}
              className={`px-3 h-7 rounded-md border-0 text-[13px] cursor-pointer transition-colors ${
                tab === t ? 'bg-white text-gray-900 shadow-card font-medium' : 'bg-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              {t === 'all' ? 'All' : CATEGORY_META[t].short}
            </button>
          ))}
        </div>
        {archivedCount > 0 && (
          <label className="inline-flex items-center gap-2 text-[13px] text-gray-600 cursor-pointer">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="accent-orange-600" />
            Show archived ({archivedCount})
          </label>
        )}
      </div>

      {uploads === null ? (
        <div className="rounded-xl border border-gray-200 bg-white p-4 flex flex-col gap-3 shadow-card">
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-8 w-full" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState icon={icons.sheet} title="No uploads yet" description="Files uploaded with the cards above appear here with their status and results." />
      ) : (
        <div className="rounded-xl border border-gray-200 bg-white shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-[13px]">
              <thead>
                <tr>
                  {['File', 'Period', 'Status', 'Records', 'Issues', 'Uploaded', ''].map((h, i) => (
                    <th
                      key={i}
                      scope="col"
                      className={`bg-gray-50 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 border-b border-gray-200 whitespace-nowrap ${
                        h === 'Records' ? 'text-right' : ''
                      }`}
                    >
                      {h || <span className="sr-only">Actions</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="[&>tr:first-child>td]:border-t-0">
                {visible.map((u) => {
                  const td = 'px-3 py-2 border-t border-gray-100 group-hover:bg-orange-50 transition-colors';
                  const canArchive = !IN_PROGRESS_STATUSES.includes(u.status) && u.status !== 'archived' && u.status !== 'failed';
                  const canDelete = u.status === 'failed' && !u.fileDeleted;
                  return (
                    <tr key={u.id} className={`group ${u.status === 'archived' || u.status === 'superseded' ? 'opacity-70' : ''}`}>
                      <td className={`${td} max-w-[340px]`}>
                        <span className="block text-[11px] font-medium uppercase tracking-wide text-gray-400">{CATEGORY_META[u.category].short}</span>
                        <span className="block truncate font-medium text-gray-900" title={u.fileName}>
                          {u.fileName}
                        </span>
                        <span className="block text-xs text-gray-500">
                          {formatBytes(u.size)}
                          {u.legacy && ' · imported from earlier uploads'}
                          {u.fileDeleted && ' · file deleted'}
                        </span>
                      </td>
                      <td className={`${td} whitespace-nowrap text-gray-700`}>{periodText(u)}</td>
                      <td className={td}>
                        <StatusPill status={u.status} />
                        {u.archivedReason && (
                          <span className="block text-xs text-gray-500 mt-1 max-w-[220px] truncate" title={u.archivedReason}>
                            {u.archivedReason}
                          </span>
                        )}
                      </td>
                      <td className={`${td} text-right tabular-nums text-gray-700 whitespace-nowrap`}>{recordsText(u)}</td>
                      <td className={`${td} whitespace-nowrap`}>
                        {u.errorCount > 0 && <span className="text-danger font-medium">{u.errorCount.toLocaleString('en-IN')} errors</span>}
                        {u.errorCount > 0 && u.warningCount > 0 && <span className="text-gray-300"> · </span>}
                        {u.warningCount > 0 && <span className="text-warning">{u.warningCount.toLocaleString('en-IN')} warnings</span>}
                        {u.errorCount === 0 && u.warningCount === 0 && <span className="text-gray-400">—</span>}
                      </td>
                      <td className={`${td} whitespace-nowrap`}>
                        <span className="text-gray-900">{formatDate(u.uploadedAt)}</span>
                        <span className="block text-xs text-gray-500 max-w-[200px] truncate" title={u.uploadedBy}>
                          {timeAgo(u.uploadedAt)} · {u.uploadedBy}
                        </span>
                      </td>
                      <td className={`${td} py-1.5 whitespace-nowrap text-right`}>
                        <div className="inline-flex items-center gap-0.5">
                          <button type="button" onClick={() => openDetails(u.id)} disabled={detailLoading} className="inline-flex items-center gap-1.5 h-8 px-2 rounded-lg border-0 bg-transparent text-gray-600 cursor-pointer hover:bg-gray-100 hover:text-gray-900" title="Details">
                            {ic.info}
                            <span className="hidden 2xl:inline">Details</span>
                          </button>
                          {!u.fileDeleted && (
                            <a href={`/api/uploads/${u.id}/file`} className="inline-flex items-center gap-1.5 h-8 px-2 rounded-lg text-gray-600 no-underline hover:bg-gray-100 hover:text-gray-900" title="Download original">
                              {ic.download}
                              <span className="hidden 2xl:inline">Download</span>
                            </a>
                          )}
                          {(canArchive || canDelete) && (
                            <button
                              type="button"
                              onClick={() => {
                                setNotice('');
                                setRemove({ upload: u, action: canDelete ? 'delete' : 'archive', step: 'confirm', reason: '', email: '', code: '', busy: false, error: '' });
                              }}
                              className="inline-flex items-center gap-1.5 h-8 px-2 rounded-lg border-0 bg-transparent text-danger cursor-pointer hover:bg-danger-subtle"
                              title={canDelete ? 'Delete file' : 'Archive'}
                            >
                              {canDelete ? ic.trash : ic.archive}
                              <span className="hidden 2xl:inline">{canDelete ? 'Delete' : 'Archive'}</span>
                            </button>
                          )}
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

      {/* Details */}
      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        size="xl"
        icon={ic.infoLg}
        title={detail ? detail.fileName : ''}
        description={detail && `${CATEGORY_LABELS[detail.category]} · ${periodText(detail)} · uploaded ${formatDate(detail.uploadedAt)} by ${detail.uploadedBy}`}
      >
        {detail && <UploadDetails detail={detail} />}
      </Modal>

      {/* Archive / delete with emailed code */}
      <Modal
        open={remove !== null}
        onClose={() => !remove?.busy && setRemove(null)}
        tone="danger"
        icon={remove?.step === 'otp' ? ic.mail : remove?.action === 'delete' ? ic.trashLg : ic.archiveLg}
        title={remove?.step === 'otp' ? 'Enter the confirmation code' : remove?.action === 'delete' ? 'Delete this failed upload’s file?' : 'Archive this upload?'}
        description={
          remove &&
          (remove.step === 'confirm' ? (
            remove.action === 'delete' ? (
              <>
                The stored file <strong className="text-gray-700">{remove.upload.fileName}</strong> will be permanently removed. Its data was never used, and the
                upload record and audit history are kept.
              </>
            ) : (
              <>
                <strong className="text-gray-700">{remove.upload.fileName}</strong> ({periodText(remove.upload)}) will stop being used.
                {remove.upload.status === 'ready' || remove.upload.status === 'awaitingSetup'
                  ? ' If an earlier upload exists for the same period, it goes back into use.'
                  : ''}{' '}
                The file, its records and its history are kept. We’ll email you a code to confirm.
              </>
            )
          ) : (
            <>
              We sent a 6-digit code to <strong className="text-gray-700">{remove.email}</strong>. It expires in 10 minutes.
            </>
          ))
        }
        footer={
          remove && (
            <>
              <button type="button" onClick={() => setRemove(null)} disabled={remove.busy} className={buttonClasses({ variant: 'secondary' })}>
                Cancel
              </button>
              {remove.step === 'confirm' ? (
                <button type="button" onClick={sendCode} disabled={remove.busy} className={buttonClasses({ className: 'bg-danger! text-white! hover:bg-danger-hover!' })}>
                  {remove.busy ? 'Sending code…' : 'Send code'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={confirmRemove}
                  disabled={remove.busy || remove.code.length !== 6}
                  className={buttonClasses({ className: 'bg-danger! text-white! hover:bg-danger-hover!' })}
                >
                  {remove.busy ? 'Working…' : remove.action === 'delete' ? 'Delete file' : 'Archive'}
                </button>
              )}
            </>
          )
        }
      >
        {remove && (
          <div>
            {remove.step === 'confirm' && remove.action === 'archive' && (
              <label className="block">
                <span className="block text-sm font-medium text-gray-700 mb-1.5">Reason (recorded in the audit trail)</span>
                <textarea
                  value={remove.reason}
                  onChange={(e) => patch({ reason: e.target.value, error: '' })}
                  rows={2}
                  maxLength={300}
                  placeholder="e.g. Wrong month uploaded"
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
                />
              </label>
            )}
            {remove.step === 'otp' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  confirmRemove();
                }}
              >
                <label className="block text-sm font-medium text-gray-700 mb-1.5" htmlFor="upload-otp">
                  Confirmation code
                </label>
                <input
                  ref={codeRef}
                  id="upload-otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={remove.code}
                  onChange={(e) => patch({ code: e.target.value.replace(/\D/g, '').slice(0, 6), error: '' })}
                  placeholder="••••••"
                  disabled={remove.busy}
                  className={`${fieldCls} h-12 text-center text-xl tracking-[0.5em] font-semibold tabular-nums`}
                />
                <div className="flex items-center justify-between mt-2 text-xs text-gray-500">
                  <span>Didn’t get it? Check spam, or</span>
                  <button
                    type="button"
                    onClick={sendCode}
                    disabled={remove.busy || resendIn > 0}
                    className="bg-transparent border-0 p-0 cursor-pointer text-orange-600 hover:underline disabled:text-gray-400 disabled:no-underline disabled:cursor-default"
                  >
                    {resendIn > 0 ? `resend in ${resendIn}s` : 'resend code'}
                  </button>
                </div>
              </form>
            )}
            {remove.error && <p className="text-sm text-danger mt-3 mb-0">{remove.error}</p>}
          </div>
        )}
      </Modal>
    </PageContainer>
  );
}

function UploadDetails({ detail }: { detail: UploadDetail }) {
  const rows = summaryRows(detail);
  const errors = detail.issues.filter((i) => i.level === 'error');
  const warnings = detail.issues.filter((i) => i.level === 'warning');
  const h = detail.headerCheck;
  const headerProblems = h
    ? [
        ...h.missing.map((m) => `Missing column: ${m}`),
        ...h.typos.map((t) => `Column ${t.position}: “${t.found}”, did you mean “${t.expected}”?`),
        ...h.extra.map((x) => `Unexpected column: ${x}`),
        ...h.misplaced.map((m) => `Column ${m.position}: expected “${m.expected}”, found “${m.found}”`),
      ]
    : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_260px] gap-6">
      <div className="flex flex-col gap-4 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <StatusPill status={detail.status} />
          {detail.message && <span className="text-sm text-gray-700">{detail.message}</span>}
        </div>

        {rows.length > 0 && (
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 m-0">
            {rows.map(([k, v]) => (
              <div key={k} className="rounded-lg border border-gray-200 px-3 py-2">
                <dt className="text-xs text-gray-500">{k}</dt>
                <dd className="m-0 text-sm font-semibold text-gray-900 tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        )}

        {headerProblems.length > 0 && <IssueBlock title="Column problems" tone="error" items={headerProblems} />}
        {errors.length > 0 && <IssueBlock title={`Errors (${detail.errorCount.toLocaleString('en-IN')})`} tone="error" items={errors.map(issueText)} />}
        {warnings.length > 0 && (
          <IssueBlock
            title={`Warnings (${detail.warningCount.toLocaleString('en-IN')}${detail.warningCount > warnings.length ? `, first ${warnings.length} shown` : ''})`}
            tone="warning"
            items={warnings.map(issueText)}
          />
        )}

        {detail.detected && (
          <div>
            <p className="text-sm font-semibold text-gray-900 mt-0 mb-1.5">
              Columns found <span className="text-gray-400 font-normal">(sheet “{detail.detected.sheet}”, header on row {detail.detected.headerRow})</span>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {detail.detected.headers.filter(Boolean).map((c, i) => (
                <code key={i} className="px-2! py-0.5! text-xs! rounded bg-gray-100! text-gray-800!">
                  {c}
                </code>
              ))}
            </div>
          </div>
        )}
      </div>

      <div>
        <p className="text-sm font-semibold text-gray-900 mt-0 mb-2">Status history</p>
        <ol className="m-0 p-0 list-none border-l border-gray-200 ml-1.5 flex flex-col gap-3">
          {detail.statusHistory.map((s, i) => (
            <li key={i} className="relative pl-4">
              <span className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full bg-gray-300 ring-2 ring-white" aria-hidden="true" />
              <p className="m-0 text-[13px] font-medium text-gray-900">{STATUS_LABELS[s.status]}</p>
              <p className="m-0 text-xs text-gray-500">{new Date(s.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'medium' })}</p>
              {s.note && <p className="m-0 text-xs text-gray-600 mt-0.5">{s.note}</p>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

const issueText = (i: { row?: number; column?: string; message: string }) =>
  `${i.row != null ? `Row ${i.row}: ` : ''}${i.column ? `${i.column}: ` : ''}${i.message}`;

function IssueBlock({ title, tone, items }: { title: string; tone: 'error' | 'warning'; items: string[] }) {
  return (
    <div>
      <p className={`text-sm font-semibold mt-0 mb-1.5 ${tone === 'error' ? 'text-danger' : 'text-warning'}`}>{title}</p>
      <ul className="m-0 p-0 list-none rounded-lg border border-gray-200 divide-y divide-gray-100 max-h-64 overflow-y-auto text-[13px]">
        {items.map((t, i) => (
          <li key={i} className="px-3 py-1.5 text-gray-700">
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}
