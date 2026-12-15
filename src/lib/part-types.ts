// Part Number Master data as served to the Part Number Master page (safe for the browser).

export interface PartView {
  key: string; // trimmed, upper-case part number (what Sales Register rows match on)
  partNumber: string;
  description: string | null;
  secondSalaryAmount: number; // ₹ per unit; 0 when the file left it blank
  listPrice: number | null;
  eligible: boolean;
  extra: Record<string, string>; // other columns in the file, as-is
}

export interface PartsResponse {
  source: {
    id: string;
    fileName: string;
    version: number | null;
    effectiveFrom: string | null;
    uploadedAt: string;
    uploadedBy: string;
    parts: number;
  } | null;
  parts: PartView[];
}
