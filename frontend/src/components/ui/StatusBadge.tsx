import { cn } from '@/lib/cn';
import { STATUS_LABELS } from '@/lib/format';
import type { AppointmentStatus } from '@/types/api';

const styles: Record<AppointmentStatus, string> = {
  pending: 'bg-[#F6EBD3] text-[#7A4F00] border-[#E6D3A8]',
  confirmed: 'bg-[#E3EDE4] text-[#2F5A3E] border-[#C5D9C8]',
  completed: 'bg-[#E3E8EE] text-[#34475C] border-[#C9D3DE]',
  cancelled: 'bg-[#F3E1DE] text-[#8B3A3A] border-[#E3C3BE]',
  no_show: 'bg-[#ECE6DE] text-[#5E4F40] border-[#D9CDBF]',
};

const dots: Record<AppointmentStatus, string> = {
  pending: 'bg-[#B57A0A]',
  confirmed: 'bg-[#3F7A53]',
  completed: 'bg-[#4A6480]',
  cancelled: 'bg-[#A64B4B]',
  no_show: 'bg-[#7D6A56]',
};

export function StatusBadge({ status, className }: { status: AppointmentStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium',
        styles[status],
        className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', dots[status])} aria-hidden="true" />
      {STATUS_LABELS[status]}
    </span>
  );
}

export const statusBlockStyles: Record<AppointmentStatus, string> = {
  pending: 'border-l-[#B57A0A] bg-[#FBF3E2]',
  confirmed: 'border-l-[#3F7A53] bg-[#EEF4EF]',
  completed: 'border-l-[#4A6480] bg-[#EEF1F5]',
  cancelled: 'border-l-[#A64B4B] bg-[#F7ECEA] opacity-70',
  no_show: 'border-l-[#7D6A56] bg-[#F2EEE8]',
};
