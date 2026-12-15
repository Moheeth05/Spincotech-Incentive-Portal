'use client';

import type { ReactNode } from 'react';
import { Icon } from '@/components/dashboard/nav';
import { IN_PROGRESS_STATUSES, STATUS_LABELS, type UploadCategory, type UploadStatus, type UploadView } from '@/lib/upload-types';
import { formatINRShort } from '@/lib/format';

export const ic = {
  upload: <Icon size={18}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" /></Icon>,
  download: <Icon size={16}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /></Icon>,
  archive: <Icon size={16}><rect x="2" y="3" width="20" height="5" rx="1" /><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4" /></Icon>,
  archiveLg: <Icon size={22}><rect x="2" y="3" width="20" height="5" rx="1" /><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4" /></Icon>,
  trash: <Icon size={16}><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></Icon>,
  trashLg: <Icon size={22}><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></Icon>,
  info: <Icon size={16}><circle cx="12" cy="12" r="9" /><path d="M12 16v-4M12 8h.01" /></Icon>,
  infoLg: <Icon size={22}><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></Icon>,
  mail: <Icon size={22}><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></Icon>,
  check: <Icon size={14}><path d="M20 6 9 17l-5-5" /></Icon>,
  x: <Icon size={14}><path d="M18 6 6 18M6 6l12 12" /></Icon>,
  file: <Icon size={20}><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Z" /><path d="M14 3v5h5M8 13h8M8 17h8M12 11v8" /></Icon>,
  receipt: <Icon size={22}><path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 1 .7V2l-1 .7-3-2-3 2-3-2-3 2-3-2Z" /><path d="M8 7h8M8 11h8M8 15h5" /></Icon>,
  tag: <Icon size={22}><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" /><circle cx="7.5" cy="7.5" r="1.5" /></Icon>,
  people: <Icon size={22}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></Icon>,
  bank: <Icon size={22}><path d="M3 21h18M5 21V10M9 21V10M15 21V10M19 21V10M2 10l10-6 10 6" /></Icon>,
};

const STATUS_TONE: Record<UploadStatus, string> = {
  uploading: 'bg-orange-50 text-orange-700 border-orange-200',
  stored: 'bg-orange-50 text-orange-700 border-orange-200',
  validating: 'bg-orange-50 text-orange-700 border-orange-200',
  processing: 'bg-orange-50 text-orange-700 border-orange-200',
  reconciling: 'bg-orange-50 text-orange-700 border-orange-200',
  ready: 'bg-success-subtle text-success border-success/30',
  failed: 'bg-danger-subtle text-danger border-danger/30',
  awaitingSetup: 'bg-amber-50 text-warning border-amber-200',
  superseded: 'bg-gray-100 text-gray-600 border-gray-200',
  archived: 'bg-gray-100 text-gray-500 border-gray-200',
};

