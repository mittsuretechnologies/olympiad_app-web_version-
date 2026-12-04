// Date range for the app-usage reports, India time (IST):
//   ?days=1|7|30|90           — "1" = today since midnight IST, 7 = the last 7 days incl. today
//   ?from=YYYY-MM-DD&to=YYYY-MM-DD — custom dates, both included, at most 366 days
// Same rules as Reports → User Activity (api/dashboard/student-activity/usage).

export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const ALLOWED_DAYS = new Set([1, 7, 30, 90]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CUSTOM_DAYS = 366;

// Midnight IST, `daysBack` days before today.
function istMidnight(daysBack: number): Date {
  const istNow = Date.now() + IST_OFFSET_MS;
  const istDayStart = Math.floor(istNow / 86_400_000) * 86_400_000;
  return new Date(istDayStart - daysBack * 86_400_000 - IST_OFFSET_MS);
}

export type ReportRange = { days: number; from: Date; to: Date };

export function parseReportRange(sp: URLSearchParams): ReportRange | { error: string } {
  const fromParam = sp.get('from');
  const toParam = sp.get('to');
  if (fromParam && toParam) {
    if (!DATE_RE.test(fromParam) || !DATE_RE.test(toParam)) return { error: 'Dates must look like YYYY-MM-DD' };
    const from = new Date(`${fromParam}T00:00:00+05:30`);
    const to = new Date(new Date(`${toParam}T00:00:00+05:30`).getTime() + 86_400_000);
    const days = Math.round((to.getTime() - from.getTime()) / 86_400_000);
    if (Number.isNaN(days) || days < 1) return { error: '"To" date cannot be before "From" date' };
    if (days > MAX_CUSTOM_DAYS) return { error: `Please pick at most ${MAX_CUSTOM_DAYS} days` };
    return { days, from, to };
  }
  const daysParam = Number(sp.get('days') ?? 7);
  const days = ALLOWED_DAYS.has(daysParam) ? daysParam : 7;
  return { days, from: istMidnight(days - 1), to: new Date(Date.now() + 60_000) };
}

// YYYY-MM-DD (IST) of every day in the range, oldest first.
export function rangeDays(r: ReportRange): string[] {
  return Array.from({ length: r.days }, (_, i) =>
    new Date(r.from.getTime() + IST_OFFSET_MS + i * 86_400_000).toISOString().slice(0, 10));
}
