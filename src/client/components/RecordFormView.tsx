import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Copy, RotateCcw, Save, X } from 'lucide-react';
import type { MetaData, Snapshot } from '../../shared/types';
import { LIABILITY_CATEGORY, applyLiabilitySign } from '../../shared/types';
import { api, ApiError } from '../api';
import { formatMoney, todayDateString } from '../format';

/** 负债账户按正数录入，展示时取绝对值 */
function toInputValue(category: string, storedAmount: number): number {
  return category === LIABILITY_CATEGORY ? Math.abs(storedAmount) : storedAmount;
}

interface RecordFormViewProps {
  meta: MetaData;
  editingSnapshot: Snapshot | null;
  onSaved: () => void;
  onCancelEdit: () => void;
}

export function RecordFormView({ meta, editingSnapshot, onSaved, onCancelEdit }: RecordFormViewProps) {
  const activeMembers = useMemo(() => meta.members.filter((m) => m.isActive), [meta.members]);
  const formAccounts = useMemo(() => {
    const editingItemIds = new Set(Object.keys(editingSnapshot?.items ?? {}).map(Number));
    return meta.accounts.filter((a) => a.isActive || editingItemIds.has(a.id));
  }, [meta.accounts, editingSnapshot]);

  const accountById = useMemo(() => {
    const map = new Map<number, { category: string }>();
    for (const a of meta.accounts) map.set(a.id, a);
    return map;
  }, [meta.accounts]);

  const [memberId, setMemberId] = useState<number>(
    editingSnapshot?.memberId ?? activeMembers[0]?.id ?? 0,
  );
  const [snapshotDate, setSnapshotDate] = useState<string>(
    editingSnapshot?.snapshotDate ?? todayDateString(),
  );
  const [note, setNote] = useState<string>(editingSnapshot?.note ?? '');
  const [values, setValues] = useState<Record<number, string>>({});
  const [lastSnapshot, setLastSnapshot] = useState<Snapshot | null>(null);
  const [loadingLast, setLoadingLast] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (editingSnapshot) {
      setMemberId(editingSnapshot.memberId);
      setSnapshotDate(editingSnapshot.snapshotDate);
      setNote(editingSnapshot.note || '');
      const init: Record<number, string> = {};
      for (const [accId, amt] of Object.entries(editingSnapshot.items)) {
        const acc = accountById.get(Number(accId));
        init[Number(accId)] = String(acc ? toInputValue(acc.category, amt) : amt);
      }
      setValues(init);
    } else {
      setMemberId((prev) => prev || activeMembers[0]?.id || 0);
      setSnapshotDate(todayDateString());
      setNote('');
      setValues({});
    }
  }, [editingSnapshot, activeMembers, accountById]);

  useEffect(() => {
    if (!memberId) return;
    let cancelled = false;
    setLoadingLast(true);
    api
      .getLatestSnapshot(memberId)
      .then((res) => {
        if (!cancelled) setLastSnapshot(res.snapshot);
      })
      .catch(() => {
        if (!cancelled) setLastSnapshot(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingLast(false);
      });
    return () => {
      cancelled = true;
    };
  }, [memberId]);

  const currentTotal = useMemo(() => {
    let sum = 0;
    for (const acc of formAccounts) {
      const n = Number(values[acc.id]);
      if (Number.isFinite(n)) sum += applyLiabilitySign(acc.category, n);
    }
    return Math.round((sum + Number.EPSILON) * 100) / 100;
  }, [formAccounts, values]);

  const deltaVsLast = useMemo(() => {
    if (!lastSnapshot || editingSnapshot?.id === lastSnapshot.id) return null;
    return Math.round((currentTotal - lastSnapshot.totalAmount) * 100) / 100;
  }, [currentTotal, lastSnapshot, editingSnapshot]);

  function fillFromLast() {
    if (!lastSnapshot) return;
    const next: Record<number, string> = {};
    for (const acc of formAccounts) {
      const amt = lastSnapshot.items[acc.id];
      if (amt !== undefined && amt !== 0) {
        next[acc.id] = String(toInputValue(acc.category, amt));
      }
    }
    setValues(next);
  }

  function clearAll() {
    setValues({});
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!memberId) {
      setError('请选择成员');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const items = formAccounts
        .map((acc) => {
          const raw = (values[acc.id] ?? '').trim();
          const num = raw === '' ? 0 : Number(raw);
          return { accountId: acc.id, amount: num };
        })
        .filter((item) => Number.isFinite(item.amount) && item.amount !== 0);

      if (editingSnapshot) {
        await api.updateSnapshot(editingSnapshot.id, {
          memberId,
          snapshotDate,
          note,
          items,
        });
      } else {
        await api.createSnapshot({
          memberId,
          snapshotDate,
          note,
          items,
        });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '保存失败，请重试');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-2xl mx-auto space-y-4">
      <div className="sheet p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-ink">
              {editingSnapshot ? `编辑资产记录 #${editingSnapshot.id}` : '记录新资产快照'}
            </h2>
            <p className="text-xs text-ink-faint mt-0.5">
              系统会按日期自动识别最新资产，补录历史日期不会覆盖最新状态
            </p>
          </div>
          {editingSnapshot && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="p-1.5 rounded-control text-ink-faint hover:text-ink-soft hover:bg-sheet-deep cursor-pointer"
              title="取消编辑"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* 成员 & 日期 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-ink-soft mb-1.5">成员</label>
            <div className="flex flex-wrap gap-2">
              {activeMembers.map((m) => {
                const selected = m.id === memberId;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMemberId(m.id)}
                    className={`flex-1 min-w-[88px] px-3.5 py-2 rounded-control border text-sm font-medium transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      selected
                        ? 'border-celadon bg-celadon-mist text-celadon-deep'
                        : 'border-rule bg-transparent text-ink-soft hover:bg-sheet-deep'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: m.color }} />
                    {m.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-soft mb-1.5">统计日期</label>
            <input
              type="date"
              value={snapshotDate}
              onChange={(e) => setSnapshotDate(e.target.value)}
              required
              className="w-full px-3.5 py-2 rounded-control border border-rule bg-transparent text-sm focus:border-celadon focus:ring-2 focus:ring-celadon/15 outline-none"
            />
          </div>
        </div>

        {/* 快捷操作条 */}
        {!editingSnapshot && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-sheet-deep border border-rule px-3.5 py-2.5">
            <div className="text-xs text-ink-soft">
              {loadingLast ? (
                '正在读取上次余额...'
              ) : lastSnapshot ? (
                <span>
                  上次记录（{lastSnapshot.snapshotDate}）：
                  <b className="text-ink tabular-nums">{formatMoney(lastSnapshot.totalAmount)}</b>
                </span>
              ) : (
                '该成员暂无历史记录'
              )}
            </div>
            <div className="flex items-center gap-2">
              {lastSnapshot && (
                <button
                  type="button"
                  onClick={fillFromLast}
                  className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-control bg-ink hover:bg-celadon-deep text-sheet transition cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  一键带入上次余额
                </button>
              )}
              <button
                type="button"
                onClick={clearAll}
                className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-control border border-rule bg-transparent hover:bg-sheet-deep text-ink-soft transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                清空
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 各账户余额输入 */}
      <div className="sheet p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">各账户余额（元）</h3>
          <span className="text-xs text-ink-faint">留空或填 0 表示无余额</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {formAccounts.map((acc) => {
            const lastVal = lastSnapshot?.items[acc.id];
            return (
              <div
                key={acc.id}
                className="rounded-control border border-rule px-3.5 py-2.5 focus-within:border-celadon focus-within:ring-2 focus-within:ring-celadon/15 transition bg-sheet-deep/40 focus-within:bg-sheet"
              >
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-ink-soft flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: acc.color }} />
                    {acc.name}
                    <span className="text-[10px] text-ink-faint font-normal">{acc.category}</span>
                  </label>
                  {lastVal !== undefined && !editingSnapshot && (
                    <span className="text-[11px] text-ink-faint tabular-nums">
                      上次 {toInputValue(acc.category, lastVal).toLocaleString('zh-CN')}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-sm text-ink-faint">¥</span>
                  <input
                    type="number"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={values[acc.id] ?? ''}
                    onChange={(e) => setValues((prev) => ({ ...prev, [acc.id]: e.target.value }))}
                    className="w-full bg-transparent text-base font-medium text-ink placeholder:text-ink-faint tabular-nums outline-none"
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="pt-2">
          <label className="block text-xs font-medium text-ink-soft mb-1.5">备注（可选）</label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="例如：发年终奖、定期到期转存等"
            className="w-full px-3.5 py-2 rounded-control border border-rule bg-transparent text-sm focus:border-celadon focus:ring-2 focus:ring-celadon/15 outline-none"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-control bg-cinnabar-mist/60 border border-cinnabar-mist px-4 py-3 text-sm text-cinnabar">
          {error}
        </div>
      )}

      {/* 底部实时汇总 + 提交 */}
      <div className="sticky bottom-16 sm:bottom-4 bg-ink text-sheet rounded-sheet p-4 flex items-center justify-between gap-4">
        <div>
          <div className="text-xs text-sheet/60">本次填写总资产</div>
          <div className="text-xl font-bold tabular-nums">{formatMoney(currentTotal)}</div>
          {deltaVsLast !== null && (
            <div
              className={`text-xs tabular-nums ${
                deltaVsLast >= 0 ? 'text-celadon-mist' : 'text-cinnabar-mist'
              }`}
            >
              较上次 {deltaVsLast >= 0 ? '+' : ''}
              {formatMoney(deltaVsLast)}
            </div>
          )}
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-control bg-celadon hover:bg-celadon-deep disabled:bg-ink-soft text-sheet font-medium text-sm transition cursor-pointer shrink-0"
        >
          <Save className="w-4 h-4" />
          {submitting ? '保存中...' : editingSnapshot ? '保存修改' : '提交记录'}
        </button>
      </div>
    </form>
  );
}
