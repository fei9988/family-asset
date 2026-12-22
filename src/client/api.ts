import type { DashboardData, MetaData, Snapshot, SnapshotPayload, SyncState } from '../shared/types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: `请求失败 (${res.status})` })) as { error?: string };
    throw new ApiError(body.error || `请求失败 (${res.status})`, res.status);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getAuthMe: () => request<{ authenticated: boolean; configured: boolean }>('/api/auth/me'),
  login: (passcode: string) =>
    request<{ ok: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getDashboard: () => request<DashboardData>('/api/dashboard'),
  getMeta: () => request<MetaData>('/api/meta'),
  getSnapshots: (memberId?: number) =>
    request<{ snapshots: Snapshot[] }>(
      memberId ? `/api/snapshots?memberId=${memberId}` : '/api/snapshots',
    ),
  getLatestSnapshot: (memberId: number) =>
    request<{ snapshot: Snapshot | null }>(`/api/snapshots/latest/${memberId}`),
  createSnapshot: (payload: SnapshotPayload) =>
    request<{ id: number }>('/api/snapshots', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSnapshot: (id: number, payload: SnapshotPayload) =>
    request<{ ok: boolean }>(`/api/snapshots/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteSnapshot: (id: number) =>
    request<{ ok: boolean }>(`/api/snapshots/${id}`, { method: 'DELETE' }),

  createAccount: (payload: { name: string; category: string; color: string }) =>
    request<{ id: number }>('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAccount: (
    id: number,
    payload: { name?: string; category?: string; color?: string; sortOrder?: number; isActive?: boolean },
  ) =>
    request<{ ok: boolean }>(`/api/accounts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteAccount: (id: number) =>
    request<{ ok: boolean; archived?: boolean; deleted?: boolean }>(`/api/accounts/${id}`, {
      method: 'DELETE',
    }),

  createMember: (payload: { name: string; color: string }) =>
    request<{ id: number }>('/api/members', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMember: (id: number, payload: { name?: string; color?: string; isActive?: boolean }) =>
    request<{ ok: boolean }>(`/api/members/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  updateSettings: (payload: { title?: string; targetAmount?: number }) =>
    request<{ settings: MetaData['settings'] }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getSyncStatus: () => request<{ state: SyncState }>('/api/sync/status'),
  syncNow: () => request<{ state: SyncState }>('/api/sync', { method: 'POST' }),
};
