import mongoose, { Schema, type Model } from 'mongoose';

// One branch and where it sits: Branch → Sub-Region → Region → Zone. The canonical spellings used to
// clean up location values in uploaded sheets and to build the dashboard's location filters.

export interface ILocationMaster {
  order: number; // position in the source list, for stable filter ordering
  branch: string;
  region: string;
  subRegion: string;
  zone: string;
  /** Other names the branch appears under in sheets (e.g. an old city name). Matched like the branch. */
  aliases: string[];
  branchKey: string;
  regionKey: string;
  subRegionKey: string;
  zoneKey: string;
}

const schema = new Schema<ILocationMaster>(
  {
    order: { type: Number, required: true },
    branch: { type: String, required: true },
    region: { type: String, required: true },
    subRegion: { type: String, required: true },
    zone: { type: String, required: true },
    aliases: { type: [String], default: [] },
    branchKey: { type: String, required: true, unique: true },
    regionKey: { type: String, required: true, index: true },
    subRegionKey: { type: String, required: true, index: true },
    zoneKey: { type: String, required: true, index: true },
  },
  { timestamps: true }
);

if (process.env.NODE_ENV !== 'production' && mongoose.models.LocationMaster) mongoose.deleteModel('LocationMaster');
export default (mongoose.models.LocationMaster as Model<ILocationMaster>) ||
  mongoose.model<ILocationMaster>('LocationMaster', schema, 'location_master');
