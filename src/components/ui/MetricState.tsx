'use client';

import React from 'react';
import { Info } from 'lucide-react';

/**
 * "N/A" with an explanatory subtext directly below it (e.g. "Chưa có dữ liệu CRM",
 * "Lỗi nhập dữ liệu CRM", "Chưa đặt KPI", "Đang lấy mẫu"). Never renders 0.
 */
export function NAValue({
  subtext,
  tone = 'muted',
  className = '',
  valueClassName = '',
}: {
  subtext?: string | null;
  tone?: 'muted' | 'warning';
  className?: string;
  valueClassName?: string;
}) {
  return (
    <span className={`inline-flex flex-col leading-tight ${className}`}>
      <span className={valueClassName || 'font-bold text-slate-400'}>N/A</span>
      {subtext && (
        <span
          className={`text-3xs font-semibold ${tone === 'warning' ? 'text-amber-400' : 'text-slate-500'}`}
          data-testid="na-subtext"
        >
          {subtext}
        </span>
      )}
    </span>
  );
}

/** Small info icon with a hover/focus tooltip (also exposed via title/aria-label). */
export function InfoTip({ text, className = '' }: { text: string; className?: string }) {
  return (
    <span className={`relative inline-flex align-middle group ${className}`}>
      <span
        tabIndex={0}
        role="img"
        aria-label={text}
        title={text}
        className="inline-flex text-slate-500 hover:text-slate-300 focus:text-slate-300 focus:outline-none cursor-help"
      >
        <Info className="w-3 h-3" />
      </span>
      <span
        role="tooltip"
        className="pointer-events-none absolute left-1/2 top-full z-50 mt-1.5 w-72 -translate-x-1/2 rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-left text-3xs font-medium normal-case tracking-normal leading-relaxed text-slate-300 opacity-0 shadow-xl transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}
