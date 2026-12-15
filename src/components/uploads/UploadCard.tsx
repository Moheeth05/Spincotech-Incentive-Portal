'use client';

import { useEffect, useRef, useState } from 'react';
import { buttonClasses } from '@/components/ui/Button';
import { ProgressBar } from '@/components/ui/Modal';
import { formatBytes, timeAgo } from '@/lib/format';
import { xhrUpload } from '@/lib/xhr-upload';
import { monthLabel } from '@/lib/excel-schema';
import {
  IN_PROGRESS_STATUSES,
  MAX_UPLOAD_BYTES,
  PIPELINE_STEPS,
  STATUS_LABELS,
  type UploadCategory,
  type UploadDetail,
  type UploadStatus,
  type UploadView,
} from '@/lib/upload-types';
import { CATEGORY_META, cutoffLabel, fieldCls, formatDay, ic, periodText, recordsText, StatusPill } from './shared';

type Phase =
  | { kind: 'idle' }
  | { kind: 'uploading'; progress: number }
  | { kind: 'tracking'; detail: UploadDetail }
  | { kind: 'error'; message: string };

const POLL_MS = 1200;

function monthKey(offset = 0) {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Pipeline steps with their state, derived from the upload's status history. */
function Steps({ detail, uploading }: { detail: UploadDetail | null; uploading?: number }) {
  const reached = new Set<UploadStatus>(detail?.statusHistory.map((h) => h.status) ?? ['uploading']);
  const status = detail?.status ?? 'uploading';
  const failed = status === 'failed';
  const setup = status === 'awaitingSetup';
  // The step that was running when it failed: the last pipeline step reached.
  const lastReached = [...PIPELINE_STEPS].reverse().find((s) => reached.has(s));
  return (
    <ol className="m-0 p-0 list-none flex flex-col gap-1.5">
      {PIPELINE_STEPS.map((step) => {
        let state: 'done' | 'active' | 'failed' | 'todo' | 'skipped' = 'todo';
        if (step === 'ready') {
          state = status === 'ready' ? 'done' : failed ? 'failed' : setup ? 'skipped' : 'todo';
        } else if (failed && step === lastReached) state = 'failed';
        else if (reached.has(step) && (step !== status || !IN_PROGRESS_STATUSES.includes(status))) state = 'done';
        else if (step === status) state = 'active';
        const label = step === 'ready' ? (failed ? 'Failed' : setup ? 'Format setup needed' : STATUS_LABELS.ready) : STATUS_LABELS[step];
        return (
          <li key={step} className="flex items-center gap-2.5 text-[13px]">
            <span
              className={`inline-flex items-center justify-center w-5 h-5 rounded-full shrink-0 border ${
                state === 'done'
                  ? 'bg-success text-white border-success'
                  : state === 'failed'
                    ? 'bg-danger text-white border-danger'
                    : state === 'active'
                      ? 'border-orange-500 text-orange-600'
                      : state === 'skipped'
                        ? 'bg-amber-50 border-amber-300 text-warning'
                        : 'border-gray-300 text-transparent'
              }`}
            >
              {state === 'done' ? ic.check : state === 'failed' ? ic.x : state === 'active' ? <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" /> : state === 'skipped' ? '!' : null}
            </span>
            <span className={state === 'todo' ? 'text-gray-400' : state === 'failed' ? 'text-danger font-medium' : state === 'active' ? 'text-gray-900 font-medium' : 'text-gray-700'}>
              {label}
              {step === 'uploading' && uploading != null && uploading < 1 && <span className="text-gray-500 tabular-nums"> · {Math.round(uploading * 100)}%</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export default function UploadCard({
  category,
  uploads,
  onChanged,
  onShowDetails,
  index,
}: {
  category: UploadCategory;
  uploads: UploadView[] | null;
  onChanged: () => void;
  onShowDetails: (id: string) => void;
  index: number;
}) {
  const meta = CATEGORY_META[category];
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [period, setPeriod] = useState(() => (category === 'arReport' ? monthKey(-1) : monthKey(0)));
  const [effectiveFrom, setEffectiveFrom] = useState(todayKey);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [dragOver, setDragOver] = useState(false);

  // Poll the server while the upload is being processed.
  const trackingId = phase.kind === 'tracking' ? phase.detail.id : null;
  const trackingStatus = phase.kind === 'tracking' ? phase.detail.status : null;
  useEffect(() => {
    if (!trackingId || !trackingStatus || !IN_PROGRESS_STATUSES.includes(trackingStatus)) return;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/uploads/${trackingId}`, { cache: 'no-store' });
        if (!res.ok) return;
        const detail = (await res.json()) as UploadDetail;
        setPhase({ kind: 'tracking', detail });
        if (!IN_PROGRESS_STATUSES.includes(detail.status)) onChanged();
      } catch {
        // Network blip: the next tick tries again.
        setPhase((p) => ({ ...p }));
      }
    }, POLL_MS);
    return () => clearTimeout(t);
  }, [trackingId, trackingStatus, phase, onChanged]);

  const busy = phase.kind === 'uploading' || (phase.kind === 'tracking' && IN_PROGRESS_STATUSES.includes(phase.detail.status));

  // What's currently in use for this category.
  const current = (uploads ?? []).filter((u) => u.category === category && (u.status === 'ready' || u.status === 'awaitingSetup'));
  const latest =
    category === 'employeeMaster'
      ? current[0]
      : category === 'partMaster'
      ? [...current].sort((a, b) => (b.effectiveFrom ?? '').localeCompare(a.effectiveFrom ?? '') || (b.version ?? 0) - (a.version ?? 0))[0]
      : [...current].sort((a, b) => (b.period ?? '').localeCompare(a.period ?? ''))[0];
  const replacing =
    category === 'employeeMaster'
      ? current[0]
      : category === 'partMaster'
        ? current.find((u) => u.effectiveFrom === effectiveFrom)
        : current.find((u) => u.period === period);

  function choose(f: File | undefined | null) {
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) {
      setPhase({ kind: 'error', message: `“${f.name}” is not an .xlsx file. Save it as Excel Workbook (.xlsx).` });
      return;
    }
    if (f.size > MAX_UPLOAD_BYTES) {
      setPhase({ kind: 'error', message: `The file is ${formatBytes(f.size)}. The limit is ${formatBytes(MAX_UPLOAD_BYTES)}.` });
      return;
    }
    setFile(f);
    setPhase({ kind: 'idle' });
  }

  async function upload() {
    if (!file) return;
    setPhase({ kind: 'uploading', progress: 0 });
    const form = new FormData();
    form.append('category', category);
    form.append('file', file);
    if (category === 'partMaster') form.append('effectiveFrom', effectiveFrom);
    else if (category !== 'employeeMaster') form.append('period', period);
    try {
      const res = await xhrUpload({
        url: '/api/uploads',
        method: 'POST',
        body: form,
        withCredentials: true,
        onProgress: (p) => setPhase((s) => (s.kind === 'uploading' ? { ...s, progress: p } : s)),
      });
      if (res.status !== 202) {
        setPhase({ kind: 'error', message: (res.body as { message?: string })?.message || `Upload failed (HTTP ${res.status}).` });
        return;
      }
      const view = res.body as UploadView;
      setPhase({ kind: 'tracking', detail: { ...view, statusHistory: [{ status: 'uploading', at: view.uploadedAt }, { status: view.status, at: view.updatedAt }], issues: [], headerCheck: null, detected: null } });
      setFile(null);
      onChanged();
    } catch {
      setPhase({ kind: 'error', message: 'Could not reach the server. Check your connection and try again.' });
    }
  }

  const done = phase.kind === 'tracking' && !IN_PROGRESS_STATUSES.includes(phase.detail.status) ? phase.detail : null;

  const showResult = phase.kind === 'uploading' || phase.kind === 'tracking';
  const needsPeriod = category !== 'employeeMaster';

  // One short, relevant hint under the period field (or above the drop zone for the Employee Master).
  const hint =
    category === 'employeeMaster'
      ? replacing
        ? { tone: 'info', text: `Replaces the current master (v${replacing.version}). The old one is kept.` }
        : { tone: 'muted', text: 'Needs “Employee Code” and “Employee Name” columns.' }
      : category === 'partMaster'
        ? replacing
          ? { tone: 'info', text: `Replaces v${replacing.version} for ${formatDay(effectiveFrom)}. v${replacing.version} is kept.` }
          : { tone: 'muted', text: 'Applies to invoices dated on or after this date.' }
        : replacing
          ? { tone: 'info', text: `${monthLabel(period)} already has a file. This one replaces it; the old one is kept.` }
          : category === 'arReport'
            ? { tone: 'muted', text: `Payments up to the cutoff, ${cutoffLabel(period)}.` }
            : null;

  return (
    <section
      style={{ '--delay': `${index * 60}ms` } as React.CSSProperties}
      className="animate-rise flex flex-col rounded-xl border border-orange-200 bg-white shadow-card overflow-hidden transition-[box-shadow,border-color] hover:shadow-elevated hover:border-orange-400"
      aria-labelledby={`card-${category}`}
    >
      {/* Title + purpose: fixed height so all cards line up */}
      <header className="flex items-start gap-3 px-4 pt-4 pb-3">
        <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-orange-50 text-orange-600 ring-1 ring-inset ring-orange-200 shrink-0">{meta.icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 id={`card-${category}`} className="text-[15px]! font-semibold text-gray-900! m-0! tracking-normal! truncate">
              {meta.title}
            </h2>
            <span className="shrink-0 rounded-full border border-gray-200 bg-gray-50 px-2 py-px text-[11px] font-medium text-gray-500">{meta.tag}</span>
          </div>
          <p className="text-xs text-gray-500 mt-1 mb-0 leading-relaxed line-clamp-2 min-h-[2lh]" title={meta.description}>
            {meta.summary}
          </p>
        </div>
      </header>

      {/* What's in use now */}
      <div className="mx-4 mb-3 rounded-lg border border-orange-200 bg-gray-50 px-3 py-2.5 min-h-[62px] flex items-center">
        {uploads === null ? (
          <span className="skeleton block h-4 w-2/3 rounded" />
        ) : latest ? (
          <div className="flex items-center justify-between gap-2 w-full min-w-0">
            <div className="min-w-0">
              <p className="m-0 text-[13px] font-semibold text-gray-900 truncate" title={latest.fileName}>
                {periodText(latest)} · {recordsText(latest)}
              </p>
              <p className="m-0 text-xs text-gray-500 truncate" title={`${latest.fileName} · ${latest.uploadedBy}`}>
                {timeAgo(latest.uploadedAt)} · {latest.uploadedBy}
              </p>
            </div>
            <StatusPill status={latest.status} />
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[13px] text-gray-500">
            <span className="w-2 h-2 rounded-full border border-gray-400" aria-hidden="true" />
            Not uploaded yet
          </div>
        )}
      </div>

      <div className="flex-1 flex flex-col gap-3 px-4 pb-4 pt-1">
        {/* Step 1: period (not needed for the Employee Master) */}
        {needsPeriod && (
          <label className="block">
            <span className="flex items-center gap-2 text-xs font-medium text-gray-700 mb-1.5">
              <StepNo n={1} />
              {category === 'partMaster' ? 'Effective from' : category === 'salesRegister' ? 'Sales month' : 'Report month'}
            </span>
            {category === 'partMaster' ? (
              <input type="date" value={effectiveFrom} onChange={(e) => e.target.value && setEffectiveFrom(e.target.value)} disabled={busy} className={fieldCls} />
            ) : (
              <input type="month" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} disabled={busy} className={fieldCls} />
            )}
          </label>
        )}

        {/* Step 2: file */}
        <div>
          <span className="flex items-center gap-2 text-xs font-medium text-gray-700 mb-1.5">
            <StepNo n={needsPeriod ? 2 : 1} />
            Excel file
          </span>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {file ? (
            <div className="flex items-center gap-3 rounded-lg border border-success/30 bg-success-subtle px-3 py-2.5">
              <span className="text-success shrink-0">{ic.file}</span>
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[13px] font-medium text-gray-900 truncate" title={file.name}>
                  {file.name}
                </p>
                <p className="m-0 text-xs text-gray-500">{formatBytes(file.size)} · ready to upload</p>
              </div>
              {!busy && (
                <>
                  <button type="button" onClick={() => inputRef.current?.click()} className="bg-transparent border-0 p-0 cursor-pointer text-xs font-medium text-orange-600 hover:underline">
                    Change
                  </button>
                  <button type="button" onClick={() => setFile(null)} className="bg-transparent border-0 p-1 cursor-pointer text-gray-400 hover:text-gray-700" aria-label="Remove file">
                    {ic.x}
                  </button>
                </>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                if (!busy) setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (!busy) choose(e.dataTransfer.files?.[0]);
              }}
              className={`group/drop w-full flex flex-col items-center gap-1.5 rounded-lg border-2 border-dashed px-3 py-4 cursor-pointer transition-colors ${
                dragOver ? 'border-orange-400 bg-orange-50' : 'border-gray-200 bg-white hover:border-orange-300 hover:bg-orange-50/50'
              }`}
            >
              <span className={`inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors ${dragOver ? 'bg-orange-100 text-orange-600' : 'bg-gray-100 text-gray-500 group-hover/drop:bg-orange-100 group-hover/drop:text-orange-600'}`}>
                {ic.upload}
              </span>
              <span className="text-[13px] text-gray-700">
                <span className="font-semibold text-orange-600">Click to choose</span> or drag a file here
              </span>
              <span className="text-xs text-gray-400">.xlsx · up to {formatBytes(MAX_UPLOAD_BYTES)}</span>
            </button>
          )}
        </div>

        {hint && (
          <p className={`m-0 flex items-start gap-1.5 text-xs leading-relaxed ${hint.tone === 'info' ? 'text-orange-700' : 'text-gray-500'}`}>
            <span className="mt-px shrink-0">{ic.info}</span>
            {hint.text}
          </p>
        )}

        {phase.kind === 'error' && (
          <p className="m-0 rounded-lg border border-danger/30 bg-danger-subtle px-3 py-2 text-[13px] text-danger" role="alert">
            {phase.message}
          </p>
        )}

        <button
          type="button"
          onClick={upload}
          disabled={!file || busy}
          className={
            file && !busy
              ? buttonClasses({ className: 'mt-auto w-full bg-orange-600! text-white! hover:bg-orange-700!' })
              : 'mt-auto w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium border border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed'
          }
          title={!file ? 'Choose a file first' : undefined}
        >
          {busy ? <span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" /> : ic.upload}
          {busy ? 'Uploading…' : file ? `Upload ${meta.short}` : 'Choose a file to upload'}
        </button>

        {showResult && (
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 flex flex-col gap-3 animate-fade-in" aria-live="polite">
            {phase.kind === 'uploading' && <ProgressBar value={phase.progress} />}
            <Steps detail={phase.kind === 'tracking' ? phase.detail : null} uploading={phase.kind === 'uploading' ? phase.progress : undefined} />
            {done && (
              <div className="border-t border-gray-200 pt-2.5 text-[13px]">
                <p className={`m-0 ${done.status === 'failed' ? 'text-danger' : done.status === 'awaitingSetup' ? 'text-warning' : 'text-success'}`}>
                  {done.status === 'ready'
                    ? `${done.fileName} is ready: ${recordsText(done)}${done.warningCount ? `, ${done.warningCount.toLocaleString('en-IN')} warnings` : ''}.`
                    : done.message ?? STATUS_LABELS[done.status]}
                </p>
                <div className="flex items-center gap-3 mt-1.5">
                  <button type="button" onClick={() => onShowDetails(done.id)} className="bg-transparent border-0 p-0 cursor-pointer text-orange-600 text-[13px] font-medium hover:underline">
                    View details
                  </button>
                  <button type="button" onClick={() => setPhase({ kind: 'idle' })} className="bg-transparent border-0 p-0 cursor-pointer text-gray-500 text-[13px] hover:text-gray-900">
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function StepNo({ n }: { n: number }) {
  return (
    <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-orange-600 text-white text-[10px] font-semibold tabular-nums" aria-hidden="true">
      {n}
    </span>
  );
}
