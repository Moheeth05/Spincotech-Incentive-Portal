import 'server-only';
import connectDB from '@/lib/db';
import LocationMaster, { type ILocationMaster } from '@/models/LocationMaster';
import { LOCATION_SEED } from './seed';

// Canonical location names (Branch_Region_Zone_Master). Sheet values are matched ignoring case,
// spaces and punctuation ("CHENNAI", " chennai ", "Ch Sambhajinagar" → the master's spelling).
// Values that don't match anything are kept exactly as written and reported, never guessed.

export type LocationField = 'zone' | 'region' | 'subRegion' | 'branch';

/** Match key: upper-case letters and digits only. */
export const locKey = (v: unknown) => (v == null ? '' : String(v).toUpperCase().replace(/[^A-Z0-9]/g, ''));

export interface LocationIndex {
  rows: ILocationMaster[];
  canonical: Record<LocationField, Map<string, string>>;
}

declare global {
  var _locationIndex: { at: number; value: LocationIndex } | undefined;
}
const TTL_MS = 60_000;

/** Fills the collection from the bundled list the first time it is empty. Never overwrites. */
async function ensureSeeded() {
  if ((await LocationMaster.estimatedDocumentCount()) > 0) return;
  const docs = LOCATION_SEED.map(([branch, region, subRegion, zone], order) => ({
    order,
    branch,
    region,
    subRegion,
    zone,
    aliases: [],
    branchKey: locKey(branch),
    regionKey: locKey(region),
    subRegionKey: locKey(subRegion),
    zoneKey: locKey(zone),
  }));
  try {
    await LocationMaster.insertMany(docs, { ordered: false });
  } catch {
    // Another request seeded it at the same moment: the unique branch key keeps one copy.
  }
}

export async function getLocationIndex(): Promise<LocationIndex> {
  const cached = global._locationIndex;
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  await connectDB();
  await ensureSeeded();
  const rows = await LocationMaster.find().sort({ order: 1 }).lean();
  const canonical: LocationIndex['canonical'] = { zone: new Map(), region: new Map(), subRegion: new Map(), branch: new Map() };
  for (const r of rows) {
    canonical.zone.set(r.zoneKey, r.zone);
    canonical.region.set(r.regionKey, r.region);
    canonical.subRegion.set(r.subRegionKey, r.subRegion);
    canonical.branch.set(r.branchKey, r.branch);
    for (const a of r.aliases ?? []) if (locKey(a)) canonical.branch.set(locKey(a), r.branch);
  }
  const value = { rows, canonical };
  global._locationIndex = { at: Date.now(), value };
  return value;
}

/**
 * Collects what a sheet's location values needed: how many were respelled to the master, and which
 * were not found at all (with how many rows), so the upload can report them.
 */
export class LocationCleaner {
  fixed = 0;
  private unknown = new Map<string, { column: string; value: string; rows: number }>();
  private index: LocationIndex;
  constructor(index: LocationIndex) {
    this.index = index;
  }

  /**
   * The master's spelling for a value, or the value unchanged when it isn't in the master.
   * matchAs: which master list to look in; column: the sheet column name used in the report.
   */
  clean<T>(matchAs: LocationField, value: T, column: string): T | string {
    if (value == null || value === '') return value;
    const raw = String(value);
    const found = this.index.canonical[matchAs].get(locKey(raw));
    if (found) {
      if (found !== raw) this.fixed++;
      return found;
    }
    const k = `${column}:${raw.trim()}`;
    const u = this.unknown.get(k);
    if (u) u.rows++;
    else this.unknown.set(k, { column, value: raw.trim(), rows: 1 });
    return value;
  }

  /** One warning per distinct unknown value, most frequent first. */
  issues() {
    return [...this.unknown.values()]
      .sort((a, b) => b.rows - a.rows)
      .map((u) => ({
        level: 'warning' as const,
        column: u.column,
        message: `${u.column} “${u.value}” (${u.rows} row${u.rows === 1 ? '' : 's'}) is not in the Branch/Region/Zone master — kept as written`,
      }));
  }

  get unknownCount() {
    return this.unknown.size;
  }
}
