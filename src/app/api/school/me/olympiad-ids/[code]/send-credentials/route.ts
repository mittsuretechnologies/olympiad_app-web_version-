import { NextResponse } from 'next/server';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { inactiveSchoolResponse } from '@/lib/auth-guard';
import { sendStudentCredentialsEmail } from '@/lib/mailer';
import { sendStudentCredentialsSms } from '@/lib/sms';
import { getJwtSecret } from '@/lib/jwt-secret';
import { encryptPassword } from '@/lib/password-crypto';

/** Same generator as the register route. Excludes look-alike characters. */
function generatePassword(len = 8): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

/**
 * Resets the student's app password and sends the new login details to the
 * phone / email currently saved on the account (e.g. after the school fixed a
 * wrong number in the edit dialog).
 *
 * The stored password is never re-sent: a student who changed their password
 * would otherwise have their own password delivered to whatever contact the
 * school typed. A fresh one is generated instead, and the student must change
 * it on first login. Recipients come from the saved account, not the request.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const auth = request.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (!token) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

    let payload: any;
    try { payload = jwt.verify(token, getJwtSecret()); }
    catch { return NextResponse.json({ message: 'Invalid token' }, { status: 401 }); }
    if (payload?.role !== 'SCHOOL' || !payload?.id)
      return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
    const blocked = await inactiveSchoolResponse(payload.id);
    if (blocked) return blocked;

    const { code } = await params;
    const body = await request.json().catch(() => ({}));
    const wantEmail = Boolean(body?.sendEmail);
    const wantSms = Boolean(body?.sendSms);
    if (!wantEmail && !wantSms) {
      return NextResponse.json({ message: 'Choose SMS or email' }, { status: 400 });
    }

    const allocation = await prisma.olympiadIdAllocation.findUnique({ where: { code } });
    if (!allocation) return NextResponse.json({ message: 'Olympiad ID not found' }, { status: 404 });
    if (allocation.schoolId !== payload.id) return NextResponse.json({ message: 'Forbidden' }, { status: 403 });

    const appUser = await prisma.appUser.findFirst({ where: { olympiadId: code } });
    if (!appUser) return NextResponse.json({ message: 'No app account linked to this ID' }, { status: 404 });

    if (wantEmail && !appUser.email) {
      return NextResponse.json({ message: 'No email address saved for this student' }, { status: 400 });
    }
    if (wantSms && (!appUser.mobile || appUser.mobile.length < 10)) {
      return NextResponse.json({ message: 'No valid phone number saved for this student' }, { status: 400 });
    }

    const school = await prisma.school.findUnique({ where: { id: payload.id }, select: { name: true } });
    const studentName = allocation.assignedName?.trim() || 'Student';

    const newPassword = generatePassword();
    await prisma.appUser.update({
      where: { id: appUser.id },
      data: {
        password: await bcrypt.hash(newPassword, 10),
        plainPassword: encryptPassword(newPassword),
        mustChangePassword: true,
      },
    });

    // Best-effort delivery, same as allotment: the password has already been
    // reset, so failures are reported back and the panel shows the details.
    let emailSent = false;
    let emailError: string | null = null;
    if (wantEmail && appUser.email) {
      try {
        await sendStudentCredentialsEmail({
          to: appUser.email,
          studentName,
          schoolName: school?.name,
          olympiadCode: code,
          userId: appUser.userId,
          password: newPassword,
        });
        emailSent = true;
      } catch (mailErr: any) {
        emailError = mailErr?.message || 'Failed to send email';
        console.error(`Resend credential email for ${code} failed:`, mailErr);
      }
    }

    let smsSent = false;
    let smsError: string | null = null;
    if (wantSms && appUser.mobile) {
      try {
        await sendStudentCredentialsSms(appUser.mobile, {
          studentName,
          olympiadId: code,
          username: appUser.userId,
          password: newPassword,
        });
        smsSent = true;
      } catch (smsErr: any) {
        smsError = smsErr?.message || 'Failed to send SMS';
        console.error(`Resend credential SMS for ${code} failed:`, smsErr);
      }
    }

    return NextResponse.json({
      success: true,
      userId: appUser.userId,
      password: newPassword,
      email: appUser.email,
      phone: appUser.mobile,
      emailSent,
      emailError,
      smsSent,
      smsError,
    });
  } catch (error: any) {
    console.error('POST send-credentials failed:', error);
    return NextResponse.json({ message: error.message || 'Failed to send' }, { status: 500 });
  }
}
