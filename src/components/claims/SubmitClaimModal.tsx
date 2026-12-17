'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Modal from '@/components/ui/Modal';
import { buttonClasses } from '@/components/ui/Button';
import { Icon } from '@/components/dashboard/nav';
import { formatDMY, formatINR } from '@/lib/format';
import { incentiveFor, paymentDateProblem, quantityProblem, todayIST } from '@/lib/claims/rules';
import type { ClaimEmployee, ClaimView, OpenLine, SubmitClaimBody } from '@/lib/claims/types';

/**
 * Submit Claim: invoice details on the left (read-only), the claim form and incentive on the right.
 * The checks here only guide the salesperson; the server repeats every one of them and decides.
 */
export default function SubmitClaimModal({
  line,
  employee,
  onClose,
  onSubmitted,
}: {
  line: OpenLine;
  employee: ClaimEmployee;
  onClose: () => void;
  onSubmitted: (claim: ClaimView) => void;
}) {
  const today = todayIST();
  const fixedDate = line.paymentReceiptDate; // set by an earlier claim on this line: read-only
  const [quantity, setQuantity] = useState(Math.min(1, line.availableQuantity));
  const [paymentDate, setPaymentDate] = useState(fixedDate ?? '');
  const [notClaimedEarlier, setNotClaimedEarlier] = useState(false);
  const [informationTrue, setInformationTrue] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // One id per opened form: a double click or a retry can't save the claim twice.
  const [requestId] = useState(() => crypto.randomUUID());

  const qtyError = quantityProblem(quantity, line.availableQuantity);
  const dateError = paymentDate ? paymentDateProblem(paymentDate, line.invoiceDate, today) : null;
  const total = qtyError ? 0 : incentiveFor(line.incentivePerUnit, quantity);
  const canSubmit = !busy && !qtyError && !!paymentDate && !dateError && notClaimedEarlier && informationTrue;

  const setQty = (n: number) => setQuantity(Math.max(1, Math.min(line.availableQuantity, Math.floor(n) || 0)));

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError('');
    try {
      const body: SubmitClaimBody = {
        lineId: line.lineId,
        employeeCode: employee.code,
        quantity,
        paymentReceiptDate: paymentDate,
        declarations: { notClaimedEarlier, informationTrue },
        requestId,
      };
      const res = await fetch('/api/claims', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `The claim was not submitted (HTTP ${res.status}).`);
      onSubmitted(data as ClaimView);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const details = useMemo<[string, ReactNode][]>(
    () => [
      ['Customer Invoice', <strong key="i" className="text-gray-900">{line.customerInvoice}</strong>],
      ['Invoice Date', formatDMY(line.invoiceDate)],
      ['Part Number', line.partNumber],
      ['Product Description', line.productDescription ?? '—'],
      ['SAC Code', line.sacCode ?? '—'],
      ['Account / Customer', line.account ?? '—'],
      ['Region', [line.region, line.zone && `Zone ${line.zone}`].filter(Boolean).join(' · ') || '—'],
      ['Invoice Quantity', line.invoiceQuantity],
      ['Gross', formatINR(line.gross)],
      ['Tax', formatINR(line.tax)],
      ['Net Value', formatINR(line.netValue)],
      ['2nd Salary Amount / unit', <strong key="a" className="text-gray-900">{formatINR(line.incentivePerUnit)}</strong>],
    ],
    [line]
  );

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      size="xl"
      icon={
        <Icon>
          <path d="M9 11l3 3 8-8" />
          <path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" />
        </Icon>
      }
      title="Submit Claim"
      description={`Invoice ${line.customerInvoice} · Part ${line.partNumber}`}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={buttonClasses({ variant: 'secondary' })}>
            Cancel
          </button>
          <button type="button" onClick={submit} disabled={!canSubmit} className={buttonClasses({ className: 'bg-orange-600! text-white! hover:bg-orange-700!' })}>
            {busy ? 'Submitting…' : 'Submit Claim'}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-[1fr_1.1fr] gap-5">
        {/* Left: invoice details, read-only */}
        <section aria-label="Invoice details" className="rounded-xl border border-gray-200 bg-gray-50/60 p-4">
          <h3 className="m-0! mb-3! text-[11px]! font-semibold uppercase tracking-wider text-gray-500!">Invoice details</h3>
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">
            {details.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-gray-500">{k}</dt>
                <dd className="m-0 text-gray-800 text-right tabular-nums break-words">{v}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Right: claim form */}
        <section aria-label="Claim details" className="flex flex-col gap-4">
          <Field label="Employee Code" hint="From your employee profile. Claims are always made under your own code.">
            <input value={employee.code} readOnly aria-readonly className={`${inputCls} bg-gray-50 text-gray-700 cursor-not-allowed`} />
          </Field>

          <div className="grid grid-cols-3 gap-2 text-center">
            {(
              [
                ['Total quantity', line.invoiceQuantity],
                ['Already claimed', line.claimedQuantity],
                ['Available', line.availableQuantity],
              ] as const
            ).map(([k, v], i) => (
              <div key={k} className={`rounded-lg border px-2 py-2 ${i === 2 ? 'border-orange-200 bg-orange-50' : 'border-gray-200'}`}>
                <p className="m-0 text-[11px] text-gray-500">{k}</p>
                <p className="m-0 text-lg font-semibold tabular-nums text-gray-900">{v}</p>
              </div>
            ))}
          </div>

          <Field label="Quantity claiming" error={qtyError}>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setQty(quantity - 1)} disabled={quantity <= 1} className={stepCls} aria-label="Decrease quantity">
                −
              </button>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={line.availableQuantity}
                step={1}
                value={quantity}
                onChange={(e) => setQty(Number(e.target.value))}
                className={`${inputCls} w-24 text-center tabular-nums`}
                aria-label="Quantity claiming"
              />
              <button type="button" onClick={() => setQty(quantity + 1)} disabled={quantity >= line.availableQuantity} className={stepCls} aria-label="Increase quantity">
                +
              </button>
              <span className="text-xs text-gray-500">of {line.availableQuantity} available</span>
            </div>
          </Field>

          <Field
            label="Full Payment Receipt Date"
            required
            error={dateError}
            hint={
              fixedDate
                ? 'Set by the first claim on this invoice line, so it can’t be changed.'
                : 'The date the full invoice amount was received. Today or earlier.'
            }
          >
            <input
              type="date"
              value={paymentDate}
              max={today}
              readOnly={!!fixedDate}
              onChange={(e) => !fixedDate && setPaymentDate(e.target.value)}
              className={`${inputCls} w-48 ${fixedDate ? 'bg-gray-50 text-gray-700 cursor-not-allowed' : ''}`}
              required
            />
          </Field>

          <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3">
            <p className="m-0 text-[13px] text-gray-600 tabular-nums">
              {formatINR(line.incentivePerUnit)} × {qtyError ? '—' : quantity} unit{quantity === 1 ? '' : 's'}
            </p>
            <p className="m-0 mt-0.5 flex items-baseline justify-between gap-3">
              <span className="text-sm font-medium text-gray-700">Total incentive</span>
              <span className="text-2xl font-semibold tabular-nums text-gray-900">{formatINR(total)}</span>
            </p>
          </div>

          <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
            <legend className="sr-only">Declarations</legend>
            <Check checked={notClaimedEarlier} onChange={setNotClaimedEarlier}>
              I confirm that the quantity claimed is from the above invoice and has not been claimed by me earlier.
            </Check>
            <Check checked={informationTrue} onChange={setInformationTrue}>
              I declare that the information provided is true and correct, and I accept responsibility for this claim.
            </Check>
          </fieldset>

          {error && (
            <p role="alert" className="m-0 rounded-lg border border-danger/30 bg-danger-subtle px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
        </section>
      </div>
    </Modal>
  );
}

const inputCls =
  'h-10 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-colors';
const stepCls =
  'inline-flex items-center justify-center w-10 h-10 rounded-lg border border-gray-200 bg-white text-lg text-gray-700 cursor-pointer hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed';

function Field({ label, hint, error, required, children }: { label: string; hint?: string; error?: string | null; required?: boolean; children: ReactNode }) {
  return (
    <div>
      <p className="m-0 mb-1.5 text-[13px] font-medium text-gray-700">
        {label}
        {required && <span className="text-danger"> *</span>}
      </p>
      {children}
      {error ? <p className="m-0 mt-1 text-xs text-danger">{error}</p> : hint && <p className="m-0 mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex items-start gap-2.5 rounded-lg border border-gray-200 px-3 py-2.5 text-[13px] text-gray-700 cursor-pointer hover:bg-gray-50">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 accent-orange-600 cursor-pointer shrink-0" required />
      <span>
        {children} <span className="text-danger">*</span>
      </span>
    </label>
  );
}
