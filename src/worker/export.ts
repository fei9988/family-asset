import type { MetaData, Snapshot } from '../shared/types';
import { getMeta, listSnapshots } from './db';

export interface ExportSource {
  meta: MetaData;
  snapshots: Snapshot[];
}

function csvCell(val: string | number): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function loadExportSource(db: D1Database): Promise<ExportSource> {
  const [meta, snapshots] = await Promise.all([getMeta(db), listSnapshots(db)]);
  return { meta, snapshots };
}

export function buildJsonExport({ meta, snapshots }: ExportSource): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      ...meta,
      snapshots,
    },
    null,
    2,
  );
}

export function buildCsvExport({ meta, snapshots }: ExportSource): string {
  const header = ['记录编号', '时间', '成员', '记录状态', '成员总资产', ...meta.accounts.map((a) => a.name), '备注'];
  const lines = [header.map(csvCell).join(',')];
  for (const s of snapshots) {
    const row = [
      s.id,
      s.snapshotDate,
      s.memberName,
      s.isLatest ? '最新' : '历史',
      s.totalAmount.toFixed(2),
      ...meta.accounts.map((a) => (s.items[a.id] !== undefined ? s.items[a.id].toFixed(2) : '')),
      s.note,
    ];
    lines.push(row.map(csvCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

export function exportDateTag(): string {
  return new Date().toISOString().slice(0, 10);
}