export function StatusPill({ status }: { status: UploadStatus }) {
  const busy = IN_PROGRESS_STATUSES.includes(status);
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${STATUS_TONE[status]}`}>
      <span className={`w-1.5 h-1.5 rounded-full bg-current ${busy ? 'animate-pulse' : ''}`} aria-hidden="true" />
      {STATUS_LABELS[status]}
    </span>
  );
}

export const CATEGORY_META: Record<UploadCategory, { title: string; short: string; tag: string; summary: string; icon: ReactNode; description: string; uses: string[] }> = {
  salesRegister: {
    tag: 'Monthly',
    summary: 'Invoice lines for one month: part, quantity, GROSS, Tax, NET VALUE.',
    title: 'Monthly Sales Register',
    short: 'Sales Register',
    icon: ic.receipt,
    description: 'The month’s invoice lines: invoice, part number, quantity, GROSS, Tax and NET VALUE. Every line is checked and stored for claims.',
    uses: ['Invoices & quantities', 'GROSS for discount check', '120-day start date'],
  },
  partMaster: {
    tag: 'Versioned',
    summary: 'Eligible parts and the fixed incentive amount per unit.',
    title: 'Part Number Master',
    short: 'Part Master',
    icon: ic.tag,
    description: 'Which parts are in the scheme and the fixed 2nd Salary Amount per unit. Each upload is a new version from its effective date; older versions are kept.',
    uses: ['Scheme eligibility', '2nd Salary Amount × qty', 'List price (9% rule)'],
  },
  arReport: {
    tag: 'Monthly',
    summary: 'SAP collections, to confirm each invoice was fully paid.',
    title: 'AR File',
    short: 'AR File',
    icon: ic.bank,
    description: 'SAP AR Collection Report, used to check that each invoice was fully paid (TDS counts, retention doesn’t) within 120 days.',
    uses: ['Full payment', 'TDS & retention', 'Payment-date cutoff (7th)'],
  },
  employeeMaster: {
    tag: 'Master list',
    summary: 'Employees, reporting managers and Zone to Location.',
    title: 'Employee Master',
    short: 'Employee Master',
    icon: ic.people,
    description: 'All employees with their code, designation, reporting manager and Zone / Region / Sub-Region / Branch / Location. Each upload replaces the current master; older ones are kept.',
    uses: ['Employee codes', 'Reporting chart', 'Region mapping'],
  },
};

/** "Records" column / card figure for an upload. */
export function recordsText(u: UploadView): string {
  const n = (k: string) => (typeof u.summary[k] === 'number' ? (u.summary[k] as number) : null);
  if (u.category === 'employeeMaster' && n('employees') != null) return `${n('employees')!.toLocaleString('en-IN')} employees`;
  if (u.category === 'partMaster' && n('parts') != null) return `${n('parts')!.toLocaleString('en-IN')} parts`;
  if (n('rows') != null) return `${n('rows')!.toLocaleString('en-IN')} rows`;
  return '—';
}

/** Period column: sales month, AR cutoff, or master version + effective date. */
export function periodText(u: UploadView): string {
  if (u.category === 'partMaster') return `v${u.version ?? '?'} · from ${formatDay(u.effectiveFrom)}`;
  if (u.category === 'employeeMaster') return `v${u.version ?? '?'}`;
  if (u.category === 'arReport' && u.period) return `${u.periodLabel} (cutoff ${cutoffLabel(u.period)})`;
  return u.periodLabel ?? '—';
}

export function formatDay(iso: string | null) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** AR cutoff for a month: the 7th of the following month. */
export function cutoffLabel(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 7).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function summaryRows(u: UploadView): [string, string][] {
  const s = u.summary;
  const n = (k: string) => (typeof s[k] === 'number' ? (s[k] as number).toLocaleString('en-IN') : null);
  const out: [string, string | null][] =
    u.category === 'salesRegister'
      ? [
          ['Rows', n('rows')],
          ['Invoices', n('invoices')],
          ['GROSS', typeof s.gross === 'number' ? formatINRShort(s.gross) : null],
          ['Tax', typeof s.tax === 'number' ? formatINRShort(s.tax) : null],
          ['NET VALUE', typeof s.netValue === 'number' ? formatINRShort(s.netValue) : null],
          ['Removed (negative NET VALUE)', n('negativeNetRemoved')],
          ['Duplicate rows', n('duplicateRows')],
          ['NET ≠ GROSS + Tax', n('netMismatch')],
          ['Invoices also in another month', n('invoicesInOtherMonths')],
          ['Parts not in Part Master', s.partsNotInMaster === null ? 'No Part Master yet' : n('partsNotInMaster')],
        ]
      : u.category === 'employeeMaster'
        ? [
            ['Rows read', n('rows')],
            ['Employees', n('employees')],
            ['Zones', n('zones')],
            ['Regions', n('regions')],
            ['Branches', n('branches')],
            ['Locations', n('locations')],
            ['With reporting manager', n('withManager')],
            ['Manager not found', n('unresolvedManagers')],
            ['Rows with errors', n('errors')],
          ]
      : u.category === 'partMaster'
        ? [
            ['Rows read', n('rows')],
            ['Parts', n('parts')],
            ['Eligible parts', n('eligibleParts')],
            ['Not eligible', n('ineligibleParts')],
            ['Blank amount (₹0)', n('blankAmountParts')],
            ['With list price', n('withListPrice')],
            ['Rows with errors', n('errors')],
          ]
        : [
            ['Data rows', n('rows')],
            ['Columns', n('columns')],
            ['Sheet', typeof s.sheet === 'string' ? s.sheet : null],
            ['Header row', n('headerRow')],
          ];
  return out.filter((r): r is [string, string] => r[1] != null);
}

export const fieldCls =
  'h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-colors';
