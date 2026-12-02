// The four kinds of account that use the mobile app, as the usage reports
// (User Activity, App Tab Activity) show them. Safe to import in the browser.
//
//   OLYMPIAD         student enrolled through a school (has an Olympiad ID)
//   GENERAL          signed up on the app on their own
//   OLYMPIAD_SCHOOL  an Olympiad school signed in on the app (AppUser.schoolRefId)
//   GENERAL_SCHOOL   a self-registered school (accountType "SCHOOL" + GeneralSchool)

export type AccountKind = 'OLYMPIAD' | 'GENERAL' | 'OLYMPIAD_SCHOOL' | 'GENERAL_SCHOOL';

export const ACCOUNT_KINDS: AccountKind[] = ['OLYMPIAD', 'GENERAL', 'OLYMPIAD_SCHOOL', 'GENERAL_SCHOOL'];

export const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = {
  OLYMPIAD: 'Olympiad User',
  GENERAL: 'General User',
  OLYMPIAD_SCHOOL: 'Olympiad School',
  GENERAL_SCHOOL: 'General School',
};

// App Tab Activity also counts people who use the app without logging in.
export type UsageKind = AccountKind | 'GUEST';
export const USAGE_KINDS: UsageKind[] = [...ACCOUNT_KINDS, 'GUEST'];
export const USAGE_KIND_LABEL: Record<UsageKind, string> = { ...ACCOUNT_KIND_LABEL, GUEST: 'Without login' };

export function accountKindOf(a: { accountType: string; schoolRefId: string | null; olympiadId: string | null }): AccountKind {
  if (a.accountType === 'SCHOOL') return a.schoolRefId ? 'OLYMPIAD_SCHOOL' : 'GENERAL_SCHOOL';
  return a.olympiadId ? 'OLYMPIAD' : 'GENERAL';
}

// The school behind a school account, from whichever of the two it has.
type SchoolDetails = { name: string; code: string | null; city: string | null; state: string | null; email: string | null; phone: string | null };

export function schoolAccountDetails(a: {
  schoolRef: { name: string; schoolId: string; city: string | null; district: string | null; state: string | null; email: string | null; phone: string | null } | null;
  generalSchool: { name: string; city: string | null; district: string; state: string; email: string; mobile: string } | null;
}): SchoolDetails | null {
  if (a.schoolRef) {
    const s = a.schoolRef;
    return { name: s.name, code: s.schoolId, city: s.city || s.district, state: s.state, email: s.email, phone: s.phone };
  }
  if (a.generalSchool) {
    const s = a.generalSchool;
    return { name: s.name, code: null, city: s.city || s.district, state: s.state, email: s.email, phone: s.mobile };
  }
  return null;
}

// Prisma select for the fields the two functions above need.
export const SCHOOL_ACCOUNT_SELECT = {
  accountType: true,
  schoolRefId: true,
  schoolRef: { select: { name: true, schoolId: true, city: true, district: true, state: true, email: true, phone: true } },
  generalSchool: { select: { name: true, city: true, district: true, state: true, email: true, mobile: true } },
} as const;
