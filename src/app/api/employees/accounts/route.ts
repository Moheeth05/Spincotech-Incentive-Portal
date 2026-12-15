import { NextResponse, type NextRequest } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { audit, userActor } from '@/lib/audit';
import { createEmployeeAccounts, previewEmployeeAccounts } from '@/lib/employee-accounts';

export const maxDuration = 300;

// GET  /api/employees/accounts -> what "create Sales logins" would do (nothing is written)
// POST /api/employees/accounts -> create Sales accounts for every eligible employee
// Super Admin only, checked here on the server.
export async function GET(req: NextRequest) {
  try {
    requireSuperAdmin(req);
    return NextResponse.json(await previewEmployeeAccounts(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = requireSuperAdmin(req);
    const { createdEmails, ...result } = await createEmployeeAccounts();
    if (result.created) {
      await audit({
        actor: userActor(session),
        action: 'users.createdFromEmployeeMaster',
        entityType: 'user',
        entityId: 'bulk',
        reference: result.source?.fileName,
        after: { role: 'sales', count: result.created, emails: createdEmails },
      });
    }
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
