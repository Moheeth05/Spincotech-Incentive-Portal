import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceViewer } from '@/lib/auth';
import { canManageInvoices } from '@/lib/roles';
import { errorResponse } from '@/lib/api-errors';
import { FILTER_COLUMNS, MONTH_KEY_RE, REQUIRED_COLUMNS, type FilterColumn } from '@/lib/excel-schema';
import { getMonthSheet, listMonths } from '@/lib/sales-data';
import { currentPartMasterKeys } from '@/lib/part-master-keys';
import { dataScopeFor, zoneKey } from '@/lib/data-scope';
import { getLocationIndex, locKey, type LocationField } from '@/lib/locations';
import { partKey } from '@/lib/uploads/context';
import { type InvoiceScope, type InvoiceKpis, type InvoicePageResponse, type InvoiceRowView } from '@/lib/invoice-types';

const col = (name: (typeof REQUIRED_COLUMNS)[number]) => REQUIRED_COLUMNS.indexOf(name);
const IDX = {
  invoice: col('Customer Invoice'),
  part: col('PART NUMBER'),
  zone: col('Zone'),
  net: col('NET VALUE'),
  gross: col('GROSS'),
  tax: col('Tax'),
};
const FILTER_IDX = Object.fromEntries(FILTER_COLUMNS.map((c) => [c, col(c)])) as Record<FilterColumn, number>;
const PAGE_SIZES = [25, 50, 100];
// Filters whose choices come from the Branch/Region/Zone master and match ignoring case and spacing.
const LOCATION_FILTERS: Partial<Record<FilterColumn, LocationField>> = { Zone: 'zone', SubRegion: 'subRegion', Branch: 'branch' };

const emptyKpis: InvoiceKpis = { netValue: 0, gross: 0, tax: 0, invoiceCount: 0, rowCount: 0 };
const emptyOptions = Object.fromEntries(FILTER_COLUMNS.map((c) => [c, []])) as unknown as Record<FilterColumn, string[]>;

