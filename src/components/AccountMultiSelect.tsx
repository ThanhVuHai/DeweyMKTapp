'use client';

import React from 'react';
import { AlertTriangle, ChevronDown, Search } from 'lucide-react';

export interface AccountOption {
  accountId: string; // Meta account ID (act_...)
  accountName: string;
  currency?: string;
  status?: string | null;
}

interface AccountMultiSelectProps {
  accounts: AccountOption[];
  /** Applied selection (Meta account IDs). Empty = all accounts. */
  value: string[];
  /** Called only when the dropdown closes or "Áp dụng" is pressed, and only if the selection changed. */
  onApply: (accountIds: string[]) => void;
}

function sameSelection(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every(id => b.includes(id));
}

/** Distinct currencies of the given account IDs (an empty selection means every account). */
export function selectedCurrencies(accounts: AccountOption[], ids: string[]): string[] {
  const scope = ids.length === 0 ? accounts : accounts.filter(a => ids.includes(a.accountId));
  return Array.from(new Set(scope.map(a => a.currency).filter((c): c is string => !!c)));
}

export default function AccountMultiSelect({ accounts, value, onApply }: AccountMultiSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [pendingIds, setPendingIds] = React.useState<string[]>(value);
  const [search, setSearch] = React.useState('');
  const rootRef = React.useRef<HTMLDivElement>(null);

  const commit = React.useCallback(
    (ids: string[]) => {
      // Selecting every account is the same as no account filter
      const normalized = accounts.length > 0 && ids.length === accounts.length ? [] : ids;
      setOpen(false);
      if (!sameSelection(normalized, value)) onApply(normalized);
    },
    [accounts.length, onApply, value]
  );

  // Apply pending selection when clicking outside or pressing Escape
  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) commit(pendingIds);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') commit(pendingIds);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, pendingIds, commit]);

  const toggleOpen = () => {
    if (open) {
      commit(pendingIds);
    } else {
      setPendingIds(value);
      setSearch('');
      setOpen(true);
    }
  };

  const query = search.trim().toLowerCase();
  const visible = query
    ? accounts.filter(
        a => a.accountName.toLowerCase().includes(query) || a.accountId.toLowerCase().includes(query)
      )
    : accounts;

  const togglePending = (id: string) =>
    setPendingIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));

  const label =
    value.length === 0
      ? 'Tất cả tài khoản'
      : value.length === 1
        ? accounts.find(a => a.accountId === value[0])?.accountName || value[0]
        : `${value.length} tài khoản`;

  const appliedMixedCurrency = selectedCurrencies(accounts, value).length > 1;
  const pendingCurrencies = selectedCurrencies(accounts, pendingIds);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={appliedMixedCurrency ? 'Các tài khoản đã chọn dùng nhiều loại tiền tệ khác nhau' : undefined}
        className="flex items-center gap-1.5 text-slate-200 text-xs font-semibold focus:outline-none cursor-pointer max-w-[220px]"
      >
        <span className="truncate">{label}</span>
        {appliedMixedCurrency && <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" aria-label="Nhiều loại tiền tệ" />}
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-2 z-50 w-80 bg-slate-900 border border-slate-800 rounded-xl shadow-2xl p-3 space-y-2">
          <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5">
            <Search className="w-3.5 h-3.5 text-slate-500" />
            <input
              autoFocus
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Tìm theo tên hoặc act_..."
              aria-label="Tìm tài khoản"
              className="bg-transparent border-0 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none w-full"
            />
          </div>

          <div className="flex justify-between text-3xs font-semibold">
            <button
              type="button"
              onClick={() =>
                setPendingIds(prev => Array.from(new Set([...prev, ...visible.map(a => a.accountId)])))
              }
              className="text-indigo-300 hover:text-indigo-200"
            >
              Chọn tất cả{query ? ' (kết quả tìm)' : ''}
            </button>
            <button type="button" onClick={() => setPendingIds([])} className="text-slate-400 hover:text-slate-200">
              Bỏ chọn
            </button>
          </div>

          <ul role="listbox" aria-multiselectable="true" className="max-h-60 overflow-y-auto space-y-0.5">
            {visible.length === 0 && <li className="text-3xs text-slate-500 px-1 py-2">Không tìm thấy tài khoản.</li>}
            {visible.map(acc => {
              const checked = pendingIds.includes(acc.accountId);
              return (
                <li key={acc.accountId} role="option" aria-selected={checked}>
                  <label className="flex items-start gap-2 px-1.5 py-1.5 rounded-lg hover:bg-slate-800/60 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePending(acc.accountId)}
                      className="mt-0.5 accent-indigo-500"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs text-slate-200 truncate">{acc.accountName}</span>
                      <span className="block text-3xs text-slate-500 font-mono">
                        {acc.accountId}
                        {acc.currency ? ` · ${acc.currency}` : ''}
                        {acc.status && acc.status.toUpperCase() !== 'ACTIVE' ? ` · ${acc.status}` : ''}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>

          {pendingCurrencies.length > 1 && (
            <p className="text-3xs text-amber-300/90 flex items-start gap-1">
              <AlertTriangle className="w-3 h-3 shrink-0 mt-px" />
              Các tài khoản đã chọn dùng nhiều loại tiền tệ ({pendingCurrencies.join(', ')}); tổng chi tiêu được cộng
              trực tiếp, không quy đổi.
            </p>
          )}

          <div className="flex items-center justify-between pt-1 border-t border-slate-800">
            <span className="text-3xs text-slate-500">
              {pendingIds.length === 0 ? 'Không chọn = tất cả tài khoản' : `Đã chọn ${pendingIds.length}`}
            </span>
            <button
              type="button"
              onClick={() => commit(pendingIds)}
              className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-3xs font-bold"
            >
              Áp dụng
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
