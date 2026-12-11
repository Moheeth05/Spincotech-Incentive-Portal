'use client';

import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import Modal, { ProgressBar } from '@/components/ui/Modal';
import { buttonClasses } from '@/components/ui/Button';
import { formatBytes } from '@/lib/format';
import { xhrUpload } from '@/lib/xhr-upload';
import type { PresignResponse } from '@/lib/invoice-types';
import { Icon } from '@/components/dashboard/nav';

type ItemStatus = 'queued' | 'uploading' | 'done' | 'failed' | 'rejected';

interface Item {
  name: string;
  size: number;
  invoice?: string;
  replaces?: boolean;
  status: ItemStatus;
  progress: number;
  message?: string;
}

const CONCURRENCY = 3;

const uploadIcon = (
  <Icon size={22}>
    <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Z" />
    <path d="M14 3v5h5M12 18v-6M9 15l3-3 3 3" />
  </Icon>
);

export interface DocumentUploadHandle {
  /** Opens the file picker. With an invoice, the chosen PDF replaces that invoice's document. */
  open: (invoice?: string) => void;
}

function friendlyPutError(status: number): string {
  if (status === 403) return 'Storage refused the upload (the link may have expired). Try again.';
  if (status === 0) return 'Blocked before reaching storage. The B2 bucket’s CORS rule may be missing for this site.';
  return `Storage returned HTTP ${status}.`;
}

/**
 * Multi-file PDF upload straight to B2 via presigned PUT URLs (10-minute expiry). The server only
 * signs files whose name matches a Customer Invoice in the selected month's sheet.
 */
const DocumentUpload = forwardRef<DocumentUploadHandle, { month: string; onUploaded: () => void }>(function DocumentUpload({ month, onUploaded }, ref) {
  const inputRef = useRef<HTMLInputElement>(null);
  const replaceFor = useRef<string | undefined>(undefined);
  const [items, setItems] = useState<Item[] | null>(null);
  const [phase, setPhase] = useState<'idle' | 'signing' | 'uploading' | 'finished'>('idle');
  const [error, setError] = useState('');

  useImperativeHandle(ref, () => ({
    open(invoice?: string) {
      replaceFor.current = invoice;
      if (inputRef.current) {
        inputRef.current.value = '';
        inputRef.current.multiple = !invoice;
        inputRef.current.click();
      }
    },
  }));

  const patch = (name: string, change: Partial<Item>) => setItems((list) => list && list.map((i) => (i.name === name ? { ...i, ...change } : i)));

  async function start(files: File[]) {
    const invoice = replaceFor.current;
    setError('');
    setPhase('signing');
    setItems(files.map((f) => ({ name: f.name, size: f.size, status: 'queued', progress: 0 })));

    let signed: PresignResponse;
    try {
      const res = await fetch('/api/documents/presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month, files: files.map((f) => ({ name: f.name, size: f.size, type: f.type, invoice })) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || `Could not prepare the upload (HTTP ${res.status}).`);
      signed = body as PresignResponse;
    } catch (e) {
      setError((e as Error).message);
      setPhase('finished');
      return;
    }

    const byName = new Map(files.map((f) => [f.name, f]));
    setItems((list) =>
      (list ?? []).map((i) => {
        const rejected = signed.rejected.find((r) => r.name === i.name);
        if (rejected) return { ...i, status: 'rejected', message: rejected.reason };
        const ok = signed.accepted.find((a) => a.name === i.name);
        return ok ? { ...i, invoice: ok.invoice, replaces: ok.replaces } : i;
      })
    );

    setPhase('uploading');
    const queue = [...signed.accepted];
    let uploadedAny = false;
    async function worker() {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const file = byName.get(next.name)!;
        patch(next.name, { status: 'uploading' });
        try {
          const res = await xhrUpload({
            url: next.url,
            method: 'PUT',
            body: file,
            headers: next.headers,
            onProgress: (p) => patch(next!.name, { progress: p }),
          });
          if (res.status >= 200 && res.status < 300) {
            uploadedAny = true;
            patch(next.name, { status: 'done', progress: 1 });
          } else {
            patch(next.name, { status: 'failed', message: friendlyPutError(res.status) });
          }
        } catch {
          patch(next.name, { status: 'failed', message: friendlyPutError(0) });
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    setPhase('finished');
    if (uploadedAny) onUploaded();
  }

  const close = () => {
    if (phase === 'uploading' || phase === 'signing') return;
    setItems(null);
    setPhase('idle');
  };

  const counts = items
    ? {
        done: items.filter((i) => i.status === 'done').length,
        rejected: items.filter((i) => i.status === 'rejected').length,
        failed: items.filter((i) => i.status === 'failed').length,
        total: items.length,
      }
    : null;

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) start(files);
        }}
      />
      <Modal
        open={items !== null}
        onClose={close}
        size="lg"
        icon={uploadIcon}
        title={replaceFor.current ? `Replace document for ${replaceFor.current}` : 'Upload invoice documents'}
        description={
          phase === 'signing'
            ? 'Matching file names to Customer Invoice numbers…'
            : phase === 'uploading'
              ? 'Uploading directly to secure storage…'
              : counts && !error
                ? `${counts.done} uploaded${counts.rejected ? ` · ${counts.rejected} rejected` : ''}${counts.failed ? ` · ${counts.failed} failed` : ''}`
                : undefined
        }
        footer={
          <>
            {phase === 'finished' && !replaceFor.current && (
              <button type="button" onClick={() => inputRef.current?.click()} className={buttonClasses({ variant: 'secondary' })}>
                Upload more
              </button>
            )}
            <button
              type="button"
              onClick={close}
              disabled={phase === 'uploading' || phase === 'signing'}
              className={buttonClasses({ className: 'bg-orange-600! text-white! hover:bg-orange-700!' })}
            >
              {phase === 'finished' ? 'Done' : 'Uploading…'}
            </button>
          </>
        }
      >
        {error && <p className="m-0 mb-3 rounded-xl border border-danger/30 bg-danger-subtle px-4 py-3 text-sm text-gray-800">{error}</p>}
        {items && (
          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-gray-100 rounded-xl border border-gray-200 max-h-[55vh] overflow-y-auto">
            {items.map((item) => (
              <li key={item.name} className="px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate m-0">{item.name}</p>
                    <p className="text-xs text-gray-500 m-0 tabular-nums">
                      {formatBytes(item.size)}
                      {item.invoice && ` · Invoice ${item.invoice}`}
                      {item.replaces && item.status !== 'rejected' && ' · replaces existing document'}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-medium ${
                      item.status === 'done'
                        ? 'text-success'
                        : item.status === 'rejected' || item.status === 'failed'
                          ? 'text-danger'
                          : 'text-gray-500'
                    }`}
                  >
                    {item.status === 'done'
                      ? 'Uploaded'
                      : item.status === 'rejected'
                        ? 'Rejected'
                        : item.status === 'failed'
                          ? 'Failed'
                          : item.status === 'uploading'
                            ? `${Math.round(item.progress * 100)}%`
                            : 'Waiting'}
                  </span>
                </div>
                {(item.status === 'uploading' || item.status === 'done') && (
                  <div className="mt-2">
                    <ProgressBar value={item.progress} tone={item.status === 'done' ? 'success' : 'accent'} />
                  </div>
                )}
                {item.message && <p className="text-xs text-danger mt-1.5 mb-0">{item.message}</p>}
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
});

export default DocumentUpload;
