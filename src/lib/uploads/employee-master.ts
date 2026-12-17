import 'server-only';
import type { UploadIssue } from '@/lib/upload-types';
import EmployeeRecord from '@/models/EmployeeRecord';
import { MAX_STORED_ISSUES, ProcessingFailure, type ProcessContext, type ProcessResult } from './context';
import { getLocationIndex, LocationCleaner } from '@/lib/locations';
import { isXlsx, normalizeHeader, readTable } from './table';

// Employee Master: columns are found by name (case, spaces and punctuation ignored).
// Required: Employee Code and Employee Name. Everything else is optional; unknown columns are kept.
type Field = 'code' | 'name' | 'designation' | 'role' | 'email' | 'mobile' | 'zone' | 'region' | 'subRegion' | 'branch' | 'location' | 'manager' | 'status';

const MATCHERS: Record<Field, (h: string) => boolean> = {
  code: (h) => ['employeecode', 'empcode', 'employeeid', 'empid', 'employeeno', 'empno', 'staffcode', 'employeenumber'].includes(h),
  name: (h) => ['employeename', 'empname', 'name', 'fullname', 'staffname'].includes(h),
  designation: (h) => ['designation', 'jobtitle', 'title', 'position'].includes(h),
  role: (h) => ['role', 'portalrole', 'userrole'].includes(h),
  email: (h) => ['email', 'emailid', 'mailid', 'officialemail', 'emailaddress', 'officialemailid'].includes(h),
  mobile: (h) => ['mobile', 'mobileno', 'mobilenumber', 'phone', 'phoneno', 'contactno', 'contactnumber'].includes(h),
  zone: (h) => h === 'zone' || h === 'zonename',
  region: (h) => h === 'region' || h === 'regionname',
  subRegion: (h) => h === 'subregion' || h === 'subregionname',
  branch: (h) => h === 'branch' || h === 'branchname',
  location: (h) => ['location', 'city', 'hq', 'headquarters', 'baselocation', 'worklocation'].includes(h),
  manager: (h) =>
    ['reportingmanagercode', 'reportingmanager', 'reportingto', 'reportingtocode', 'reportsto', 'managercode', 'manager', 'reportingmanagerempcode', 'supervisorcode', 'supervisor', 'reportingmanagerid'].includes(h),
  status: (h) => ['status', 'employeestatus', 'empstatus', 'active'].includes(h),
};

const OPTIONAL_HINTS: [Field, string][] = [
  ['zone', 'Zone'],
  ['region', 'Region'],
  ['subRegion', 'Sub-Region'],
  ['branch', 'Branch'],
  ['location', 'Location'],
  ['manager', 'Reporting Manager'],
];

export const codeKey = (v: string) => v.trim().toUpperCase();