// GET /api/invoices?month=YYYY-MM&page=1&pageSize=25&q=text&Zone=North&Branch=...&scope=matched|all
// Filtering, search and paging happen here so large sheets never have to be sent to the browser whole.
export async function GET(req: NextRequest) {
  try {
    const session = requireInvoiceViewer(req);
    const params = req.nextUrl.searchParams;
    const canManage = canManageInvoices(session.role);
    const scope: InvoiceScope = params.get('scope') === 'matched' ? 'matched' : 'all';
    const master = scope === 'matched' ? await currentPartMasterKeys() : null;
    const access = await dataScopeFor(session);
    const base = { scope, partMaster: master?.ref ?? null, unmatchedRows: 0, restriction: access.restriction, visibleRows: 0 };

    const months = await listMonths();
    const requested = params.get('month');
    const pointer = (requested && MONTH_KEY_RE.test(requested) ? months.find((m) => m.month === requested) : months[0]) ?? null;
    if (!pointer) {
      const body: InvoicePageResponse = { ...base, month: null, rows: [], total: 0, page: 1, pageSize: 25, kpis: emptyKpis, filterOptions: emptyOptions, warnings: [], canManage };
      return NextResponse.json(body);
    }

    const sheet = await getMonthSheet(pointer);

    // Matched scope: only rows whose PART NUMBER is in the current Part Number Master (none if no master yet).
    // Sales users: only rows of their own zone, before anything else is counted or listed.
    const inScope: number[] = [];
    let visibleRows = 0;
    for (let i = 0; i < sheet.rows.length; i++) {
      const row = sheet.rows[i];
      if (access.zones && !access.zones.has(zoneKey(row[IDX.zone]))) continue;
      visibleRows++;
      if (scope === 'all' || (master && master.keys.has(partKey(row[IDX.part])))) inScope.push(i);
    }
    const unmatchedRows = visibleRows - inScope.length;

    // Filter options come from the whole month, so choosing one filter doesn't hide the others' choices.
    // Zone → Sub-Region → Branch choices come from the location master, in its order, each narrowed
    // by the level above (and by the user's own zone). Values in the sheet that aren't in the master
    // are still offered, after the master's.
    const locations = await getLocationIndex();
    const pickedZone = locKey(params.get('Zone'));
    const pickedSub = locKey(params.get('SubRegion'));
    const masterRows = locations.rows.filter((r) => !access.zones || access.zones.has(zoneKey(r.zone)));
    const masterChoices: Record<LocationField, string[]> = {
      zone: [...new Set(masterRows.map((r) => r.zone))],
      region: [],
      subRegion: [...new Set(masterRows.filter((r) => !pickedZone || r.zoneKey === pickedZone).map((r) => r.subRegion))],
      branch: [
        ...new Set(
          masterRows.filter((r) => (!pickedZone || r.zoneKey === pickedZone) && (!pickedSub || r.subRegionKey === pickedSub)).map((r) => r.branch)
        ),
      ],
    };

    const filterOptions = Object.fromEntries(
      FILTER_COLUMNS.map((c) => {
        const field = LOCATION_FILTERS[c];
        const values = new Set<string>();
        for (const i of inScope) {
          const v = sheet.rows[i][FILTER_IDX[c]];
          if (v == null || v === '') continue;
          // Location values the master knows are offered through the master list instead.
          if (field && locations.canonical[field].has(locKey(v))) continue;
          values.add(String(v));
        }
        const fromSheet = [...values].sort((a, b) => a.localeCompare(b, 'en-IN', { numeric: true }));
        return [c, field ? [...masterChoices[field], ...fromSheet] : fromSheet];
      })
    ) as Record<FilterColumn, string[]>;

    const activeFilters = FILTER_COLUMNS.map((c) => [FILTER_IDX[c], params.get(c), !!LOCATION_FILTERS[c]] as const).filter(([, v]) => v);
    const q = (params.get('q') ?? '').trim().toLowerCase();

    const warnedRows = new Set(sheet.warnings.map((w) => w.row));

    const matched: number[] = [];
    for (const i of inScope) {
      const row = sheet.rows[i];
      if (activeFilters.some(([idx, v, loose]) => (loose ? locKey(row[idx]) !== locKey(v) : String(row[idx] ?? '') !== v))) continue;
      if (q && !sheet.search[i].includes(q)) continue;
      matched.push(i);
    }

    // KPIs follow the active filters.
    const kpis: InvoiceKpis = { ...emptyKpis, rowCount: matched.length };
    const invoices = new Set<string>();
    for (const i of matched) {
      const row = sheet.rows[i];
      kpis.netValue += typeof row[IDX.net] === 'number' ? (row[IDX.net] as number) : 0;
      kpis.gross += typeof row[IDX.gross] === 'number' ? (row[IDX.gross] as number) : 0;
      kpis.tax += typeof row[IDX.tax] === 'number' ? (row[IDX.tax] as number) : 0;
      if (row[IDX.invoice]) invoices.add(String(row[IDX.invoice]));
    }
    kpis.invoiceCount = invoices.size;

    const pageSize = PAGE_SIZES.includes(Number(params.get('pageSize'))) ? Number(params.get('pageSize')) : 25;
    const pageCount = Math.max(1, Math.ceil(matched.length / pageSize));
    const page = Math.min(Math.max(1, Number(params.get('page')) || 1), pageCount);
    const rows: InvoiceRowView[] = matched.slice((page - 1) * pageSize, page * pageSize).map((i) => ({
      rowNumber: sheet.rowNumbers[i],
      cells: sheet.rows[i],
      hasWarning: warnedRows.has(sheet.rowNumbers[i]),
    }));

    const body: InvoicePageResponse = {
      ...base,
      unmatchedRows,
      visibleRows,
      month: pointer,
      rows,
      total: matched.length,
      page,
      pageSize,
      kpis,
      filterOptions,
      // Row warnings cover the whole file (every zone): only for users who see everything.
      warnings: access.zones ? [] : sheet.warnings.slice(0, 500),
      canManage,
    };
    return NextResponse.json(body);
  } catch (err) {
    return errorResponse(err);
  }
}
