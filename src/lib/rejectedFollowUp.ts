// Rejected Olympiad video follow-up — shared labels and types. Client-safe:
// no server imports (the dashboard page uses these too). The server side is
// lib/rejectedFollowUpData.ts.

export const CONTACT_RESULTS = [
  { key: 'CONNECTED', label: 'Connected', good: true },
  { key: 'NO_ANSWER', label: 'Not answered', good: false },
  { key: 'BUSY', label: 'Busy', good: false },
  { key: 'SWITCHED_OFF', label: 'Switched off / unreachable', good: false },
  { key: 'WRONG_NUMBER', label: 'Wrong number', good: false },
  { key: 'CALL_BACK', label: 'Asked to call back', good: true },
  { key: 'WHATSAPP_SENT', label: 'WhatsApp sent', good: true },
] as const;

export const CLOSE_OUTCOMES = [
  { key: 'REUPLOADED', label: 'Re-uploaded' },
  { key: 'NOT_INTERESTED', label: 'Will not re-upload' },
  { key: 'UNREACHABLE', label: 'Could not reach' },
  { key: 'OTHER', label: 'Other' },
] as const;

export type ContactResult = (typeof CONTACT_RESULTS)[number]['key'];
export type CloseOutcome = (typeof CLOSE_OUTCOMES)[number]['key'];

export const isContactResult = (v: unknown): v is ContactResult =>
  CONTACT_RESULTS.some(r => r.key === v);
export const isCloseOutcome = (v: unknown): v is CloseOutcome =>
  CLOSE_OUTCOMES.some(r => r.key === v);

export const contactResultLabel = (k: string | null | undefined) =>
  CONTACT_RESULTS.find(r => r.key === k)?.label ?? k ?? '';
export const closeOutcomeLabel = (k: string | null | undefined) =>
  CLOSE_OUTCOMES.find(r => r.key === k)?.label ?? k ?? '';

/** NEW = nobody has contacted them yet; IN_PROGRESS = at least one call / remark. */
export type FollowUpStage = 'NEW' | 'IN_PROGRESS' | 'CLOSED';

/** Who uploaded the rejected video, which decides whom to call. */
export type UploadSource = 'STUDENT_APP' | 'STUDENT_WEB' | 'SCHOOL';

export const SOURCE_LABEL: Record<UploadSource, string> = {
  STUDENT_APP: 'Student · MittMee app',
  STUDENT_WEB: 'Student · web login',
  SCHOOL: 'School · for student',
};

export const REMARK_MAX = 1000;

export interface ContactPerson {
  /** "Parent / Student" or "School". */
  role: string;
  name: string | null;
  phone: string | null;
  email: string | null;
}

export interface RejectedFollowUpRow {
  videoId: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  category: string | null;
  subCategory: string | null;
  caption: string | null;
  rejectionReason: string | null;
  uploadedAt: string;
  rejectedAt: string;
  rejectedBy: string | null;
  source: UploadSource;
  student: { name: string; olympiadCode: string | null; className: string | null; userId: string | null };
  /** The person to call: the school if the school uploaded it, else the family. */
  contact: ContactPerson;
  /** The other side, as a fallback number. */
  altContact: ContactPerson | null;
  school: {
    id: string; schoolId: string; name: string; crmId: string;
    district: string | null; state: string | null; city: string | null;
  } | null;
  /** The school's Olympiad entries have closed (sheet received + 10 days). */
  entriesClosed: boolean;
  entriesLastDay: string | null;
  /** A later Olympiad video by the same student in the same category. */
  reupload: { videoId: string; status: string; uploadedAt: string } | null;
  followUp: {
    stage: FollowUpStage;
    attempts: number;
    lastContactAt: string | null;
    lastContactResult: string | null;
    nextFollowUpAt: string | null;
    closeOutcome: string | null;
    closedAt: string | null;
    closedByName: string | null;
    updatedAt: string | null;
  };
  /** Open, with a call-back date of today or earlier. */
  due: boolean;
}

/** Another Olympiad video by the same student (any status), for the drawer. */
export interface StudentOtherVideo {
  videoId: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  category: string | null;
  subCategory: string | null;
  caption: string | null;
  status: string;
  rejectionReason: string | null;
  uploadedAt: string;
  bySchool: boolean;
}

export interface FollowUpNote {
  id: string;
  kind: 'CONTACT' | 'NOTE' | 'CLOSED' | 'REOPENED';
  contactResult: string | null;
  remark: string | null;
  authorName: string | null;
  authorRole: string;
  createdAt: string;
}

/** Digits only, Indian 10-digit number when it looks like one (for tel: / WhatsApp). */
export function dialable(phone: string | null | undefined): string | null {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  return digits.slice(-10);
}
