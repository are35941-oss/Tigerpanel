import { Crown, Shield } from 'lucide-react';
import { UserRole } from '../types';

export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M18 2.5L31.5 10.25V25.75L18 33.5L4.5 25.75V10.25L18 2.5Z"
        fill="#0D1627"
        stroke="#00F0FF"
        strokeWidth="1.75"
      />
      <path
        d="M11.5 12.5L15.2 23.5M18 10.5V25.5M24.5 12.5L20.8 23.5"
        stroke="#00F0FF"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M14.5 9.2L18 7.2L21.5 9.2"
        stroke="#FFD700"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function RoleBadge({ role, isOwner }: { role: UserRole; isOwner?: boolean }) {
  if (role === 'OWNER' || isOwner) {
    return (
      <span
        data-testid="owner-badge"
        className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold tracking-wide bg-[#FFD700]/15 text-[#FFD700] border border-[#FFD700]/40 whitespace-nowrap shrink-0"
      >
        <Crown className="w-3 h-3" aria-hidden="true" />
        OWNER
      </span>
    );
  }
  if (role === 'ADMIN') {
    return (
      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold tracking-wide bg-[#00F0FF]/12 text-[#00F0FF] border border-[#00F0FF]/35 whitespace-nowrap shrink-0">
        <Shield className="w-3 h-3" aria-hidden="true" />
        ADMIN
      </span>
    );
  }
  return (
    <span className="text-xs font-medium text-slate-400 whitespace-nowrap shrink-0">
      User
    </span>
  );
}
