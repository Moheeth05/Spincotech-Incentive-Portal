'use client';

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import PageHeader, { PageContainer } from '@/components/dashboard/PageHeader';
import { Icon, icons } from '@/components/dashboard/nav';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonBlock } from '@/components/ui/Skeleton';
import { buttonClasses } from '@/components/ui/Button';
import { formatDMY, formatINR } from '@/lib/format';
import type { ClaimsResponse, ClaimView, OpenLine, OpenLinesResponse } from '@/lib/claims/types';
import SubmitClaimModal from './SubmitClaimModal';

type Tab = 'open' | 'claimed';
const PAGE_SIZE = 25;

const th = 'sticky top-0 z-10 bg-gray-50 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 border-b border-gray-200 whitespace-nowrap';
const td = 'px-3 py-2 border-t border-gray-100 whitespace-nowrap';

/** Salesperson claims: Open to Claim (eligible lines with units left) and Claimed (with status). */
export default function ClaimsCenter() {
  const [tab, setTab] = useState<Tab>('open');
  const [open, setOpen] = useState<OpenLinesResponse | null>(null);
  const [claimed, setClaimed] = useState<ClaimsResponse | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [claiming, setClaiming] = useState<OpenLine | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, c] = await Promise.all([fetch('/api/claims/open', { cache: 'no-store' }), fetch('/api/claims', { cache: 'no-store' })]);
      const [ob, cb] = await Promise.all([o.json().catch(() => ({})), c.json().catch(() => ({}))]);
      if (!o.ok) throw new Error(ob.message || 'Could not load Open to Claim.');
      if (!c.ok) throw new Error(cb.message || 'Could not load your claims.');
      setOpen(ob as OpenLinesResponse);
      setClaimed(cb as ClaimsResponse);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    // Initial data sync from the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(t);
  }, [notice]);

  const q = query.trim().toLowerCase();
  const openRows = useMemo(
    () => (open?.lines ?? []).filter((l) => !q || `${l.customerInvoice} ${l.partNumber} ${l.productDescription ?? ''} ${l.account ?? ''}`.toLowerCase().includes(q)),
    [open, q]
  );
  const claimedRows = useMemo(
    () =>
      (claimed?.claims ?? []).filter(
        (c) => !q || `${c.customerInvoice} ${c.partNumber} ${c.productDescription ?? ''} ${c.account ?? ''} ${c.claimant.name} ${c.claimant.employeeCode}`.toLowerCase().includes(q)
      ),
    [claimed, q]
  );
  const rows = tab === 'open' ? openRows : claimedRows;
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);

  const kpis: [string, string, string?][] = [
    ['Invoice lines open', (open?.summary.lines ?? 0).toLocaleString('en-IN'), `${(open?.summary.units ?? 0).toLocaleString('en-IN')} units available`],
    ['Incentive open to claim', formatINR(open?.summary.incentive ?? 0)],
    ['My claims', (claimed?.summary.mine ?? 0).toLocaleString('en-IN'), `${(claimed?.summary.claims ?? 0).toLocaleString('en-IN')} on my zone’s invoices`],
    ['My claimed incentive', formatINR(claimed?.summary.myIncentive ?? 0), 'Excludes rejected claims'],
  ];

  return (
    <PageContainer wide>
      <PageHeader
        compact
        title="My Claims"
        description={
          open?.employee ? (
            <>
              {open.employee.name} · Employee Code <strong className="text-gray-700">{open.employee.code}</strong>
              {open.employee.zone && <> · Zone {open.employee.zone}</>}
              {open.employee.region && <> · Region {open.employee.region}</>}
            </>
          ) : (
            'Claim the 2nd Salary incentive on your zone’s eligible invoices.'
          )
        }
      />

      {notice && (
        <div role="status" className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-success/30 bg-success-subtle px-4 py-3 text-sm text-gray-800 animate-fade-in">
          <span className="inline-flex items-center gap-2">
            <Icon size={18} className="text-success">
              <path d="M20 6 9 17l-5-5" />
            </Icon>
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="bg-transparent border-0 p-0 text-[13px] text-gray-500 cursor-pointer hover:text-gray-900">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger-subtle px-4 py-3 text-sm text-gray-800">
          <span>{error}</span>
          <button type="button" onClick={load} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            Retry
          </button>
        </div>
      )}

      {open?.blocked && <div className="mb-3 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-gray-800">{open.blocked}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        {!open || !claimed
          ? Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton h-[84px] rounded-xl" />)
          : kpis.map(([label, value, sub], i) => (
              <div key={label} style={{ '--delay': `${i * 40}ms` } as CSSProperties} className="animate-rise rounded-xl border border-gray-200 bg-white shadow-card px-3.5 py-3 min-w-0">
                <p className="m-0 text-[13px] text-gray-500 truncate">{label}</p>
                <p className="m-0 mt-1 text-xl font-semibold text-gray-900 tabular-nums truncate">{value}</p>
                {sub && <p className="m-0 mt-0.5 text-xs text-gray-500 truncate">{sub}</p>}
              </div>
            ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="inline-flex rounded-xl border border-gray-200 p-1 bg-gray-100" role="tablist" aria-label="Claims">
          {(
            [
              ['open', 'Open to Claim', open?.lines.length],
              ['claimed', 'Claimed', claimed?.claims.length],
            ] as const
          ).map(([v, label, n]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={tab === v}
              onClick={() => {
                setTab(v);
                setPage(1);
              }}
              className={`inline-flex items-center gap-2 h-9 px-3 rounded-lg text-sm font-medium border-0 cursor-pointer transition-colors ${
                tab === v ? 'bg-white text-orange-700 shadow-card ring-1 ring-inset ring-orange-200' : 'bg-transparent text-gray-600 hover:text-gray-900'
              }`}
            >
              {label}
              <span className={`text-xs tabular-nums ${tab === v ? 'text-orange-500' : 'text-gray-400'}`}>{n == null ? '–' : n.toLocaleString('en-IN')}</span>
            </button>
          ))}
        </div>
        <label className="relative w-full sm:w-80">
          <span className="sr-only">Search</span>
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">{icons.search}</span>
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search invoice, part, customer…"
            className="h-9 w-full rounded-lg border border-gray-200 bg-white pl-10 pr-3 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
          />
        </label>
      </div>

      {!open || !claimed ? (
        <div className="rounded-xl border border-gray-200 bg-white p-4 flex flex-col gap-3 shadow-card">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-7 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          title={q ? 'Nothing matches' : tab === 'open' ? 'Nothing open to claim' : 'No claims yet'}
          description={
            q
              ? 'Try a different search.'
              : tab === 'open'
                ? 'Eligible invoices of your zone with units left to claim will appear here.'
                : 'Claims on your zone’s invoices will appear here once submitted.'
          }
        />
      ) : (
        <div className="rounded-xl border border-gray-200 bg-white shadow-card overflow-hidden">
          <div className="overflow-auto max-h-[calc(100vh-16rem)] min-h-[280px]">
            {tab === 'open' ? (
              <OpenTable rows={openRows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)} onClaim={setClaiming} />
            ) : (
              <ClaimedTable rows={claimedRows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)} />
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 border-t border-gray-200 text-[13px] text-gray-500">
            <span className="tabular-nums">
              {((current - 1) * PAGE_SIZE + 1).toLocaleString('en-IN')}–{Math.min(current * PAGE_SIZE, rows.length).toLocaleString('en-IN')} of {rows.length.toLocaleString('en-IN')}
            </span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setPage(current - 1)} disabled={current <= 1} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                Previous
              </button>
              <span className="tabular-nums">
                {current} / {pageCount}
              </span>
              <button type="button" onClick={() => setPage(current + 1)} disabled={current >= pageCount} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {claiming && open?.employee && (
        <SubmitClaimModal
          line={claiming}
          employee={open.employee}
          onClose={() => setClaiming(null)}
          onSubmitted={async (claim) => {
            setClaiming(null);
            await load();
            setNotice(
              `Claim submitted: ${claim.quantity} unit${claim.quantity === 1 ? '' : 's'} on invoice ${claim.customerInvoice} for ${formatINR(claim.totalIncentive)}. It is now with ${claim.pendingWith ?? 'Accounts'} for verification.`
            );
          }}
        />
      )}
    </PageContainer>
  );
}

function OpenTable({ rows, onClaim }: { rows: OpenLine[]; onClaim: (l: OpenLine) => void }) {
  return (
    <table className="w-max min-w-full border-separate border-spacing-0 text-[13px]">
      <thead>
        <tr>
          <th className={th}>Customer Invoice</th>
          <th className={th}>Invoice Date</th>
          <th className={th}>Part Number</th>
          <th className={th}>Product Description</th>
          <th className={th}>Account</th>
          <th className={`${th} text-right`}>Qty</th>
          <th className={`${th} text-right`}>Claimed</th>
          <th className={`${th} text-right`}>Available</th>
          <th className={`${th} text-right`}>2nd Salary / unit</th>
          <th className={`${th} text-right`}>Open incentive</th>
          <th className={`${th} sticky right-0 z-20 border-l`}>
            <span className="sr-only">Action</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((l, i) => {
          const bg = i % 2 ? 'bg-gray-50' : 'bg-white';
          return (
            <tr key={l.lineId} className="group">
              <td className={`${td} ${bg} font-semibold text-gray-900`}>{l.customerInvoice}</td>
              <td className={`${td} ${bg} tabular-nums text-gray-700`}>{formatDMY(l.invoiceDate)}</td>
              <td className={`${td} ${bg} tabular-nums text-gray-700`}>{l.partNumber}</td>
              <td className={`${td} ${bg} text-gray-700 max-w-[260px] truncate`} title={l.productDescription ?? undefined}>
                {l.productDescription ?? '—'}
              </td>
              <td className={`${td} ${bg} text-gray-700 max-w-[220px] truncate`} title={l.account ?? undefined}>
                {l.account ?? '—'}
              </td>
              <td className={`${td} ${bg} text-right tabular-nums text-gray-700`}>{l.invoiceQuantity}</td>
              <td className={`${td} ${bg} text-right tabular-nums text-gray-500`}>{l.claimedQuantity}</td>
              <td className={`${td} ${bg} text-right tabular-nums font-semibold text-gray-900`}>{l.availableQuantity}</td>
              <td className={`${td} ${bg} text-right tabular-nums text-gray-700`}>{formatINR(l.incentivePerUnit)}</td>
              <td className={`${td} ${bg} text-right tabular-nums font-semibold text-gray-900`}>{formatINR(l.incentivePerUnit * l.availableQuantity)}</td>
              <td className={`${td} ${bg} sticky right-0 border-l border-l-gray-200 py-1.5`}>
                <button
                  type="button"
                  onClick={() => onClaim(l)}
                  disabled={l.availableQuantity <= 0}
                  className={buttonClasses({ size: 'sm', className: 'bg-orange-600! text-white! hover:bg-orange-700!' })}
                  aria-label={`Claim invoice ${l.customerInvoice}, part ${l.partNumber}`}
                >
                  Claim
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const STATUS_TONE: Record<string, string> = {
  paid: 'bg-success-subtle text-success',
  rejected: 'bg-danger-subtle text-danger',
};

function ClaimedTable({ rows }: { rows: ClaimView[] }) {
  return (
    <table className="w-max min-w-full border-separate border-spacing-0 text-[13px]">
      <thead>
        <tr>
          <th className={th}>Customer Invoice</th>
          <th className={th}>Part Number</th>
          <th className={th}>Account</th>
          <th className={th}>Claimed by</th>
          <th className={`${th} text-right`}>Qty</th>
          <th className={`${th} text-right`}>Incentive</th>
          <th className={th}>Payment received (declared)</th>
          <th className={th}>Submitted</th>
          <th className={th}>Status</th>
          <th className={th}>Pending with</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((c, i) => {
          const bg = c.byOther ? 'bg-orange-50/60' : i % 2 ? 'bg-gray-50' : 'bg-white';
          return (
            <tr key={c.id}>
              <td className={`${td} ${bg} font-semibold text-gray-900`}>{c.customerInvoice}</td>
              <td className={`${td} ${bg} tabular-nums text-gray-700`} title={c.productDescription ?? undefined}>
                {c.partNumber}
              </td>
              <td className={`${td} ${bg} text-gray-700 max-w-[220px] truncate`} title={c.account ?? undefined}>
                {c.account ?? '—'}
              </td>
              <td className={`${td} ${bg}`}>
                <span className="text-gray-900">{c.claimant.name}</span> <span className="text-gray-400">· {c.claimant.employeeCode}</span>
                {c.byOther && <Tag>Another salesperson</Tag>}
              </td>
              <td className={`${td} ${bg} text-right tabular-nums text-gray-900`}>{c.quantity}</td>
              <td className={`${td} ${bg} text-right tabular-nums font-semibold text-gray-900`}>{formatINR(c.totalIncentive)}</td>
              <td className={`${td} ${bg} tabular-nums text-gray-700`}>{formatDMY(c.paymentReceiptDate)}</td>
              <td className={`${td} ${bg} tabular-nums text-gray-700`}>
                {new Date(c.submittedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </td>
              <td className={`${td} ${bg}`}>
                <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[c.status] ?? 'bg-orange-50 text-orange-700'}`}>{c.statusLabel}</span>
              </td>
              <td className={`${td} ${bg} text-gray-700`}>{c.pendingWith ?? '—'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Tag({ children }: { children: ReactNode }) {
  return <span className="ml-2 inline-flex rounded-full border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-[11px] font-medium text-orange-700">{children}</span>;
}
