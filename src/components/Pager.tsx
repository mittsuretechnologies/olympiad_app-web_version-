'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

// Big report tables (App Users, Student Credentials, User Activity …) hold
// thousands of rows. Putting all of them in the page at once froze the
// browser for seconds on every open, search keystroke and filter change.
// Only one page of rows is drawn now; search, filters, counts and exports
// still work on the full list.
export const DEFAULT_PAGE_SIZE = 100;

export function usePaged<T>(items: T[], pageSize = DEFAULT_PAGE_SIZE) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / pageSize));

  // New search / filter result → back to page 1.
  useEffect(() => { setPage(1); }, [items]);

  const current = Math.min(page, pages);
  const pageItems = useMemo(
    () => items.slice((current - 1) * pageSize, current * pageSize),
    [items, current, pageSize],
  );
  return { pageItems, page: current, pages, setPage, offset: (current - 1) * pageSize, total: items.length, pageSize };
}

export function Pager({
  page, pages, setPage, total, pageSize, className = '',
}: {
  page: number; pages: number; setPage: (p: number) => void; total: number; pageSize: number; className?: string;
}) {
  if (total <= pageSize) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const btn = 'inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-[#052E5C] hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed';
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-gray-600 ${className}`}>
      <span>
        Showing <b>{from.toLocaleString('en-IN')}–{to.toLocaleString('en-IN')}</b> of <b>{total.toLocaleString('en-IN')}</b>
      </span>
      <div className="flex items-center gap-2">
        <button type="button" className={btn} disabled={page <= 1} onClick={() => setPage(page - 1)}>
          <ChevronLeft size={14} /> Prev
        </button>
        <span className="font-semibold">Page {page} / {pages}</span>
        <button type="button" className={btn} disabled={page >= pages} onClick={() => setPage(page + 1)}>
          Next <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
