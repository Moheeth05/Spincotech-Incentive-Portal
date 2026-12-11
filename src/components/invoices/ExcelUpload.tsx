'use client';

import { useRef, useState } from 'react';
import Modal, { ProgressBar } from '@/components/ui/Modal';
import { buttonClasses } from '@/components/ui/Button';
import { REQUIRED_COLUMNS, monthLabel, toMonthKey, type FileValidation } from '@/lib/excel-schema';
import { formatBytes } from '@/lib/format';
import { xhrUpload } from '@/lib/xhr-upload';
import type { UploadRejected, UploadSuccess } from '@/lib/invoice-types';
import { Icon } from '@/components/dashboard/nav';

const icons = {
  sheet: (
    <Icon size={22}>
      <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Z" />
      <path d="M14 3v5h5M8 13h8M8 17h8M12 11v8" />
    </Icon>
  ),
  alert: (
    <Icon size={22}>
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4M12 17h.01" />
    </Icon>
  ),
  check: (
    <Icon size={22}>
      <path d="M20 6 9 17l-5-5" />
    </Icon>
  ),
  download: (
    <Icon size={18}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
    </Icon>
  ),
  upload: (
    <Icon size={18}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
    </Icon>
  ),
};

type Step =
  | { kind: 'idle' }
  | { kind: 'checking'; file: File }
  | { kind: 'invalid'; file: File | null; validation: FileValidation; source: 'browser' | 'server' }
  | { kind: 'confirm'; file: File; rowCount: number; month: string; detectedMonth: string | null }
  | { kind: 'uploading'; file: File; month: string; progress: number }
  | { kind: 'done'; result: UploadSuccess }
  | { kind: 'error'; message: string };

function currentMonthKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function downloadTemplate() {
  const { buildTemplateWorkbook, XLSX } = await import('@/lib/excel-read');
  XLSX.writeFile(buildTemplateWorkbook(), 'invoice-template.xlsx');
}

