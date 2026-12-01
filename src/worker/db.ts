import type {
  Account,
  AppSettings,
  DashboardData,
  Member,
  MemberLatestSummary,
  MetaData,
  Snapshot,
  SnapshotPayload,
  TrendPoint,
} from '../shared/types';
import { applyLiabilitySign } from '../shared/types';

interface MemberRow {
  id: number;
  name: string;
  color: string;
  sort_order: number;
  is_active: number;
}

interface AccountRow {
  id: number;
  name: string;
  category: string;
  color: string;
  sort_order: number;
  is_active: number;
}

interface SnapshotRow {
  id: number;
  member_id: number;
  member_name: string;
  member_color: string;
  snapshot_date: string;
  note: string;
  total_amount: number;
  created_at: string;
  updated_at: string;
}

interface SnapshotItemRow {
  snapshot_id: number;
  account_id: number;
  amount: number;
}

interface SettingRow {
  key: string;
  value: string;
}

export function roundMoney(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/** 过滤无效金额，并按账户分类统一符号（负债记为负数） */
async function normalizeSnapshotItems(
  db: D1Database,
  items: SnapshotPayload['items'],
): Promise<Array<{ accountId: number; amount: number }>> {
  const res = await db.prepare('SELECT id, category FROM accounts').all<{ id: number; category: string }>();
  const categoryById = new Map<number, string>();
  for (const row of (res.results ?? []) as { id: number; category: string }[]) {
    categoryById.set(row.id, row.category);
  }
  return items
    .filter((i) => Number.isFinite(i.amount) && roundMoney(i.amount) !== 0)
    .map((i) => ({
      accountId: i.accountId,
      amount: roundMoney(applyLiabilitySign(categoryById.get(i.accountId) ?? '', i.amount)),
    }));
}

function mapMember(r: MemberRow): Member {
  return {
    id: r.id,
    name: r.name,
    color: r.color,
    sortOrder: r.sort_order,
    isActive: r.is_active === 1,
  };
}

function mapAccount(r: AccountRow): Account {
  return {
    id: r.id,
    name: r.name,
    category: r.category,
    color: r.color,
    sortOrder: r.sort_order,
    isActive: r.is_active === 1,
  };
}

export async function getMeta(db: D1Database): Promise<MetaData> {
  const [membersRes, accountsRes, settingsRes] = await db.batch([
    db.prepare('SELECT id, name, color, sort_order, is_active FROM members ORDER BY sort_order ASC, id ASC'),
    db.prepare('SELECT id, name, category, color, sort_order, is_active FROM accounts ORDER BY sort_order ASC, id ASC'),
    db.prepare('SELECT key, value FROM settings'),
  ]);

  const members = ((membersRes.results ?? []) as unknown as MemberRow[]).map(mapMember);
  const accounts = ((accountsRes.results ?? []) as unknown as AccountRow[]).map(mapAccount);
  const settingsMap = new Map<string, string>();
  for (const row of (settingsRes.results ?? []) as unknown as SettingRow[]) {
    settingsMap.set(row.key, row.value);
  }

  const targetParsed = Number(settingsMap.get('target_amount'));
  const settings: AppSettings = {
    title: settingsMap.get('title') || '家庭资产统计系统',
    targetAmount: Number.isFinite(targetParsed) && targetParsed > 0 ? targetParsed : 3000000,
  };

  return { members, accounts, settings };
}

export async function listSnapshots(db: D1Database, memberId?: number): Promise<Snapshot[]> {
  const snapStmt = memberId
    ? db
        .prepare(
          `SELECT s.id, s.member_id, m.name AS member_name, m.color AS member_color,
                  s.snapshot_date, s.note, s.total_amount, s.created_at, s.updated_at
           FROM snapshots s
           JOIN members m ON m.id = s.member_id
           WHERE s.member_id = ?
           ORDER BY s.snapshot_date DESC, s.id DESC`,
        )
        .bind(memberId)
    : db.prepare(
        `SELECT s.id, s.member_id, m.name AS member_name, m.color AS member_color,
                s.snapshot_date, s.note, s.total_amount, s.created_at, s.updated_at
         FROM snapshots s
         JOIN members m ON m.id = s.member_id
         ORDER BY s.snapshot_date DESC, s.id DESC`,
      );

  const [snapsRes, itemsRes] = await db.batch([
    snapStmt,
    db.prepare('SELECT snapshot_id, account_id, amount FROM snapshot_items'),
  ]);

  const rows = (snapsRes.results ?? []) as unknown as SnapshotRow[];
  const itemRows = (itemsRes.results ?? []) as unknown as SnapshotItemRow[];

  const itemsBySnapshot = new Map<number, Record<number, number>>();
  for (const item of itemRows) {
    let bucket = itemsBySnapshot.get(item.snapshot_id);
    if (!bucket) {
      bucket = {};
      itemsBySnapshot.set(item.snapshot_id, bucket);
    }
    bucket[item.account_id] = roundMoney(item.amount);
  }

  // 查询已按 snapshot_date DESC, id DESC 排序，每个成员首次出现即为最新快照
  const seenLatestMember = new Set<number>();
  return rows.map((r) => {
    const isLatest = !seenLatestMember.has(r.member_id);
    seenLatestMember.add(r.member_id);
    return {
      id: r.id,
      memberId: r.member_id,
      memberName: r.member_name,
      memberColor: r.member_color,
      snapshotDate: r.snapshot_date,
      note: r.note || '',
      totalAmount: roundMoney(r.total_amount),
      isLatest,
      items: itemsBySnapshot.get(r.id) ?? {},
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });
}

export async function getLatestSnapshotForMember(db: D1Database, memberId: number): Promise<Snapshot | null> {
  const list = await listSnapshots(db, memberId);
  return list[0] ?? null;
}

export async function getDashboard(db: D1Database): Promise<DashboardData> {
  const [meta, allSnapshots] = await Promise.all([getMeta(db), listSnapshots(db)]);
  const activeMembers = meta.members.filter((m) => m.isActive);
  const activeMemberIds = new Set(activeMembers.map((m) => m.id));

  const latestByMember = new Map<number, Snapshot>();
  for (const s of allSnapshots) {
    if (s.isLatest && activeMemberIds.has(s.memberId)) {
      latestByMember.set(s.memberId, s);
    }
  }

  const latestSnapshots = activeMembers
    .map((m) => latestByMember.get(m.id))
    .filter((s): s is Snapshot => Boolean(s));

  const familyTotal = roundMoney(latestSnapshots.reduce((sum, s) => sum + s.totalAmount, 0));

  const memberSummaries: MemberLatestSummary[] = activeMembers.map((member) => {
    const snap = latestByMember.get(member.id) ?? null;
    const totalAmount = snap ? snap.totalAmount : 0;
    return {
      member,
      latestSnapshot: snap,
      totalAmount,
      ratio: familyTotal > 0 ? roundMoney((totalAmount / familyTotal) * 100) : 0,
    };
  });

  // 按时间升序计算趋势：对每个日期取各成员截至当日的最新快照相加，避免单人补录导致曲线断崖
  const ascSnapshots = [...allSnapshots]
    .filter((s) => activeMemberIds.has(s.memberId))
    .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate) || a.id - b.id);

  const uniqueDates = Array.from(new Set(ascSnapshots.map((s) => s.snapshotDate)));
  const runningByMember = new Map<number, number>();
  let cursor = 0;

  const trend: TrendPoint[] = uniqueDates.map((date) => {
    while (cursor < ascSnapshots.length && ascSnapshots[cursor].snapshotDate <= date) {
      const s = ascSnapshots[cursor];
      runningByMember.set(s.memberId, s.totalAmount);
      cursor++;
    }
    const byMember: Record<number, number> = {};
    let total = 0;
    for (const [mid, val] of runningByMember.entries()) {
      byMember[mid] = val;
      total += val;
    }
    return {
      date,
      total: roundMoney(total),
      byMember,
    };
  });

  const previousTotal = trend.length >= 2 ? trend[trend.length - 2].total : null;
  const deltaAmount = previousTotal !== null ? roundMoney(familyTotal - previousTotal) : null;
  const deltaPercent =
    previousTotal !== null && previousTotal > 0
      ? roundMoney(((familyTotal - previousTotal) / previousTotal) * 100)
      : null;

  const progressPercent =
    meta.settings.targetAmount > 0
      ? roundMoney((familyTotal / meta.settings.targetAmount) * 100)
      : 0;

  const latestUpdateDate =
    latestSnapshots.length > 0
      ? latestSnapshots.map((s) => s.snapshotDate).sort().at(-1) ?? null
      : null;

  // 看板账户列表包含所有启用账户，以及仍出现在最新快照中的已归档账户
  const latestAccountIds = new Set<number>();
  for (const s of latestSnapshots) {
    for (const [accId, amt] of Object.entries(s.items)) {
      if (amt !== 0) latestAccountIds.add(Number(accId));
    }
  }
  const visibleAccounts = meta.accounts.filter((a) => a.isActive || latestAccountIds.has(a.id));

  return {
    settings: meta.settings,
    familyTotal,
    previousTotal,
    deltaAmount,
    deltaPercent,
    progressPercent,
    latestUpdateDate,
    members: activeMembers,
    accounts: visibleAccounts,
    memberSummaries,
    trend,
    latestSnapshots,
  };
}

