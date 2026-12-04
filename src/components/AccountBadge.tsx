import { GraduationCap, Smartphone, School, Building2 } from 'lucide-react';
import { ACCOUNT_KIND_LABEL, type AccountKind } from '@/lib/account-kind';

const STYLE: Record<AccountKind, { cls: string; Icon: typeof School }> = {
  OLYMPIAD:        { cls: 'text-amber-700 bg-amber-50 border-amber-200',    Icon: GraduationCap },
  GENERAL:         { cls: 'text-blue-700 bg-blue-50 border-blue-200',       Icon: Smartphone },
  OLYMPIAD_SCHOOL: { cls: 'text-purple-700 bg-purple-50 border-purple-200', Icon: School },
  GENERAL_SCHOOL:  { cls: 'text-teal-700 bg-teal-50 border-teal-200',       Icon: Building2 },
};

export default function AccountBadge({ kind }: { kind: AccountKind }) {
  const { cls, Icon } = STYLE[kind];
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-bold border px-2 py-0.5 whitespace-nowrap ${cls}`}>
      <Icon size={10} />{ACCOUNT_KIND_LABEL[kind]}
    </span>
  );
}
