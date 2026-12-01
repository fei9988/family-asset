import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Pencil, Trash2 } from 'lucide-react';
import type { MetaData, Snapshot } from '../../shared/types';
import { api } from '../api';
import { formatMoney } from '../format';

interface HistoryViewProps {
  meta: MetaData;
  snapshots: Snapshot[];
  masked: boolean;
  onEdit: (snapshot: Snapshot) => void;
  onChanged: () => void;
}

export function HistoryView({ meta, snapshots, masked, onEdit, onChanged }: HistoryViewProps) {
  const [selectedMemberId, setSelectedMemberId] = useState<number | 'all'>('all');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const accountMap = useMemo(() => {
    const map = new Map<number, { name: string; color: string }>();
    for (const a of meta.accounts) {
      map.set(a.id, { name: a.name, color: a.color });
    }
    return map;
  }, [meta.accounts]);

  const filtered = useMemo(() => {
    if (selectedMemberId === 'all') return snapshots;
    return snapshots.filter((s) => s.memberId === selectedMemberId);
  }, [snapshots, selectedMemberId]);

  async function handleDelete(snap: Snapshot) {
    if (!window.confirm(`确认删除 ${snap.memberName} 在 ${snap.snapshotDate} 的记录（#${snap.id}）吗？删除后无法恢复。`)) {
      return;
    }
    setDeletingId(snap.id);
    try {
      await api.deleteSnapshot(snap.id);
      onChanged();
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="sheet p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setSelectedMemberId('all')}
            className={`px-3 py-1.5 rounded-control text-xs font-medium transition cursor-pointer ${
              selectedMemberId === 'all'
                ? 'bg-ink text-sheet'
                : 'bg-sheet-deep text-ink-soft hover:bg-celadon-mist'
            }`}
          >
            全部 ({snapshots.length})
          </button>
          {meta.members.map((m) => {
            const count = snapshots.filter((s) => s.memberId === m.id).length;
            return (
              <button
                key={m.id}
                onClick={() => setSelectedMemberId(m.id)}
                className={`px-3 py-1.5 rounded-control text-xs font-medium transition cursor-pointer inline-flex items-center gap-1.5 ${
                  selectedMemberId === m.id
                    ? 'bg-ink text-sheet'
                    : 'bg-sheet-deep text-ink-soft hover:bg-celadon-mist'
                }`}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: m.color }} />
                {m.name} ({count})
              </button>
            );
          })}
        </div>
        <span className="text-xs text-ink-faint">按统计日期倒序排列，点击行可展开各账户明细</span>
      </div>

      {filtered.length === 0 ? (
        <div className="sheet p-10 text-center text-sm text-ink-faint">
          暂无匹配的资产记录
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((snap) => {
            const expanded = expandedId === snap.id;
            const entries = Object.entries(snap.items)
              .map(([accId, amount]) => ({
                accountId: Number(accId),
                name: accountMap.get(Number(accId))?.name ?? `账户#${accId}`,
                color: accountMap.get(Number(accId))?.color ?? '#64748b',
                amount,
              }))
              .filter((e) => e.amount !== 0)
              .sort((a, b) => b.amount - a.amount);

            return (
              <div
                key={snap.id}
                className="sheet overflow-hidden"
              >
                <div
                  onClick={() => setExpandedId(expanded ? null : snap.id)}
                  className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-sheet-deep/70 transition cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: snap.memberColor }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-ink">{snap.memberName}</span>
                        <span className="text-xs text-ink-faint tabular-nums">{snap.snapshotDate}</span>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                            snap.isLatest
                              ? 'bg-celadon-mist text-celadon-deep'
                              : 'bg-sheet-deep text-ink-faint'
                          }`}
                        >
                          {snap.isLatest ? '最新' : '历史'}
                        </span>
                        <span className="text-[11px] text-ink-faint tabular-nums">#{snap.id}</span>
                      </div>
                      {snap.note && (
                        <p className="text-xs text-ink-faint mt-0.5 truncate">{snap.note}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-sm sm:text-base font-bold text-ink tabular-nums">
                      {formatMoney(snap.totalAmount, masked)}
                    </span>
                    {expanded ? (
                      <ChevronUp className="w-4 h-4 text-ink-faint" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-ink-faint" />
                    )}
                  </div>
                </div>

                {expanded && (
                  <div className="px-4 pb-4 pt-2 border-t border-rule-soft bg-sheet-deep/40 space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                      {entries.map((item) => (
                        <div
                          key={item.accountId}
                          className="rounded-control bg-sheet border border-rule-soft px-3 py-2"
                        >
                          <div className="text-[11px] text-ink-faint flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: item.color }} />
                            {item.name}
                          </div>
                          <div className="text-sm font-semibold text-ink mt-0.5 tabular-nums">
                            {formatMoney(item.amount, masked)}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-ink-faint">
                        更新于 {snap.updatedAt}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => onEdit(snap)}
                          className="inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-control bg-sheet border border-rule hover:border-celadon hover:text-celadon-deep text-ink-soft transition cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          编辑
                        </button>
                        <button
                          onClick={() => handleDelete(snap)}
                          disabled={deletingId === snap.id}
                          className="inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-control bg-sheet border border-rule hover:border-cinnabar-mist hover:text-cinnabar text-ink-soft transition cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {deletingId === snap.id ? '删除中...' : '删除'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