export async function createSnapshot(db: D1Database, payload: SnapshotPayload): Promise<number> {
  const cleanItems = await normalizeSnapshotItems(db, payload.items);
  const totalAmount = roundMoney(cleanItems.reduce((sum, i) => sum + i.amount, 0));

  const res = await db
    .prepare(
      `INSERT INTO snapshots (member_id, snapshot_date, note, total_amount, created_at, updated_at)
       VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))`,
    )
    .bind(payload.memberId, payload.snapshotDate, (payload.note ?? '').trim(), totalAmount)
    .run();

  const snapshotId = Number(res.meta.last_row_id);
  if (cleanItems.length > 0) {
    await db.batch(
      cleanItems.map((item) =>
        db
          .prepare('INSERT INTO snapshot_items (snapshot_id, account_id, amount) VALUES (?, ?, ?)')
          .bind(snapshotId, item.accountId, item.amount),
      ),
    );
  }
  return snapshotId;
}

export async function updateSnapshot(db: D1Database, id: number, payload: SnapshotPayload): Promise<boolean> {
  const existing = await db.prepare('SELECT id FROM snapshots WHERE id = ?').bind(id).first();
  if (!existing) return false;

  const cleanItems = await normalizeSnapshotItems(db, payload.items);
  const totalAmount = roundMoney(cleanItems.reduce((sum, i) => sum + i.amount, 0));

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE snapshots
         SET member_id = ?, snapshot_date = ?, note = ?, total_amount = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .bind(payload.memberId, payload.snapshotDate, (payload.note ?? '').trim(), totalAmount, id),
    db.prepare('DELETE FROM snapshot_items WHERE snapshot_id = ?').bind(id),
    ...cleanItems.map((item) =>
      db
        .prepare('INSERT INTO snapshot_items (snapshot_id, account_id, amount) VALUES (?, ?, ?)')
        .bind(id, item.accountId, item.amount),
    ),
  ];

  await db.batch(stmts);
  return true;
}

export async function deleteSnapshot(db: D1Database, id: number): Promise<boolean> {
  const res = await db.prepare('DELETE FROM snapshots WHERE id = ?').bind(id).run();
  return (res.meta.changes ?? 0) > 0;
}
