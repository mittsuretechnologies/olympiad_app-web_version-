import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole, requireModule } from '@/lib/auth-guard';
import { HOLD_MANAGER_ROLES, HOLD_PERMISSION, HOLD_STATUSES, loadHeldVideos, type HoldStatus } from '@/lib/evaluationHold';

// GET /api/dashboard/evaluation-holds?status=OPEN|RETURNED|RESOLVED|all
// → { rows, counts }  Videos evaluators put on hold, for management.
export async function GET(request: Request) {
  const { error, payload } = requireRole(request, HOLD_MANAGER_ROLES);
  if (error) return error;
  const check = await requireModule(payload, HOLD_PERMISSION, request);
  if ('error' in check && check.error) return check.error;

  try {
    const param = new URL(request.url).searchParams.get('status') || 'OPEN';
    const status = (HOLD_STATUSES as readonly string[]).includes(param) ? (param as HoldStatus) : undefined;

    const [rows, grouped] = await Promise.all([
      loadHeldVideos({ status }),
      prisma.evaluationHold.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    const counts: Record<string, number> = { OPEN: 0, RETURNED: 0, RESOLVED: 0, all: 0 };
    for (const g of grouped) {
      counts[g.status] = g._count._all;
      counts.all += g._count._all;
    }
    return NextResponse.json({ rows, counts });
  } catch (e: any) {
    console.error('GET evaluation-holds failed:', e);
    return NextResponse.json({ message: e.message || 'Failed to load held videos' }, { status: 500 });
  }
}
