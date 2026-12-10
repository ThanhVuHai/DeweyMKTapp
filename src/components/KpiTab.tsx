'use client';

import React from 'react';
import { Target, Plus, Trash2, Calendar, ShieldAlert, Pencil } from 'lucide-react';
import { formatVND } from '@/lib/metrics';
import {
  CAMPUS_SCOPE_GRADE,
  CAMPUS_SCOPE_SOURCE,
  CONFIGURED_CAMPUSES,
  CONFIGURED_GRADES,
  formatGradeLabel,
  isCampusWideGrade,
  isCampusWideSource,
  mergeAndSortGrades,
  summarizeCampusKpiAllocation,
} from '@/lib/kpiScope';
import type { KpiTarget } from '@prisma/client';

interface KpiTabProps {
  currentRole: string;
  triggerRefresh: number;
  onRefresh: () => void;
}

type KpiScopeMode = 'campus' | 'grade';

export default function KpiTab({ currentRole, triggerRefresh, onRefresh }: KpiTabProps) {
  const [kpis, setKpis] = React.useState<KpiTarget[]>([]);
  const [availableGrades, setAvailableGrades] = React.useState<string[]>([...CONFIGURED_GRADES]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Form states — default to "KPI chung cơ sở"
  const [scope, setScope] = React.useState<KpiScopeMode>('campus');
  const [month, setMonth] = React.useState(() => new Date().getMonth() + 1);
  const [year, setYear] = React.useState(() => new Date().getFullYear());
  const [campus, setCampus] = React.useState('CG');
  const [grade, setGrade] = React.useState('G6');
  const [source, setSource] = React.useState(CAMPUS_SCOPE_SOURCE);

  const [targetLeads, setTargetLeads] = React.useState(60);
  const [targetQL, setTargetQL] = React.useState(20);
  const [targetWL, setTargetWL] = React.useState(0);
  const [monthlyBudget, setMonthlyBudget] = React.useState(20000000);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    async function fetchKpisAndGrades() {
      setLoading(true);
      setError(null);
      try {
        const [kpiRes, gradeRes] = await Promise.all([
          fetch('/api/kpis'),
          fetch('/api/filters/grades'),
        ]);
        const result = (await kpiRes.json()) as { kpis?: KpiTarget[]; error?: string };
        if (result.error) {
          setError(result.error);
        } else {
          setKpis(result.kpis || []);
        }

        if (gradeRes.ok) {
          const gradeData = (await gradeRes.json()) as { grades?: string[] };
          if (Array.isArray(gradeData.grades)) {
            setAvailableGrades(mergeAndSortGrades(gradeData.grades));
          }
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to fetch KPIs';
        setError(message);
      } finally {
        setLoading(false);
      }
    }
    fetchKpisAndGrades();
  }, [triggerRefresh]);

  // Load the saved values for the selected month/year/campus/scope/grade/source.
  // Adjusts state during render when the selection (or the saved row) changes, instead of
  // calling setState inside an effect. A new selection with no saved row resets to 0 so
  // a campus target is never carried over into a grade allocation by accident.
  const formTargetGrade = scope === 'campus' ? CAMPUS_SCOPE_GRADE : grade;
  const formTargetSource = scope === 'campus' ? CAMPUS_SCOPE_SOURCE : source;
  const savedForSelection = kpis.find(
    k =>
      k.month === month &&
      k.year === year &&
      k.campus === campus &&
      k.grade.toUpperCase() === formTargetGrade.toUpperCase() &&
      k.source.toUpperCase() === formTargetSource.toUpperCase()
  );
  const selectionKey = [
    month,
    year,
    campus,
    formTargetGrade,
    formTargetSource,
    savedForSelection ? `${savedForSelection.id}@${String(savedForSelection.updatedAt)}` : 'none',
  ].join('|');
  const [loadedSelectionKey, setLoadedSelectionKey] = React.useState<string | null>(null);
  if (!loading && loadedSelectionKey !== selectionKey) {
    setLoadedSelectionKey(selectionKey);
    setTargetLeads(savedForSelection?.targetLeads ?? 0);
    setTargetQL(savedForSelection?.targetQualifiedLeads ?? 0);
    setTargetWL(savedForSelection?.targetWl ?? 0);
    setMonthlyBudget(savedForSelection?.monthlyBudget ?? 0);
  }

  const handleEdit = (k: KpiTarget) => {
    setMonth(k.month);
    setYear(k.year);
    setCampus(k.campus);
    if (isCampusWideGrade(k.grade)) {
      setScope('campus');
      setSource(k.source || CAMPUS_SCOPE_SOURCE);
    } else {
      setScope('grade');
      setGrade(k.grade);
      setSource(k.source || CAMPUS_SCOPE_SOURCE);
    }
    setTargetLeads(k.targetLeads);
    setTargetQL(k.targetQualifiedLeads);
    setTargetWL(k.targetWl);
    setMonthlyBudget(k.monthlyBudget);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!['admin', 'manager'].includes(currentRole)) {
      alert('Tài khoản của bạn không có quyền ghi cấu hình KPI.');
      return;
    }

    const effectiveGrade = scope === 'campus' ? CAMPUS_SCOPE_GRADE : grade;
    const effectiveSource = scope === 'campus' ? CAMPUS_SCOPE_SOURCE : source;

    setSubmitting(true);
    try {
      const res = await fetch('/api/kpis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month,
          year,
          campus,
          scope,
          grade: effectiveGrade,
          source: effectiveSource,
          targetLeads,
          targetQualifiedLeads: targetQL,
          targetWl: targetWL,
          monthlyBudget,
        }),
      });

      const result = await res.json();
      if (result.success) {
        onRefresh();
        alert('Cấu hình KPI Target được lưu thành công!');
      } else {
        alert(result.error || 'Failed to save KPI');
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      alert('Error: ' + message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!['admin', 'manager'].includes(currentRole)) {
      alert('Tài khoản của bạn không có quyền xóa KPI Target.');
      return;
    }
    if (!confirm('Bạn có chắc chắn muốn xóa mục tiêu KPI này?')) return;

    try {
      const res = await fetch(`/api/kpis/${id}`, { method: 'DELETE' });
      const result = await res.json();
      if (result.success) {
        onRefresh();
      } else {
        alert(result.error || 'Failed to delete KPI');
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      alert('Error: ' + message);
    }
  };

  const canWrite = ['admin', 'manager'].includes(currentRole);

  // Official campus-level totals for selected month/year (never sum grade targets into campus totals)
  const kpisForPeriod = kpis.filter(k => k.month === month && k.year === year);
  const campusLevelTargetsForPeriod = kpisForPeriod.filter(
    k => isCampusWideGrade(k.grade) && isCampusWideSource(k.source)
  );
  // Allocation of the selected campus's official target to grades (target split, not performance)
  const allocation = summarizeCampusKpiAllocation({
    kpiTargets: kpisForPeriod,
    campus,
    allGrades: availableGrades,
  });
  const officialCampusLeadsTotal = campusLevelTargetsForPeriod.reduce(
    (sum, k) => sum + k.targetLeads,
    0
  );
  const officialCampusQlTotal = campusLevelTargetsForPeriod.reduce(
    (sum, k) => sum + k.targetQualifiedLeads,
    0
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* KPI Form Add / Edit (Only for Admin/Manager) */}
      <div className="bg-slate-900/60 border border-slate-800/80 p-6 rounded-3xl shadow-xl space-y-4">
        <div>
          <h3 className="font-extrabold text-lg text-slate-200 flex items-center">
            <Target className="w-5 h-5 text-indigo-400 mr-2" /> Thiết lập mục tiêu KPI
          </h3>
          <p className="text-xs text-slate-500">
            Mỗi cơ sở có 1 KPI tháng chính thức cho Leads &amp; QLeads (KPI chung cơ sở)
          </p>
        </div>

        {!canWrite && (
          <div className="p-3.5 bg-rose-950/20 border border-rose-500/20 rounded-xl text-3xs text-rose-300 flex items-center space-x-2">
            <ShieldAlert className="w-4.5 h-4.5 shrink-0" />
            <span>Chỉ Manager hoặc Admin mới có quyền cập nhật KPI.</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* Scope Selector */}
          <div>
            <label className="text-slate-400 text-3xs font-semibold block mb-1.5 uppercase">
              Phạm vi KPI
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setScope('campus');
                  setSource(CAMPUS_SCOPE_SOURCE);
                }}
                className={`py-2 px-3 rounded-xl font-bold border text-2xs transition-colors ${
                  scope === 'campus'
                    ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200'
                    : 'bg-slate-950/40 border-slate-850 text-slate-400 hover:text-slate-200'
                }`}
              >
                KPI chung cơ sở
              </button>
              <button
                type="button"
                onClick={() => setScope('grade')}
                className={`py-2 px-3 rounded-xl font-bold border text-2xs transition-colors ${
                  scope === 'grade'
                    ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200'
                    : 'bg-slate-950/40 border-slate-850 text-slate-400 hover:text-slate-200'
                }`}
              >
                Phân bổ theo khối (Tuỳ chọn)
              </button>
            </div>
            <p className="text-3xs text-slate-500 mt-1.5">
              {scope === 'campus'
                ? 'Áp dụng chung cho toàn cơ sở (bao gồm mọi khối và lead chưa gắn khối). Không cộng dồn từ KPI khối.'
                : 'Phân bổ một phần KPI chung cơ sở cho khối này. Lưu phân bổ khối không thay đổi KPI chung cơ sở.'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">Tháng (Month)</label>
              <select
                value={month}
                onChange={e => setMonth(Number(e.target.value))}
                disabled={!canWrite}
                className="w-full px-3 py-2 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                  <option key={m} value={m}>Tháng {m}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">Năm (Year)</label>
              <select
                value={year}
                onChange={e => setYear(Number(e.target.value))}
                disabled={!canWrite}
                className="w-full px-3 py-2 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none"
              >
                <option value={2026}>2026</option>
                <option value={2027}>2027</option>
              </select>
            </div>
          </div>

          <div className={`grid gap-2.5 ${scope === 'campus' ? 'grid-cols-1' : 'grid-cols-3'}`}>
            <div>
              <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">Cơ sở</label>
              <select
                value={campus}
                onChange={e => setCampus(e.target.value)}
                disabled={!canWrite}
                className="w-full px-2.5 py-2 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none text-2xs"
              >
                {CONFIGURED_CAMPUSES.map(c => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>

            {scope === 'grade' && (
              <>
                <div>
                  <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">Khối</label>
                  <select
                    value={grade}
                    onChange={e => setGrade(e.target.value)}
                    disabled={!canWrite}
                    className="w-full px-2.5 py-2 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none text-2xs"
                  >
                    {availableGrades.map(g => (
                      <option key={g} value={g}>
                        {formatGradeLabel(g)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">Nguồn</label>
                  <select
                    value={source}
                    onChange={e => setSource(e.target.value)}
                    disabled={!canWrite}
                    className="w-full px-2.5 py-2 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none text-2xs"
                  >
                    <option value={CAMPUS_SCOPE_SOURCE}>Tất cả nguồn</option>
                    <option value="LeadAds">LeadAds</option>
                    <option value="Messenger">Messenger</option>
                    <option value="Conversion">Conversion</option>
                  </select>
                </div>
              </>
            )}
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-850">
            <div>
              <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">Ngân sách tháng (VND)</label>
              <input
                type="number"
                value={monthlyBudget}
                onChange={e => setMonthlyBudget(Number(e.target.value))}
                disabled={!canWrite}
                className="w-full px-3 py-2 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">Target Leads</label>
                <input
                  type="number"
                  value={targetLeads}
                  onChange={e => setTargetLeads(Number(e.target.value))}
                  disabled={!canWrite}
                  className="w-full px-2.5 py-2 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none text-2xs"
                />
              </div>
              <div>
                <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">Target QL</label>
                <input
                  type="number"
                  value={targetQL}
                  onChange={e => setTargetQL(Number(e.target.value))}
                  disabled={!canWrite}
                  className="w-full px-2.5 py-2 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none text-2xs"
                />
              </div>
              <div>
                <label className="text-slate-400 text-3xs font-semibold block mb-1 uppercase">Target WL</label>
                <input
                  type="number"
                  value={targetWL}
                  onChange={e => setTargetWL(Number(e.target.value))}
                  disabled={!canWrite}
                  className="w-full px-2.5 py-2 bg-slate-950/40 border border-slate-850 rounded-xl text-slate-200 focus:outline-none text-2xs"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !canWrite}
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold rounded-xl shadow-lg transition-colors flex items-center justify-center space-x-1.5"
          >
            <Plus className="w-4 h-4" /> <span>Lưu chỉ tiêu KPI</span>
          </button>
        </form>
      </div>

      {/* KPI Listing (Right Panel) */}
      <div className="bg-slate-900/60 border border-slate-800/80 p-6 rounded-3xl shadow-xl lg:col-span-2 space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div>
            <h3 className="font-extrabold text-lg text-slate-200">Danh sách mục tiêu đã thiết lập</h3>
            <p className="text-xs text-slate-500">
              Tổng KPI chung cơ sở tháng {month.toString().padStart(2, '0')}/{year}:{' '}
              <span className="text-slate-200 font-bold">{officialCampusLeadsTotal} Leads</span> ·{' '}
              <span className="text-slate-200 font-bold">{officialCampusQlTotal} QLeads</span>
            </p>
          </div>
          <span className="text-3xs px-2.5 py-1 bg-slate-800/80 rounded-lg text-slate-400 flex items-center space-x-1">
            <Calendar className="w-3.5 h-3.5 text-indigo-400 mr-1" /> Năm học 2026-2027
          </span>
        </div>

        {/* Grade allocation of the selected campus's official target */}
        {!loading && !error && (
          <div className="bg-slate-950/40 border border-slate-850 rounded-2xl p-4 text-xs space-y-2">
            <div className="flex flex-wrap justify-between gap-2">
              <span className="font-bold text-slate-200">
                Phân bổ KPI {campus} · tháng {month.toString().padStart(2, '0')}/{year}
              </span>
              <span className="text-slate-400">
                KPI chung cơ sở:{' '}
                {allocation.official ? (
                  <span className="text-slate-100 font-bold">
                    {allocation.official.targetLeads} Leads · {allocation.official.targetQualifiedLeads} QLeads
                  </span>
                ) : (
                  <span className="text-amber-300 font-bold">Chưa đặt KPI</span>
                )}
              </span>
            </div>
            {allocation.allocations.length === 0 ? (
              <p className="text-slate-500">Chưa phân bổ KPI cho khối nào.</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {allocation.allocations.map(a => (
                  <li
                    key={a.grade}
                    className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-3xs font-semibold"
                  >
                    {formatGradeLabel(a.grade)}: {a.targetLeads} Leads · {a.targetQualifiedLeads} QLeads
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-400">
              <span>
                Đã phân bổ cho khối:{' '}
                <span className="text-slate-200 font-bold">
                  {allocation.allocatedLeads} Leads · {allocation.allocatedQualifiedLeads} QLeads
                </span>
              </span>
              <span>
                Mục tiêu các khối còn lại:{' '}
                <span className="text-slate-200 font-bold">
                  {allocation.unallocatedLeads === null
                    ? 'N/A'
                    : `${allocation.unallocatedLeads} Leads · ${allocation.unallocatedQualifiedLeads} QLeads`}
                </span>
              </span>
            </div>
            {allocation.allocations.length > 0 && allocation.remainingGrades.length > 0 && (
              <p className="text-3xs text-slate-500">
                Các khối còn lại (dùng chung mục tiêu trên, kể cả lead chưa gắn khối):{' '}
                {allocation.remainingGrades.map(formatGradeLabel).join(', ')}
              </p>
            )}
            {allocation.overAllocated && (
              <p className="text-amber-300">
                Tổng phân bổ theo khối đang vượt KPI chung cơ sở. KPI chính thức vẫn là KPI chung cơ sở.
              </p>
            )}
            {!allocation.official && allocation.allocations.length > 0 && (
              <p className="text-amber-300">
                Đã có phân bổ khối nhưng chưa có KPI chung cơ sở — đánh giá KPI cơ sở sẽ là &quot;Chưa đặt KPI&quot;.
              </p>
            )}
          </div>
        )}

        {loading ? (
          <div className="text-center py-16 text-slate-500 text-xs animate-pulse">Đang tải danh sách KPI...</div>
        ) : error ? (
          <div className="text-xs text-rose-400">{error}</div>
        ) : kpis.length === 0 ? (
          <div className="text-center py-16 text-slate-500 text-xs border border-dashed border-slate-850 rounded-2xl">
            Không tìm thấy KPI target nào. Hãy nhập dòng đầu tiên!
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[460px]">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="text-3xs text-slate-500 uppercase bg-slate-950/20 border-b border-slate-800/60">
                <tr>
                  <th className="py-3 px-4 font-semibold">Giai đoạn</th>
                  <th className="py-3 px-4 font-semibold">Cơ sở</th>
                  <th className="py-3 px-4 font-semibold">Phạm vi / Khối</th>
                  <th className="py-3 px-4 font-semibold">Nguồn</th>
                  <th className="py-3 px-4 text-right font-semibold">Ngân sách</th>
                  <th className="py-3 px-4 text-right font-semibold">Target Leads</th>
                  <th className="py-3 px-4 text-right font-semibold">QL</th>
                  {canWrite && <th className="py-3 px-4"></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40 text-slate-350">
                {kpis.map((k: KpiTarget) => {
                  const campusScoped = isCampusWideGrade(k.grade);
                  return (
                    <tr key={k.id} className="hover:bg-slate-800/10">
                      <td className="py-2.5 px-4 font-mono font-bold text-slate-200">
                        {k.month.toString().padStart(2, '0')}/{k.year}
                      </td>
                      <td className="py-2.5 px-4 font-bold text-slate-300">{k.campus}</td>
                      <td className="py-2.5 px-4">
                        {campusScoped ? (
                          <span className="px-2 py-0.5 rounded-full text-3xs font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                            KPI chung cơ sở
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-3xs font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                            Phân bổ khối ({formatGradeLabel(k.grade)})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-bold text-slate-400">
                        {k.source === CAMPUS_SCOPE_SOURCE ? 'Tất cả' : k.source}
                      </td>
                      <td className="py-2.5 px-4 text-right font-medium text-slate-200">{formatVND(k.monthlyBudget)}</td>
                      <td className="py-2.5 px-4 text-right font-black text-slate-100">{k.targetLeads}</td>
                      <td className="py-2.5 px-4 text-right">{k.targetQualifiedLeads}</td>
                      {canWrite && (
                        <td className="py-2.5 px-4 text-right space-x-1">
                          <button
                            onClick={() => handleEdit(k)}
                            className="p-1 hover:bg-indigo-500/15 text-slate-500 hover:text-indigo-300 rounded-lg transition-all"
                            title="Sửa mục tiêu"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDelete(k.id)}
                            className="p-1 hover:bg-rose-500/15 text-slate-500 hover:text-rose-400 rounded-lg transition-all"
                            title="Xóa mục tiêu"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
