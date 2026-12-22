export const LIABILITY_CATEGORY = '负债';

/** 负债类账户统一以负数计入总资产，其余类别保持原值 */
export function applyLiabilitySign(category: string, amount: number): number {
  return category === LIABILITY_CATEGORY ? -Math.abs(amount) : amount;
}

export interface Member {
  id: number;
  name: string;
  color: string;
  sortOrder: number;
  isActive: boolean;
}

export interface Account {
  id: number;
  name: string;
  category: string;
  color: string;
  sortOrder: number;
  isActive: boolean;
}

export interface AppSettings {
  title: string;
  targetAmount: number;
}

export interface Snapshot {
  id: number;
  memberId: number;
  memberName: string;
  memberColor: string;
  snapshotDate: string;
  note: string;
  totalAmount: number;
  isLatest: boolean;
  items: Record<number, number>;
  createdAt: string;
  updatedAt: string;
}

export interface TrendPoint {
  date: string;
  total: number;
  byMember: Record<number, number>;
}

export interface MemberLatestSummary {
  member: Member;
  latestSnapshot: Snapshot | null;
  totalAmount: number;
  ratio: number;
}

export interface DashboardData {
  settings: AppSettings;
  familyTotal: number;
  previousTotal: number | null;
  deltaAmount: number | null;
  deltaPercent: number | null;
  progressPercent: number;
  latestUpdateDate: string | null;
  members: Member[];
  accounts: Account[];
  memberSummaries: MemberLatestSummary[];
  trend: TrendPoint[];
  latestSnapshots: Snapshot[];
}

export interface MetaData {
  members: Member[];
  accounts: Account[];
  settings: AppSettings;
}

export type SyncTrigger = 'manual' | 'cron';

export interface SyncState {
  /** 服务端是否已配置坚果云账号 */
  configured: boolean;
  /** 坚果云上的备份目录 */
  dir: string;
  lastSyncAt: string | null;
  lastSyncStatus: 'success' | 'error' | null;
  lastSyncMessage: string | null;
  lastSyncFiles: string[];
  lastSyncTrigger: SyncTrigger | null;
}

export interface SnapshotPayload {
  memberId: number;
  snapshotDate: string;
  note?: string;
  items: Array<{ accountId: number; amount: number }>;
}
