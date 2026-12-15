// Employee Master data as served to the Employee Master page (safe for the browser).

export interface EmployeeView {
  key: string; // upper-case employee code
  code: string;
  name: string;
  designation: string | null;
  role: string | null;
  email: string | null;
  mobile: string | null;
  zone: string | null;
  region: string | null;
  subRegion: string | null;
  branch: string | null;
  location: string | null;
  status: string | null;
  managerKey: string | null; // resolved manager's key
  managerRaw: string | null; // as written in the file
  extra: Record<string, string>;
}

export interface EmployeesResponse {
  source: { id: string; fileName: string; version: number | null; uploadedAt: string; uploadedBy: string; employees: number } | null;
  employees: EmployeeView[];
}

export const LOCATION_FILTERS = [
  ['zone', 'Zone', 'All zones'],
  ['region', 'Region', 'All regions'],
  ['subRegion', 'Sub-Region', 'All sub-regions'],
  ['branch', 'Branch', 'All branches'],
  ['location', 'Location', 'All locations'],
] as const;
export type LocationField = (typeof LOCATION_FILTERS)[number][0];
