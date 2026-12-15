import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import connectDB from '@/lib/db';
import Upload from '@/models/Upload';
import EmployeeRecord from '@/models/EmployeeRecord';
import type { EmployeesResponse } from '@/lib/employee-types';

// GET /api/employees -> the current (ready) Employee Master snapshot.
// Filtering, charts and the reporting tree are computed in the browser: a master is a few thousand rows at most.
export async function GET(req: NextRequest) {
  try {
    requireInvoiceManager(req);
    await connectDB();
    const upload = await Upload.findOne({ category: 'employeeMaster', status: 'ready' }, { issues: 0, statusHistory: 0 }).sort({ createdAt: -1 }).lean();
    if (!upload) return NextResponse.json({ source: null, employees: [] } satisfies EmployeesResponse);

    const rows = await EmployeeRecord.find({ uploadId: upload._id }).sort({ rowNumber: 1 }).lean();
    const body: EmployeesResponse = {
      source: {
        id: String(upload._id),
        fileName: upload.fileName,
        version: upload.version ?? null,
        uploadedAt: upload.createdAt.toISOString(),
        uploadedBy: upload.uploadedBy.email,
        employees: rows.length,
      },
      employees: rows.map((r) => ({
        key: r.codeKey,
        code: r.employeeCode,
        name: r.name,
        designation: r.designation,
        role: r.role,
        email: r.email,
        mobile: r.mobile,
        zone: r.zone,
        region: r.region,
        subRegion: r.subRegion,
        branch: r.branch,
        location: r.location,
        status: r.status,
        managerKey: r.reportingManagerCode,
        managerRaw: r.reportingManagerRaw,
        extra: r.extra ?? {},
      })),
    };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