export async function processEmployeeMaster(ctx: ProcessContext): Promise<ProcessResult> {
  const { upload, bytes } = ctx;
  await ctx.setStatus('validating');
  if (!isXlsx(upload.fileName, bytes)) throw new ProcessingFailure('This is not a valid .xlsx workbook. Save the file as Excel Workbook (.xlsx).');

  let table;
  try {
    table = readTable(bytes, (cells) => cells.some(MATCHERS.code) && cells.some(MATCHERS.name));
  } catch {
    throw new ProcessingFailure('The workbook could not be read. It may be corrupted or password-protected.');
  }
  if (!table || table.headers.length === 0) {
    throw new ProcessingFailure('Required columns not found. The first sheet needs an “Employee Code” column and an “Employee Name” column.', {
      issues: [{ level: 'error', message: 'No header row with both “Employee Code” and “Employee Name” was found in the first 30 rows of the first sheet.' }],
    });
  }
  if (table.rows.length === 0) throw new ProcessingFailure('The sheet has a header row but no employees below it.');

  const norm = table.headers.map(normalizeHeader);
  const col = Object.fromEntries((Object.keys(MATCHERS) as Field[]).map((f) => [f, norm.findIndex(MATCHERS[f])])) as Record<Field, number>;
  const used = new Set(Object.values(col).filter((i) => i >= 0));
  const fileIssues: UploadIssue[] = OPTIONAL_HINTS.filter(([f]) => col[f] < 0).map(([, label]) => ({
    level: 'warning',
    message: `No “${label}” column found${label === 'Reporting Manager' ? ', so the reporting chart can’t be drawn' : ''}.`,
  }));

  await ctx.setStatus('processing');
  const errors: UploadIssue[] = [];
  const warnings: UploadIssue[] = [];
  const byCode = new Map<string, Record<string, unknown>>();
  const text = (r: { text: string[] }, f: Field) => (col[f] >= 0 ? r.text[col[f]] || null : null);

  // Location names → the Branch/Region/Zone master's spelling. Location is matched against branch names.
  const locations = new LocationCleaner(await getLocationIndex());

  for (const r of table.rows) {
    const code = text(r, 'code');
    const name = text(r, 'name');
    if (!code) {
      warnings.push({ level: 'warning', row: r.row, message: 'Row has no employee code and was skipped' });
      continue;
    }
    if (!name) {
      errors.push({ level: 'error', row: r.row, message: `Employee ${code} has no name` });
      continue;
    }
    const key = codeKey(code);
    const record = {
      uploadId: upload._id,
      rowNumber: r.row,
      employeeCode: code,
      codeKey: key,
      name,
      designation: text(r, 'designation'),
      role: text(r, 'role'),
      email: text(r, 'email')?.toLowerCase() ?? null,
      mobile: text(r, 'mobile'),
      zone: locations.clean('zone', text(r, 'zone'), 'Zone'),
      region: locations.clean('region', text(r, 'region'), 'Region'),
      subRegion: locations.clean('subRegion', text(r, 'subRegion'), 'Sub-Region'),
      branch: locations.clean('branch', text(r, 'branch'), 'Branch'),
      location: locations.clean('branch', text(r, 'location'), 'Location'),
      status: text(r, 'status'),
      reportingManagerRaw: text(r, 'manager'),
      reportingManagerCode: null as string | null,
      extra: Object.fromEntries(table.headers.map((h, i) => [h, r.text[i]]).filter(([h, v], i) => !used.has(i) && h && v)),
    };
    const previous = byCode.get(key);
    if (previous) {
      const same = (['name', 'zone', 'region', 'subRegion', 'branch', 'location', 'reportingManagerRaw'] as const).every((k) => previous[k] === record[k]);
      if (same) warnings.push({ level: 'warning', row: r.row, message: `${code} is listed again (same as row ${previous.rowNumber}); the duplicate was ignored` });
      else errors.push({ level: 'error', row: r.row, message: `${code} is listed again (first on row ${previous.rowNumber}) with different details` });
      continue;
    }
    byCode.set(key, record);
  }

  // A code that appears twice with different details is ambiguous: the whole snapshot is rejected.
  if (errors.length) {
    throw new ProcessingFailure(`${errors.length} row${errors.length === 1 ? '' : 's'} must be fixed before this Employee Master can be used.`, {
      issues: [...errors, ...fileIssues, ...warnings].slice(0, MAX_STORED_ISSUES),
      summary: { rows: table.rows.length, errors: errors.length },
    });
  }
  if (byCode.size === 0) throw new ProcessingFailure('No employees were found in the file.');

  // Resolve reporting managers: by employee code first, then by a unique name.
  await ctx.setStatus('reconciling');
  const byName = new Map<string, string[]>();
  for (const e of byCode.values()) {
    const n = String(e.name).trim().toLowerCase();
    byName.set(n, [...(byName.get(n) ?? []), String(e.codeKey)]);
  }
  let unresolved = 0;
  for (const e of byCode.values()) {
    const raw = e.reportingManagerRaw as string | null;
    if (!raw) continue;
    const viaCode = byCode.has(codeKey(raw)) ? codeKey(raw) : null;
    const named = byName.get(raw.trim().toLowerCase());
    const manager = viaCode ?? (named?.length === 1 ? named[0] : null);
    if (manager && manager !== e.codeKey) e.reportingManagerCode = manager;
    else {
      unresolved++;
      warnings.push({ level: 'warning', row: e.rowNumber as number, message: `Reporting manager “${raw}” of ${e.employeeCode} is not in this file` });
    }
  }
  // Break reporting loops (A → B → A) so the chart stays a tree.
  let loops = 0;
  for (const e of byCode.values()) {
    const seen = new Set<string>([String(e.codeKey)]);
    let cur = e.reportingManagerCode as string | null;
    while (cur) {
      if (seen.has(cur)) {
        loops++;
        warnings.push({ level: 'warning', row: e.rowNumber as number, message: `${e.employeeCode} is part of a reporting loop; their manager link was ignored` });
        e.reportingManagerCode = null;
        break;
      }
      seen.add(cur);
      cur = (byCode.get(cur)?.reportingManagerCode as string | null) ?? null;
    }
  }

  const docs = [...byCode.values()];
  for (let i = 0; i < docs.length; i += 1000) await EmployeeRecord.insertMany(docs.slice(i, i + 1000), { ordered: true });

  const distinct = (k: string) => new Set(docs.map((d) => d[k]).filter(Boolean)).size;
  return {
    status: 'ready',
    summary: {
      rows: table.rows.length,
      employees: docs.length,
      zones: distinct('zone'),
      regions: distinct('region'),
      branches: distinct('branch'),
      locations: distinct('location'),
      withManager: docs.filter((d) => d.reportingManagerCode).length,
      unresolvedManagers: unresolved,
      reportingLoops: loops,
      locationsRespelled: locations.fixed,
      locationsNotInMaster: locations.unknownCount,
    },
    issues: [...locations.issues(), ...fileIssues, ...warnings].slice(0, MAX_STORED_ISSUES),
    warningCount: fileIssues.length + warnings.length + locations.unknownCount,
  };
}