function IssueList({ title, tone, items }: { title: string; tone: 'danger' | 'warning'; items: React.ReactNode[] }) {
  if (items.length === 0) return null;
  const dot = tone === 'danger' ? 'bg-danger' : 'bg-warning';
  return (
    <div>
      <p className="text-sm font-semibold text-gray-900 mb-1.5 mt-0">
        {title} <span className="text-gray-400 font-normal">({items.length})</span>
      </p>
      <ul className="m-0 p-0 list-none flex flex-col gap-1">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-2 text-sm text-gray-700">
            <span className={`mt-2 w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} aria-hidden="true" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const q = (s: string) => <code className="px-1.5! py-0.5! text-[13px]! rounded bg-gray-100! text-gray-900!">{s}</code>;

/**
 * "Upload sheet" button + the whole flow: browser-side check → error popup or month confirmation →
 * upload with progress → server re-check → result. Calls onUploaded(month) on success.
 */
export default function ExcelUpload({ existingMonths, onUploaded }: { existingMonths: string[]; onUploaded: (month: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const close = () => setStep({ kind: 'idle' });

  function pickFile() {
    if (inputRef.current) {
      inputRef.current.value = '';
      inputRef.current.click();
    }
  }

  async function onFile(file: File) {
    setStep({ kind: 'checking', file });
    try {
      const { validateExcelFile, XLSX } = await import('@/lib/excel-read');
      const { read, ...validation } = validateExcelFile(file.name, file.size, await file.arrayBuffer());
      if (!validation.ok || !read) {
        setStep({ kind: 'invalid', file, validation, source: 'browser' });
        return;
      }
      // Suggest the month from the "Calendar Month" column (most common value).
      const counts = new Map<string, number>();
      for (const r of read.dataRows) {
        const cell = read.sheet[XLSX.utils.encode_cell({ r, c: read.range.s.c })];
        const key = toMonthKey(cell?.w ?? cell?.v);
        if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const detected = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      setStep({ kind: 'confirm', file, rowCount: validation.dataRowCount, month: detected ?? currentMonthKey(), detectedMonth: detected });
    } catch {
      setStep({ kind: 'error', message: 'The file could not be read in the browser. Make sure it is a normal .xlsx workbook.' });
    }
  }

  async function upload(file: File, month: string) {
    setStep({ kind: 'uploading', file, month, progress: 0 });
    const form = new FormData();
    form.append('file', file);
    form.append('month', month);
    try {
      const res = await xhrUpload({
        url: '/api/invoices/upload',
        method: 'POST',
        body: form,
        withCredentials: true,
        onProgress: (p) => setStep((s) => (s.kind === 'uploading' ? { ...s, progress: p } : s)),
      });
      if (res.status === 201) {
        const result = res.body as UploadSuccess;
        setStep({ kind: 'done', result });
        onUploaded(result.month);
      } else if (res.status === 422) {
        setStep({ kind: 'invalid', file, validation: (res.body as UploadRejected).validation, source: 'server' });
      } else {
        const message = (res.body as { message?: string })?.message;
        setStep({ kind: 'error', message: message || `Upload failed (HTTP ${res.status}).` });
      }
    } catch {
      setStep({ kind: 'error', message: 'Could not reach the server. Check your connection and try again.' });
    }
  }

  const reuploadFooter = (
    <>
      <button type="button" onClick={downloadTemplate} className={buttonClasses({ variant: 'secondary' })}>
        {icons.download}
        Download template
      </button>
      <button type="button" onClick={pickFile} className={buttonClasses({ className: 'bg-orange-600! text-white! hover:bg-orange-700!' })}>
        {icons.upload}
        Re-upload
      </button>
    </>
  );

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
        }}
      />
      <button
        type="button"
        onClick={pickFile}
        disabled={step.kind === 'checking' || step.kind === 'uploading'}
        className={buttonClasses({ className: 'bg-orange-600! text-white! hover:bg-orange-700!' })}
      >
        {icons.upload}
        {step.kind === 'checking' ? 'Checking…' : 'Upload sheet'}
      </button>

      {/* Validation failed — modal, never uploaded (browser) / not saved (server). */}
      <Modal
        open={step.kind === 'invalid'}
        onClose={close}
        size="xl"
        tone="danger"
        icon={icons.alert}
        title="This sheet can’t be uploaded"
        description={
          step.kind === 'invalid' && (
            <>
              {step.file && <strong className="text-gray-700 font-medium">{step.file.name}</strong>}{' '}
              {step.source === 'server' ? 'was rejected by the server check. Nothing was saved.' : 'was checked in your browser and was not uploaded.'} Fix the
              issues below and upload it again.
            </>
          )
        }
        footer={reuploadFooter}
      >
        {step.kind === 'invalid' && (
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-6">
            <div className="flex flex-col gap-5">
              {step.validation.fileErrors.length > 0 && (
                <div className="rounded-xl border border-danger/30 bg-danger-subtle px-4 py-3 text-sm text-gray-800 flex flex-col gap-1">
                  {step.validation.fileErrors.map((e) => (
                    <p key={e} className="m-0">
                      {e}
                    </p>
                  ))}
                </div>
              )}
              <IssueList title="Missing columns" tone="danger" items={step.validation.missing.map((m) => q(m))} />
              <IssueList
                title="Probable typos"
                tone="warning"
                items={step.validation.typos.map((t) => (
                  <>
                    Column {t.position}: found {q(t.found)}, did you mean {q(t.expected)}?
                  </>
                ))}
              />
              <IssueList title="Unexpected / extra columns" tone="danger" items={step.validation.extra.map((x) => q(x))} />
              <IssueList
                title="Columns in the wrong position"
                tone="warning"
                items={step.validation.misplaced.map((m) => (
                  <>
                    Expected {q(m.expected)} at column {m.position}, found {q(m.found)}
                  </>
                ))}
              />
              <p className="text-xs text-gray-500 m-0">
                Headers must match exactly: same spelling, same capitalisation, same order, and no extra columns. Spaces before or after a header are
                ignored.
              </p>
            </div>
            <div>
              <p className="text-sm font-semibold text-gray-900 mb-1.5 mt-0">Expected columns, in order</p>
              <ol className="m-0 p-0 list-none rounded-xl border border-gray-200 divide-y divide-gray-100 max-h-[46vh] overflow-y-auto text-[13px]">
                {REQUIRED_COLUMNS.map((c, i) => (
                  <li key={c} className="flex gap-2 px-3 py-1.5">
                    <span className="w-5 text-right text-gray-400 tabular-nums shrink-0">{i + 1}</span>
                    <span className="text-gray-800">{c}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </Modal>

      {/* Passed the browser check — confirm the month, then upload. */}
      <Modal
        open={step.kind === 'confirm' || step.kind === 'uploading'}
        onClose={() => step.kind !== 'uploading' && close()}
        icon={icons.sheet}
        title="Upload invoice sheet"
        description="The sheet passed the column check."
        footer={
          step.kind === 'confirm' ? (
            <>
              <button type="button" onClick={close} className={buttonClasses({ variant: 'secondary' })}>
                Cancel
              </button>
              <button
                type="button"
                onClick={() => upload(step.file, step.month)}
                className={buttonClasses({ className: 'bg-orange-600! text-white! hover:bg-orange-700!' })}
              >
                {icons.upload}
                Upload
              </button>
            </>
          ) : (
            <button type="button" disabled className={buttonClasses({ className: 'bg-orange-600! text-white!' })}>
              Uploading…
            </button>
          )
        }
      >
        {(step.kind === 'confirm' || step.kind === 'uploading') && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3 rounded-xl border border-gray-200 px-4 py-3">
              <span className="text-success">{icons.check}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-gray-900 truncate m-0">{step.file.name}</p>
                <p className="text-xs text-gray-500 m-0 tabular-nums">
                  {formatBytes(step.file.size)}
                  {step.kind === 'confirm' && ` · ${step.rowCount.toLocaleString('en-IN')} data rows · all 25 columns correct`}
                </p>
              </div>
            </div>
            {step.kind === 'confirm' ? (
              <label className="block">
                <span className="block text-sm font-medium text-gray-700 mb-1.5">Month this sheet belongs to</span>
                <input
                  type="month"
                  value={step.month}
                  onChange={(e) => e.target.value && setStep({ ...step, month: e.target.value })}
                  className="h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
                />
                <span className="block text-xs text-gray-500 mt-1.5">
                  {step.detectedMonth === step.month
                    ? 'Detected from the “Calendar Month” column.'
                    : step.detectedMonth
                      ? `The “Calendar Month” column suggests ${monthLabel(step.detectedMonth)}.`
                      : 'Couldn’t detect a month from the sheet. Please check this is right.'}{' '}
                  {existingMonths.includes(step.month) &&
                    `${monthLabel(step.month)} already has a sheet. This upload becomes the active sheet for that month; the previous file stays in the month’s folder.`}
                </span>
              </label>
            ) : (
              <div>
                <div className="flex justify-between text-sm mb-1.5">
                  <span className="text-gray-700">{step.progress < 1 ? 'Uploading…' : 'Checking and saving on the server…'}</span>
                  <span className="tabular-nums text-gray-500">{Math.round(step.progress * 100)}%</span>
                </div>
                <ProgressBar value={step.progress} />
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={step.kind === 'done'}
        onClose={close}
        tone="success"
        icon={icons.check}
        title="Sheet uploaded"
        description={step.kind === 'done' && `${monthLabel(step.result.month)} · ${step.result.rowCount.toLocaleString('en-IN')} rows saved.`}
        footer={
          <button type="button" onClick={close} className={buttonClasses({ className: 'bg-orange-600! text-white! hover:bg-orange-700!' })}>
            Done
          </button>
        }
      >
        {step.kind === 'done' &&
          (step.result.warningCount === 0 ? (
            <p className="text-sm text-gray-700 m-0">No row-level problems found.</p>
          ) : (
            <div>
              <p className="text-sm text-gray-700 mt-0 mb-2">
                <strong className="text-warning">{step.result.warningCount} row warning{step.result.warningCount === 1 ? '' : 's'}</strong>. The rows were
                still saved; fix them in the sheet and re-upload if needed.
              </p>
              <ul className="m-0 p-0 list-none max-h-64 overflow-y-auto rounded-xl border border-gray-200 divide-y divide-gray-100 text-sm">
                {step.result.warnings.map((w, i) => (
                  <li key={i} className="px-3 py-2 flex gap-3">
                    <span className="text-gray-400 tabular-nums shrink-0">Row {w.row}</span>
                    <span className="text-gray-700">
                      {w.column && <strong className="font-medium">{w.column}: </strong>}
                      {w.message}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
      </Modal>

      <Modal
        open={step.kind === 'error'}
        onClose={close}
        tone="danger"
        icon={icons.alert}
        title="Upload failed"
        description={step.kind === 'error' && step.message}
        footer={
          <button type="button" onClick={pickFile} className={buttonClasses({ variant: 'secondary' })}>
            Try again
          </button>
        }
      />
    </>
  );
}
