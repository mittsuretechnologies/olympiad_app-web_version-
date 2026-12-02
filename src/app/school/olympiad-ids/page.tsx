'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Contact, Loader2, Search, Download, Clock, BookOpen, ChevronDown, ChevronUp,
  UserPlus, Pencil, CheckCircle, CheckCircle2, Phone, Mail, MessageSquare, AlertCircle, Lock, Trash2,
} from 'lucide-react';
import {
  CARD, STACK, TABLE, TH, TD, TR, INPUT, LABEL, FOCUS,
  BTN_PRIMARY, BTN_SECONDARY, BTN_SUBTLE, BTN_ICON,
} from '../ui';
import {
  PageHeader, StatTile, StatusBadge, FilterPill,
  LoadingState, ErrorState, EmptyState, ModalShell, RowCount,
} from '../components';

interface Allocation {
  id: string;
  code: string;
  classCode: string | null;
  className: string | null;
  sentAt: string | null;
  createdAt: string;
  assignedName: string | null;
  assignedAt: string | null;
  student?: { name: string; isVerified: boolean } | null;
  hasAppUser?: boolean;
  appUserPhone?: string | null;
  appUserEmail?: string | null;
}

type StatusFilter = 'ALL' | 'ASSIGNED' | 'PENDING';

export default function SchoolOlympiadIdsPage() {
  const [allocations, setAllocations] = useState<Allocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [activeClass, setActiveClass] = useState<string>('ALL');
  const [collapsedClasses, setCollapsedClasses] = useState<Set<string>>(new Set());

  /**
   * Allot modal. Opened from a specific row, so the Olympiad ID and class are
   * already known — the school only fills in the student's details. There is no
   * class picker and no separate "assign name first, register later" step.
   */
  const [allotRow, setAllotRow] = useState<Allocation | null>(null);
  const [allotName, setAllotName] = useState('');
  const [allotGuardianName, setAllotGuardianName] = useState('');
  const [allotPhone, setAllotPhone] = useState('');
  const [allotEmail, setAllotEmail] = useState('');
  const [allotting, setAllotting] = useState(false);
  const [allotError, setAllotError] = useState('');
  /**
   * Delivery step. Pressing Allot on the details form doesn't register anyone —
   * it moves the modal to this step, where the school picks which channels the
   * credentials go out on: email (when an address was given) and/or SMS to the
   * phone number, through the DLT-approved student credentials template.
   */
  const [allotStep, setAllotStep] = useState<'details' | 'deliver'>('details');
  const [sendEmail, setSendEmail] = useState(false);
  const [sendSms, setSendSms] = useState(false);
  const [allotSuccess, setAllotSuccess] = useState<{
    code: string; userId: string; password: string;
    email: string; phone: string;
    emailSent: boolean; emailError: string | null;
    smsSent: boolean; smsError: string | null;
  } | null>(null);

  // Edit modal (for ALLOTTED rows): name, phone + email when the ID has an app
  // account, plus "Remove allotment" for when the wrong child was allotted.
  // phone/email here are what's saved on the account (the form fields may differ
  // until Update is pressed); the resend step sends to these.
  const [editAppModal, setEditAppModal] = useState<{
    code: string; hasAppUser: boolean; name: string; phone: string; email: string;
  } | null>(null);
  // Resend step inside the edit modal: resets the password and sends new login
  // details by SMS and/or email to the saved contact.
  const [resendStep, setResendStep] = useState(false);
  const [resendJustUpdated, setResendJustUpdated] = useState(false);
  const [resendEmail, setResendEmail] = useState(false);
  const [resendSms, setResendSms] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendResult, setResendResult] = useState<{
    userId: string; password: string; email: string | null; phone: string | null;
    emailSent: boolean; emailError: string | null;
    smsSent: boolean; smsError: string | null;
  } | null>(null);
  const [editAppName, setEditAppName] = useState('');
  const [editAppPhone, setEditAppPhone] = useState('');
  const [editAppEmail, setEditAppEmail] = useState('');
  const [editingApp, setEditingApp] = useState(false);
  const [editAppError, setEditAppError] = useState('');
  // Remove-allotment confirm step inside the edit modal.
  // removeLock: undefined = still checking, null = can remove, string = why not.
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removeLock, setRemoveLock] = useState<string | null | undefined>(undefined);
  const [removing, setRemoving] = useState(false);

  const token = typeof window !== 'undefined' ? sessionStorage.getItem('schoolToken') : '';

  const fetchAllocations = () => {
    if (!token) { setError('Not logged in'); setLoading(false); return; }
    fetch('/api/school/me/olympiad-ids', { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Failed to load');
        setAllocations(Array.isArray(data) ? data : []);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchAllocations(); }, []);

  // Allot handlers — one flow, opened from the row whose ID is being filled.
  const openAllotModal = (row: Allocation) => {
    setAllotRow(row);
    setAllotName(row.assignedName || '');
    setAllotGuardianName('');
    setAllotPhone('');
    setAllotEmail('');
    setAllotError('');
    setAllotSuccess(null);
    setAllotStep('details');
    setSendEmail(false);
    setSendSms(false);
  };
  const closeAllotModal = () => {
    setAllotRow(null); setAllotName(''); setAllotGuardianName(''); setAllotPhone(''); setAllotEmail('');
    setAllotError(''); setAllotSuccess(null); setAllotStep('details');
    setSendEmail(false);
    setSendSms(false);
  };

  /** Validates the details form, then hands over to the delivery step. Email is
   *  optional (many families don't have one); without it, "Send by email" is
   *  disabled and the school shares the details shown after allotment. */
  const goToDeliveryStep = () => {
    if (!allotName.trim()) { setAllotError('Student name is required'); return; }
    if (!allotGuardianName.trim()) { setAllotError('Parent/Guardian name is required'); return; }
    if (!allotPhone.trim() || allotPhone.trim().length < 10) { setAllotError('Valid phone number is required'); return; }
    if (allotEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(allotEmail.trim())) {
      setAllotError('Enter a valid email address'); return;
    }
    setAllotError('');
    setSendEmail(!!allotEmail.trim());
    // No email → SMS is the only way the details reach the family, so it starts
    // ticked. With an email it's offered but left to the school.
    setSendSms(!allotEmail.trim());
    setAllotStep('deliver');
  };

  const handleAllot = async () => {
    if (!allotRow) return;
    setAllotting(true); setAllotError('');
    try {
      // Registers against this exact code. The password is generated server-side
      // so the school never has to invent one.
      const res = await fetch(`/api/school/me/olympiad-ids/${allotRow.code}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: allotName.trim(),
          guardianName: allotGuardianName.trim(),
          phone: allotPhone.trim(),
          email: allotEmail.trim(),
          sendEmail,
          sendSms,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setAllocations(prev => prev.map(a =>
        a.code === allotRow.code
          ? { ...a, assignedName: allotName.trim(), assignedAt: new Date().toISOString(), hasAppUser: true, appUserPhone: allotPhone.trim(), appUserEmail: allotEmail.trim().toLowerCase() || null }
          : a
      ));
      setAllotSuccess({
        code: allotRow.code,
        userId: data.userId,
        password: data.password,
        email: allotEmail.trim(),
        phone: allotPhone.trim(),
        emailSent: !!data.emailSent,
        emailError: data.emailError || null,
        smsSent: !!data.smsSent,
        smsError: data.smsError || null,
      });
    } catch (e: any) {
      setAllotError(e.message);
    } finally {
      setAllotting(false);
    }
  };

  // Edit app account handlers (ALLOTTED rows)
  const resetResendState = () => {
    setResendStep(false); setResendJustUpdated(false);
    setResendEmail(false); setResendSms(false);
    setResending(false); setResendResult(null);
  };
  const openEditAppModal = (a: Allocation) => {
    setEditAppModal({
      code: a.code, hasAppUser: !!a.hasAppUser,
      name: a.assignedName || '', phone: a.appUserPhone || '', email: a.appUserEmail || '',
    });
    setEditAppName(a.assignedName || '');
    setEditAppPhone(a.appUserPhone || '');
    setEditAppEmail(a.appUserEmail || '');
    setEditAppError('');
    setConfirmRemove(false); setRemoveLock(undefined);
    resetResendState();
  };
  const closeEditAppModal = () => {
    setEditAppModal(null); setEditAppName(''); setEditAppPhone(''); setEditAppEmail(''); setEditAppError('');
    setConfirmRemove(false); setRemoveLock(undefined);
    resetResendState();
  };

  const editAppDirty = !!editAppModal && (
    editAppName.trim() !== editAppModal.name.trim() ||
    editAppPhone.trim() !== editAppModal.phone.trim() ||
    editAppEmail.trim().toLowerCase() !== editAppModal.email.trim().toLowerCase()
  );

  /** Opens the resend step. Ticks SMS by default (phone is always saved) and
   *  email too when an address is on file. */
  const openResendStep = (email: string, justUpdated: boolean) => {
    setEditAppError('');
    setResendResult(null);
    setResendJustUpdated(justUpdated);
    setResendSms(true);
    setResendEmail(!!email);
    setResendStep(true);
  };

  const handleResend = async () => {
    const m = editAppModal!;
    if (!resendEmail && !resendSms) { setEditAppError('Choose SMS or email'); return; }
    setResending(true); setEditAppError('');
    try {
      const res = await fetch(`/api/school/me/olympiad-ids/${m.code}/send-credentials`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ sendEmail: resendEmail, sendSms: resendSms }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setResendResult({
        userId: data.userId, password: data.password,
        email: data.email || null, phone: data.phone || null,
        emailSent: !!data.emailSent, emailError: data.emailError || null,
        smsSent: !!data.smsSent, smsError: data.smsError || null,
      });
    } catch (e: any) {
      setEditAppError(e.message);
    } finally {
      setResending(false);
    }
  };

  /** Saves the form. If the phone or email changed (or `thenResend` is set),
   *  moves on to the resend step instead of closing. */
  const handleEditApp = async (thenResend = false) => {
    const m = editAppModal!;
    if (!m.hasAppUser) return;
    if (!editAppName.trim()) { setEditAppError('Student name is required'); return; }
    if (!editAppPhone.trim() || editAppPhone.trim().length < 10) { setEditAppError('Valid phone number is required'); return; }
    if (editAppEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editAppEmail.trim())) { setEditAppError('Enter a valid email address'); return; }
    setEditingApp(true); setEditAppError('');
    try {
      const res = await fetch(`/api/school/me/olympiad-ids/${m.code}/app-account`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: editAppName.trim(), phone: editAppPhone.trim(), email: editAppEmail.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      const savedName = editAppName.trim();
      const savedPhone = editAppPhone.trim();
      const savedEmail = editAppEmail.trim().toLowerCase();
      setAllocations(prev => prev.map(a =>
        a.code === m.code ? { ...a, assignedName: savedName, appUserPhone: savedPhone, appUserEmail: savedEmail || null } : a
      ));
      const contactChanged = savedPhone !== m.phone.trim() || savedEmail !== m.email.trim().toLowerCase();
      if (contactChanged || thenResend) {
        setEditAppModal({ ...m, name: savedName, phone: savedPhone, email: savedEmail });
        openResendStep(savedEmail, true);
      } else {
        closeEditAppModal();
      }
    } catch (e: any) {
      setEditAppError(e.message);
    } finally {
      setEditingApp(false);
    }
  };

  // Remove allotment: first ask the server whether it is still allowed, then confirm.
  const startRemove = () => {
    const m = editAppModal!;
    setConfirmRemove(true); setRemoveLock(undefined); setEditAppError('');
    fetch(`/api/school/me/olympiad-ids/${m.code}/assign`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(d => setRemoveLock(d.locked ?? null))
      .catch(() => setRemoveLock('Could not check. Please close and try again.'));
  };

  const handleRemove = async () => {
    const m = editAppModal!;
    setRemoving(true); setEditAppError('');
    try {
      const res = await fetch(`/api/school/me/olympiad-ids/${m.code}/assign`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setAllocations(prev => prev.map(a =>
        a.code === m.code
          ? { ...a, assignedName: null, assignedAt: null, hasAppUser: false, appUserPhone: null, appUserEmail: null }
          : a
      ));
      closeEditAppModal();
    } catch (e: any) {
      setEditAppError(e.message);
    } finally {
      setRemoving(false);
    }
  };

  const classes = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of allocations) {
      const key = a.classCode || 'UNKNOWN';
      map.set(key, a.className || a.classCode || 'Unknown');
    }
    return Array.from(map.entries()).map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [allocations]);

  const filtered = useMemo(() => {
    return allocations.filter((a) => {
      if (activeClass !== 'ALL' && (a.classCode || 'UNKNOWN') !== activeClass) return false;
      if (statusFilter === 'ASSIGNED' && !a.assignedName) return false;
      if (statusFilter === 'PENDING' && a.assignedName) return false;
      const q = search.toLowerCase();
      if (q && !a.code.toLowerCase().includes(q) &&
        !(a.student?.name || '').toLowerCase().includes(q) &&
        !(a.assignedName || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allocations, search, statusFilter, activeClass]);

  const grouped = useMemo(() => {
    const map = new Map<string, { label: string; items: Allocation[] }>();
    for (const a of filtered) {
      const key = a.classCode || 'UNKNOWN';
      const label = a.className || a.classCode || 'Unknown';
      if (!map.has(key)) map.set(key, { label, items: [] });
      map.get(key)!.items.push(a);
    }
    return Array.from(map.entries()).map(([code, { label, items }]) => ({ code, label, items })).sort((a, b) => a.label.localeCompare(b.label));
  }, [filtered]);

  /**
   * Counts respect the active class tab but not the status filter — a tile has
   * to keep showing its own total even while a different tile is selected,
   * otherwise the two unselected tiles would collapse to zero.
   */
  const stats = useMemo(() => {
    const inScope = activeClass === 'ALL'
      ? allocations
      : allocations.filter(a => (a.classCode || 'UNKNOWN') === activeClass);
    return {
      total: inScope.length,
      assigned: inScope.filter(a => a.assignedName).length,
      pending: inScope.filter(a => !a.assignedName).length,
    };
  }, [allocations, activeClass]);

  const exportCSV = () => {
    if (filtered.length === 0) return;
    const rows = [
      ['#', 'Olympiad ID', 'Class', 'Assigned To', 'Registered Student', 'Status'],
      ...filtered.map((a, i) => [
        i + 1, a.code,
        a.className || a.classCode || '-',
        a.assignedName || '-',
        a.student?.name || '-',
        a.student ? 'Registered' : a.assignedName ? 'Assigned' : 'Pending',
      ]),
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = `olympiad-ids.csv`; link.click();
    URL.revokeObjectURL(url);
  };

  const toggleCollapse = (code: string) => {
    setCollapsedClasses(prev => {
      const n = new Set(prev);
      if (n.has(code)) n.delete(code); else n.add(code);
      return n;
    });
  };

  /** Status badge for one allocation row. Icon + text, never colour alone. */
  const renderStatus = (a: Allocation) => {
    if (a.student) return <StatusBadge tone="success" icon={CheckCircle2}>Registered</StatusBadge>;
    if (a.hasAppUser) return <StatusBadge tone="info" icon={CheckCircle}>Allotted</StatusBadge>;
    if (a.assignedName) return <StatusBadge tone="warning" icon={Clock}>Assigned</StatusBadge>;
    return <StatusBadge tone="neutral" icon={AlertCircle}>Pending</StatusBadge>;
  };

  return (
    <div className={STACK}>

      <PageHeader
        icon={Contact}
        title="Olympiad IDs"
        actions={
          <button onClick={exportCSV} disabled={filtered.length === 0} className={BTN_SUBTLE}>
            <Download size={13} /> Export
          </button>
        }
      />

      {/* Metrics — each tile is the filter that produces its own count, so the
          number you are looking at and the rows below always agree. */}
      <div className="grid grid-cols-3 gap-3">
        <StatTile
          label="Total allotted" value={stats.total} icon={Contact} loading={loading}
          active={statusFilter === 'ALL'} onClick={() => setStatusFilter('ALL')}
        />
        <StatTile
          label="Assigned" value={stats.assigned} icon={CheckCircle2} loading={loading}
          active={statusFilter === 'ASSIGNED'} onClick={() => setStatusFilter('ASSIGNED')}
        />
        <StatTile
          label="Pending" value={stats.pending} icon={Clock} loading={loading}
          active={statusFilter === 'PENDING'} onClick={() => setStatusFilter('PENDING')}
        />
      </div>

      {/* Toolbar */}
      <div className={`${CARD} flex flex-wrap items-center gap-2 px-3 py-2.5`}>
        <div className="relative min-w-[190px] flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#98A1B2]" size={13} />
          <input
            type="text"
            placeholder="Search ID or name"
            aria-label="Search Olympiad IDs"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className={`${INPUT} pl-8`}
          />
        </div>

        {/* Status filtering lives on the stat tiles above — repeating it here
            would give the same control two places to disagree. */}
        {classes.length > 1 && (
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {[{ code: 'ALL', name: 'All classes' }, ...classes].map(cls => (
              <FilterPill key={cls.code} active={activeClass === cls.code} onClick={() => setActiveClass(cls.code)}>
                {cls.name}
                <span className="ml-1 opacity-60">
                  {cls.code === 'ALL' ? allocations.length : allocations.filter(a => (a.classCode || 'UNKNOWN') === cls.code).length}
                </span>
              </FilterPill>
            ))}
          </div>
        )}
      </div>

      {/* Content */}
      {loading ? (
        <LoadingState label="Loading records…" />
      ) : error ? (
        <ErrorState message={error} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Contact}
          title={allocations.length === 0 ? 'No Olympiad IDs allocated yet' : 'No records match your filters'}
          hint={allocations.length === 0 ? 'Contact your Mittsure coordinator to get IDs allocated.' : undefined}
        />
      ) : (
        <div className="space-y-3">
          {grouped.map(({ code, label, items }) => {
            const isCollapsed = collapsedClasses.has(code);
            const classAssigned = items.filter(a => a.assignedName).length;

            return (
              <div key={code} className={`${CARD} overflow-hidden`}>
                <button
                  onClick={() => toggleCollapse(code)}
                  aria-expanded={!isCollapsed}
                  className={`flex w-full items-center justify-between gap-3 border-b border-[#E6E8EC] bg-[#F8F9FB] px-3 py-2 transition-colors hover:bg-[#EEF0F3] ${FOCUS}`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <BookOpen size={14} className="flex-shrink-0 text-[#677285]" />
                    <span className="truncate text-[13px] font-semibold text-[#0B1B33]">{label}</span>
                    <span className="flex-shrink-0 rounded bg-[#EEF0F3] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[#475265]">
                      {items.length} IDs
                    </span>
                  </span>
                  <span className="flex flex-shrink-0 items-center gap-2.5 text-[12px] tabular-nums text-[#677285]">
                    <span className="hidden sm:inline">{classAssigned}/{items.length} assigned</span>
                    {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="overflow-x-auto">
                    <table className={TABLE}>
                      <thead>
                        <tr>
                          <th className={`${TH} w-12`}>#</th>
                          <th className={`${TH} w-36`}>Olympiad ID</th>
                          <th className={TH}>Student name</th>
                          <th className={`${TH} w-32`}>Status</th>
                          <th className={`${TH} w-32 text-center`}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((a, idx) => (
                          <tr key={a.id} className={TR}>
                            <td className={`${TD} text-[#98A1B2]`}>{idx + 1}</td>
                            <td className={`${TD} font-mono font-semibold text-[#1559C7]`}>{a.code}</td>
                            <td className={TD}>
                              {a.assignedName
                                ? <span className="font-medium text-[#0F1B2D]">{a.assignedName}</span>
                                : <span className="text-[#98A1B2]">Not assigned</span>}
                            </td>
                            <td className={TD}>{renderStatus(a)}</td>
                            <td className={`${TD} text-center`}>
                              {a.student || a.hasAppUser || a.assignedName ? (
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    onClick={() => openEditAppModal(a)} className={BTN_ICON} aria-label={`Edit details for ${a.code}`}
                                    title={a.hasAppUser ? 'Edit details or remove allotment' : 'Remove allotment'}
                                  >
                                    <Pencil size={12} />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  onClick={() => openAllotModal(a)}
                                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#D2D7DF] px-2.5 py-1 text-[11.5px] font-semibold text-[#475265] transition-colors hover:border-[#1559C7]/50 hover:bg-[#1559C7]/[0.04] hover:text-[#1559C7] ${FOCUS}`}
                                >
                                  <UserPlus size={11} /> Allot
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}

          <p className="px-1 text-right text-[11.5px] text-[#677285]">
            <RowCount shown={filtered.length} total={allocations.length} noun="records" />
          </p>
        </div>
      )}

      {/* Allot modal — the single path for filling an Olympiad ID. The class and
          the code come from the row that was clicked, so neither is asked for. */}
      {allotRow && (
        <ModalShell
          eyebrow="Allot student"
          title={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-mono">{allotRow.code}</span>
              {/* The class is the school's check that they opened the right
                  row, so it is a chip rather than muted trailing text. */}
              <span className="rounded-md bg-[#1559C7]/[0.10] px-2 py-0.5 text-[12px] font-semibold text-[#1559C7]">
                {allotRow.className || allotRow.classCode || 'Unknown class'}
              </span>
            </span>
          }
          onClose={closeAllotModal}
          maxWidth="max-w-sm"
        >
          {allotSuccess ? (
            <div className="space-y-4 p-5 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#1D7A3A]/10">
                <CheckCircle2 className="h-6 w-6 text-[#1D7A3A]" />
              </div>
              <div>
                <p className="text-[14.5px] font-semibold text-[#0F1B2D]">Student allotted</p>
                <p className="mt-0.5 text-[12px] text-[#677285]">Share these login details with the student</p>
              </div>
              <dl className="space-y-1.5 rounded-lg border border-[#E6E8EC] bg-[#F8F9FB] p-3 text-left">
                {[
                  ['Olympiad ID', allotSuccess.code],
                  ['User ID', allotSuccess.userId],
                  ['Password', allotSuccess.password],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-3 text-[12px]">
                    <dt className="text-[#677285]">{k}</dt>
                    <dd className="select-all font-mono font-semibold text-[#0F1B2D]">{v}</dd>
                  </div>
                ))}
              </dl>
              {/* One line per channel that was attempted, so a partial
                  delivery (SMS through, email bounced) reads as exactly that
                  instead of a single verdict for both. */}
              <div className="space-y-1.5">
                {(allotSuccess.smsSent || allotSuccess.smsError) && (
                  allotSuccess.smsSent ? (
                    <p className="flex items-start gap-1.5 rounded-lg bg-[#1D7A3A]/10 px-3 py-2 text-left text-[12px] text-[#1D7A3A]">
                      <CheckCircle2 size={13} className="mt-0.5 flex-shrink-0" />
                      Credentials sent by SMS to {allotSuccess.phone}.
                    </p>
                  ) : (
                    <p className="flex items-start gap-1.5 rounded-lg bg-[#B42323]/10 px-3 py-2 text-left text-[12px] text-[#B42323]">
                      <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
                      Could not send SMS ({allotSuccess.smsError || 'gateway error'}).
                    </p>
                  )
                )}
                {(allotSuccess.emailSent || allotSuccess.emailError) && (
                  allotSuccess.emailSent ? (
                    <p className="flex items-start gap-1.5 rounded-lg bg-[#1D7A3A]/10 px-3 py-2 text-left text-[12px] text-[#1D7A3A]">
                      <CheckCircle2 size={13} className="mt-0.5 flex-shrink-0" />
                      Credentials emailed to {allotSuccess.email}.
                    </p>
                  ) : (
                    <p className="flex items-start gap-1.5 rounded-lg bg-[#B42323]/10 px-3 py-2 text-left text-[12px] text-[#B42323]">
                      <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
                      Could not email credentials ({allotSuccess.emailError || 'mail error'}).
                    </p>
                  )
                )}
                {!allotSuccess.smsSent && !allotSuccess.emailSent && (
                  <p className="rounded-lg bg-[#F8F9FB] px-3 py-2 text-left text-[12px] text-[#475265]">
                    Nothing reached the student — note these details down and share them manually.
                  </p>
                )}
              </div>
              <button onClick={closeAllotModal} className={`cursor-pointer ${BTN_PRIMARY} w-full`}>Done</button>
            </div>
          ) : allotStep === 'deliver' ? (
            <div className="space-y-3 p-5">
              <p className="text-[12.5px] leading-snug text-[#475265]">
                Choose how {allotName.trim() || 'the student'} receives their login details.
                They are also shown here once the ID is allotted.
              </p>
              <div className="space-y-2">
                {/* Email is only offerable when an address was filled in on the
                    previous step, so the disabled state explains itself rather
                    than looking like a permission problem. */}
                <label className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 ${FOCUS} ${!allotEmail.trim() ? 'cursor-not-allowed border-[#E6E8EC] bg-[#F8F9FB] opacity-70' : sendEmail ? 'cursor-pointer border-[#1559C7] bg-[#1559C7]/[0.05]' : 'cursor-pointer border-[#E6E8EC] bg-white'}`}>
                  <input
                    type="checkbox" checked={sendEmail} disabled={!allotEmail.trim()}
                    onChange={e => { setSendEmail(e.target.checked); setAllotError(''); }}
                    className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-[#1559C7] disabled:cursor-not-allowed"
                  />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0F1B2D]">
                      <Mail size={13} className="text-[#677285]" /> Send by email
                    </span>
                    <span className="mt-0.5 block truncate text-[11.5px] text-[#677285]">
                      {allotEmail.trim() || 'No email address given'}
                    </span>
                  </span>
                </label>
                {/* Phone is mandatory on the details step, so SMS is always
                    offerable — the route for families without an email. */}
                <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 ${FOCUS} ${sendSms ? 'border-[#1559C7] bg-[#1559C7]/[0.05]' : 'border-[#E6E8EC] bg-white'}`}>
                  <input
                    type="checkbox" checked={sendSms}
                    onChange={e => { setSendSms(e.target.checked); setAllotError(''); }}
                    className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-[#1559C7]"
                  />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0F1B2D]">
                      <MessageSquare size={13} className="text-[#677285]" /> Send by SMS
                    </span>
                    <span className="mt-0.5 block truncate text-[11.5px] text-[#677285]">
                      {allotPhone.trim()}
                    </span>
                  </span>
                </label>
              </div>
              {allotError && (
                <p className="flex items-center gap-1.5 text-[12px] text-[#B42323]" role="alert">
                  <AlertCircle size={12} /> {allotError}
                </p>
              )}
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => { setAllotStep('details'); setAllotError(''); }}
                  disabled={allotting}
                  className={`cursor-pointer ${BTN_SECONDARY} flex-1`}
                >
                  Back
                </button>
                <button onClick={handleAllot} disabled={allotting} className={`cursor-pointer ${BTN_PRIMARY} flex-1`}>
                  {allotting ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}
                  Send &amp; Allot
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 p-5">
              <div>
                <label htmlFor="allot-name" className={LABEL}>Student name <span className="text-[#B42323]">*</span></label>
                <input
                  id="allot-name" type="text" placeholder="Full name" value={allotName}
                  onChange={e => setAllotName(e.target.value)} autoFocus className={INPUT}
                />
              </div>
              <div>
                <label htmlFor="allot-guardian-name" className={LABEL}>Parent/Guardian name <span className="text-[#B42323]">*</span></label>
                <input
                  id="allot-guardian-name" type="text" placeholder="Parent or guardian's full name" value={allotGuardianName}
                  onChange={e => setAllotGuardianName(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && goToDeliveryStep()}
                  className={INPUT}
                />
              </div>
              <div>
                <label htmlFor="allot-phone" className={LABEL}>Phone number <span className="text-[#B42323]">*</span></label>
                <div className="relative">
                  <Phone size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#98A1B2]" />
                  <input
                    id="allot-phone" type="tel" placeholder="10-digit mobile" value={allotPhone}
                    onChange={e => setAllotPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    onKeyDown={e => e.key === 'Enter' && goToDeliveryStep()}
                    className={`${INPUT} pl-8`}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="allot-email" className={LABEL}>Email address <span className="font-normal text-[#98A1B2]">(optional)</span></label>
                <div className="relative">
                  <Mail size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#98A1B2]" />
                  <input
                    id="allot-email" type="email" placeholder="student@example.com" value={allotEmail}
                    onChange={e => setAllotEmail(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && goToDeliveryStep()}
                    className={`${INPUT} pl-8`}
                  />
                </div>
                {!allotEmail.trim() && (
                  <p className="mt-1.5 flex items-start gap-1.5 text-[11.5px] leading-snug text-[#A1530A]">
                    <AlertCircle size={12} className="mt-[1px] flex-shrink-0" />
                    If you skip the email, you will have to share the login details with the student yourself.
                  </p>
                )}
              </div>
              {allotError && (
                <p className="flex items-center gap-1.5 text-[12px] text-[#B42323]" role="alert">
                  <AlertCircle size={12} /> {allotError}
                </p>
              )}
              {/* Warm tint: this note tells the school something will happen
                  on submit, so it should read as a heads-up rather than as
                  another neutral panel. Line-height is snug rather than relaxed
                  — at two lines the block otherwise stands as tall as an input
                  field, which overstates a passive note. */}
              <p className="rounded-lg border border-[#A1530A]/25 bg-[#A1530A]/[0.08] px-3 py-2 text-[12px] leading-snug text-[#A1530A]">
                A login account and password are created automatically for this ID.
              </p>
              <div className="flex gap-2 pt-1">
                <button onClick={closeAllotModal} className={`cursor-pointer ${BTN_SECONDARY} flex-1`}>Cancel</button>
                <button onClick={goToDeliveryStep} className={`cursor-pointer ${BTN_PRIMARY} flex-1`}>
                  <UserPlus size={14} />
                  Allot
                </button>
              </div>
            </div>
          )}
        </ModalShell>
      )}

      {/* Edit App Account Modal */}
      {editAppModal && (
        <ModalShell
          eyebrow="Edit student details"
          title={<span className="font-mono">{editAppModal.code}</span>}
          onClose={closeEditAppModal}
          maxWidth="max-w-sm"
        >
          {resendResult ? (
            <div className="space-y-4 p-5 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#1D7A3A]/10">
                <CheckCircle2 className="h-6 w-6 text-[#1D7A3A]" />
              </div>
              <div>
                <p className="text-[14.5px] font-semibold text-[#0F1B2D]">New login details created</p>
                <p className="mt-0.5 text-[12px] text-[#677285]">The old password no longer works</p>
              </div>
              <dl className="space-y-1.5 rounded-lg border border-[#E6E8EC] bg-[#F8F9FB] p-3 text-left">
                {[
                  ['Olympiad ID', editAppModal.code],
                  ['User ID', resendResult.userId],
                  ['Password', resendResult.password],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-3 text-[12px]">
                    <dt className="text-[#677285]">{k}</dt>
                    <dd className="select-all font-mono font-semibold text-[#0F1B2D]">{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="space-y-1.5">
                {(resendResult.smsSent || resendResult.smsError) && (
                  resendResult.smsSent ? (
                    <p className="flex items-start gap-1.5 rounded-lg bg-[#1D7A3A]/10 px-3 py-2 text-left text-[12px] text-[#1D7A3A]">
                      <CheckCircle2 size={13} className="mt-0.5 flex-shrink-0" />
                      Sent by SMS to {resendResult.phone}.
                    </p>
                  ) : (
                    <p className="flex items-start gap-1.5 rounded-lg bg-[#B42323]/10 px-3 py-2 text-left text-[12px] text-[#B42323]">
                      <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
                      Could not send SMS ({resendResult.smsError || 'gateway error'}).
                    </p>
                  )
                )}
                {(resendResult.emailSent || resendResult.emailError) && (
                  resendResult.emailSent ? (
                    <p className="flex items-start gap-1.5 rounded-lg bg-[#1D7A3A]/10 px-3 py-2 text-left text-[12px] text-[#1D7A3A]">
                      <CheckCircle2 size={13} className="mt-0.5 flex-shrink-0" />
                      Emailed to {resendResult.email}.
                    </p>
                  ) : (
                    <p className="flex items-start gap-1.5 rounded-lg bg-[#B42323]/10 px-3 py-2 text-left text-[12px] text-[#B42323]">
                      <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
                      Could not send email ({resendResult.emailError || 'mail error'}).
                    </p>
                  )
                )}
                {!resendResult.smsSent && !resendResult.emailSent && (
                  <p className="rounded-lg bg-[#F8F9FB] px-3 py-2 text-left text-[12px] text-[#475265]">
                    Nothing reached the student — note these details down and share them manually.
                  </p>
                )}
              </div>
              <button onClick={closeEditAppModal} className={`cursor-pointer ${BTN_PRIMARY} w-full`}>Done</button>
            </div>
          ) : resendStep ? (
          <div className="space-y-3 p-5">
            {resendJustUpdated && (
              <p className="flex items-center gap-1.5 rounded-lg bg-[#1D7A3A]/10 px-3 py-2 text-[12px] text-[#1D7A3A]">
                <CheckCircle2 size={13} className="flex-shrink-0" /> Details updated.
              </p>
            )}
            <p className="text-[12.5px] leading-snug text-[#475265]">
              Send new login details to {editAppModal.name || 'the student'}?
            </p>
            <div className="space-y-2">
              <label className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 ${FOCUS} ${resendSms ? 'cursor-pointer border-[#1559C7] bg-[#1559C7]/[0.05]' : 'cursor-pointer border-[#E6E8EC] bg-white'}`}>
                <input
                  type="checkbox" checked={resendSms}
                  onChange={e => { setResendSms(e.target.checked); setEditAppError(''); }}
                  className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-[#1559C7]"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0F1B2D]">
                    <MessageSquare size={13} className="text-[#677285]" /> Send by SMS
                  </span>
                  <span className="mt-0.5 block truncate text-[11.5px] text-[#677285]">{editAppModal.phone}</span>
                </span>
              </label>
              <label className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 ${FOCUS} ${!editAppModal.email ? 'cursor-not-allowed border-[#E6E8EC] bg-[#F8F9FB] opacity-70' : resendEmail ? 'cursor-pointer border-[#1559C7] bg-[#1559C7]/[0.05]' : 'cursor-pointer border-[#E6E8EC] bg-white'}`}>
                <input
                  type="checkbox" checked={resendEmail} disabled={!editAppModal.email}
                  onChange={e => { setResendEmail(e.target.checked); setEditAppError(''); }}
                  className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-[#1559C7] disabled:cursor-not-allowed"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0F1B2D]">
                    <Mail size={13} className="text-[#677285]" /> Send by email
                  </span>
                  <span className="mt-0.5 block truncate text-[11.5px] text-[#677285]">
                    {editAppModal.email || 'No email address saved'}
                  </span>
                </span>
              </label>
            </div>
            <p className="rounded-lg border border-[#A1530A]/25 bg-[#A1530A]/[0.08] px-3 py-2 text-[12px] leading-snug text-[#A1530A]">
              A new password will be created. The old password stops working, and the student sets their own on first login.
            </p>
            {editAppError && (
              <p className="flex items-center gap-1.5 text-[12px] text-[#B42323]" role="alert">
                <AlertCircle size={12} /> {editAppError}
              </p>
            )}
            <div className="flex gap-2 pt-1">
              <button
                onClick={resendJustUpdated ? closeEditAppModal : () => { setResendStep(false); setEditAppError(''); }}
                disabled={resending}
                className={`cursor-pointer ${BTN_SECONDARY} flex-1`}
              >
                {resendJustUpdated ? 'Skip' : 'Back'}
              </button>
              <button onClick={handleResend} disabled={resending} className={`cursor-pointer ${BTN_PRIMARY} flex-1`}>
                {resending ? <Loader2 size={14} className="animate-spin" /> : <MessageSquare size={14} />}
                Send
              </button>
            </div>
          </div>
          ) : confirmRemove ? (
          <div className="space-y-3.5 p-5">
            <p className="text-[13.5px] font-semibold text-[#0F1B2D]">Remove this allotment?</p>
            <ul className="list-disc space-y-1 pl-4 text-[12.5px] leading-snug text-[#475265]">
              <li>The ID goes back to <b>Pending</b>, so you can allot it to the right student.</li>
              <li>The student&apos;s app login (User ID + password) keeps working, but only as a general app account, no longer linked to this Olympiad ID.</li>
            </ul>
            {removeLock === undefined ? (
              <p className="flex items-center gap-1.5 text-[12px] text-[#677285]">
                <Loader2 size={12} className="animate-spin" /> Checking whether it can be removed…
              </p>
            ) : removeLock ? (
              <p className="flex items-start gap-1.5 rounded-lg bg-[#F8F9FB] px-3 py-2 text-[12px] leading-snug text-[#475265]">
                <Lock size={12} className="mt-[2px] flex-shrink-0" /> {removeLock}
              </p>
            ) : null}
            {editAppError && (
              <p className="flex items-center gap-1.5 text-[12px] text-[#B42323]" role="alert">
                <AlertCircle size={12} /> {editAppError}
              </p>
            )}
            <div className="flex gap-2">
              <button onClick={() => { setConfirmRemove(false); setEditAppError(''); }} className={`cursor-pointer ${BTN_SECONDARY} flex-1`}>Back</button>
              <button
                onClick={handleRemove}
                disabled={removing || removeLock !== null}
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#B42323] px-3 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-[#9A1D1D] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {removing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                Remove allotment
              </button>
            </div>
          </div>
          ) : (
          <div className="space-y-3.5 p-5">
            {editAppModal.hasAppUser && (<>
            <div>
              <label htmlFor="edit-name" className={LABEL}>Student name</label>
              <input
                id="edit-name" type="text" placeholder="Enter student full name"
                value={editAppName} onChange={e => setEditAppName(e.target.value)}
                autoFocus className={INPUT}
              />
            </div>
            <div>
              <label htmlFor="edit-phone" className={LABEL}>Phone number</label>
              <div className="relative">
                <Phone size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#98A1B2]" />
                <input
                  id="edit-phone" type="tel" placeholder="10-digit mobile" value={editAppPhone}
                  onChange={e => setEditAppPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  onKeyDown={e => e.key === 'Enter' && handleEditApp()}
                  className={`${INPUT} pl-8`}
                />
              </div>
            </div>
            <div>
              <label htmlFor="edit-email" className={LABEL}>Email address <span className="font-normal text-[#98A1B2]">(optional)</span></label>
              <div className="relative">
                <Mail size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#98A1B2]" />
                <input
                  id="edit-email" type="email" placeholder="student@example.com" value={editAppEmail}
                  onChange={e => setEditAppEmail(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleEditApp()}
                  className={`${INPUT} pl-8`}
                />
              </div>
            </div>
            </>)}
            {editAppError && (
              <p className="flex items-center gap-1.5 text-[12px] text-[#B42323]" role="alert">
                <AlertCircle size={12} /> {editAppError}
              </p>
            )}
            {editAppModal.hasAppUser && (
              <p className="rounded-lg border border-[#A1530A]/25 bg-[#A1530A]/[0.08] px-3 py-2 text-[12px] leading-snug text-[#A1530A]">
                This updates the student&apos;s app account. The login password stays unchanged.
              </p>
            )}
            {!editAppModal.hasAppUser && (
              <p className="text-[12.5px] leading-snug text-[#475265]">
                Allotted the wrong student? Remove this allotment and allot the ID again.
              </p>
            )}
            <div className="flex gap-2">
              <button onClick={closeEditAppModal} className={`cursor-pointer ${BTN_SECONDARY} flex-1`}>Cancel</button>
              {editAppModal.hasAppUser && (
                <button
                  onClick={() => handleEditApp()}
                  disabled={editingApp}
                  className={`cursor-pointer ${BTN_PRIMARY} flex-1`}
                >
                  {editingApp ? <Loader2 size={14} className="animate-spin" /> : <Pencil size={14} />}
                  Update
                </button>
              )}
            </div>
            {editAppModal.hasAppUser && (
              <button
                onClick={() => editAppDirty ? handleEditApp(true) : openResendStep(editAppModal.email, false)}
                disabled={editingApp}
                className={`cursor-pointer ${BTN_SECONDARY} w-full`}
              >
                <MessageSquare size={13} />
                {editAppDirty ? 'Update & send new login details' : 'Send new login details'}
              </button>
            )}
            <button
              onClick={startRemove}
              className={`flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#B42323]/30 px-3 py-2 text-[12.5px] font-semibold text-[#B42323] transition-colors hover:bg-[#B42323]/[0.06] ${FOCUS}`}
            >
              <Trash2 size={13} /> Remove allotment
            </button>
          </div>
          )}
        </ModalShell>
      )}
    </div>
  );
}
