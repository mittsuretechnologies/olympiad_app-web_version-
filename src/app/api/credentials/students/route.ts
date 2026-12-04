import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/auth-guard';
import { decryptPassword } from '@/lib/password-crypto';
import { recordAccessLog } from '@/lib/audit-log';

export async function GET(request: Request) {
  const { error, payload } = await requireAdmin(request, 'credentials.students');
  if (error) return error;
  try {
    const allocations = await prisma.olympiadIdAllocation.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        school: {
          select: { id: true, schoolId: true, olympiadId: true, name: true, city: true },
        },
        student: {
          select: {
            id: true, name: true, phone: true,
            username: true, plainPassword: true,
            isVerified: true, createdAt: true,
          },
        },
      },
    });


    // Fetch all AppUsers who registered via mobile app
    // Every linked AppUser (uses the olympiadId index) instead of an IN list
    // of all ~17k codes; extras that match no allocation are simply unused.
    const appUsers = await prisma.appUser.findMany({
      where: { olympiadId: { not: null } },
      select: {
        id: true, userId: true, mobile: true,
        olympiadId: true, isVerified: true, createdAt: true,
        plainPassword: true,
      },
    });
    const appUserByCode = new Map(appUsers.map((u) => [u.olympiadId, u]));

    const result = allocations.map((a) => {
      // Web-registered Student takes priority
      if (a.student) {
        return {
          id: a.id,
          code: a.code,
          school: a.school,
          student: {
            id: a.student.id,
            name: a.student.name,
            phone: a.student.phone,
            username: a.student.username,
            plainPassword: decryptPassword(a.student.plainPassword),
            isVerified: a.student.isVerified,
            createdAt: a.student.createdAt,
            source: 'web',
          },
        };
      }

      // App-registered AppUser — prefer school's assignedName over app userId
      const appUser = appUserByCode.get(a.code);
      if (appUser) {
        return {
          id: a.id,
          code: a.code,
          school: a.school,
          student: {
            id: appUser.id,
            name: a.assignedName || appUser.userId,
            phone: appUser.mobile || '-',
            username: appUser.userId,
            plainPassword: decryptPassword(appUser.plainPassword) || null,
            isVerified: appUser.isVerified,
            createdAt: appUser.createdAt,
            source: 'app',
          },
        };
      }

      // Not registered yet
      return { id: a.id, code: a.code, school: a.school, student: null };
    });

    // Student.id (web) or AppUser.id (app) of every registered student shown.
    await recordAccessLog(payload, {
      action: 'CREDENTIALS_VIEWED', entityType: 'Student',
      subjectIds: result.map((r) => r.student?.id).filter(Boolean) as string[], request,
    });
    return NextResponse.json(result);
  } catch (error: any) {
    console.error('GET credentials/students failed:', error);
    return NextResponse.json({ message: 'Failed to fetch student credentials' }, { status: 500 });
  }
}
