import type { SyncState, SyncTrigger } from '../shared/types';
import { buildCsvExport, buildJsonExport, loadExportSource } from './export';

const DAV_ENDPOINT = 'https://dav.jianguoyun.com/dav';
const DEFAULT_DIR = '家庭资产备份';

/** 固定文件名，每次同步直接覆盖上一份，坚果云里始终只有最新备份 */
const BACKUP_JSON_NAME = 'family-assets-backup.json';
const BACKUP_CSV_NAME = 'family-assets-backup.csv';

const SETTING_KEYS = {
  at: 'sync_last_at',
  status: 'sync_last_status',
  message: 'sync_last_message',
  files: 'sync_last_files',
  trigger: 'sync_last_trigger',
} as const;

export interface JianguoyunEnv {
  DB: D1Database;
  JIANGUOYUN_USERNAME?: string;
  JIANGUOYUN_PASSWORD?: string;
  JIANGUOYUN_DIR?: string;
}

interface ResolvedConfig {
  username: string;
  password: string;
  dir: string;
}

function normalizeDir(input: string | undefined): string {
  const trimmed = (input ?? '').trim().replace(/^\/+|\/+$/g, '');
  return trimmed || DEFAULT_DIR;
}

function resolveConfig(env: JianguoyunEnv): { config: ResolvedConfig | null; error: string } {
  const username = (env.JIANGUOYUN_USERNAME ?? '').trim();
  const password = (env.JIANGUOYUN_PASSWORD ?? '').trim();
  if (!username || !password) {
    return {
      config: null,
      error: '未配置坚果云账号：请先在 Cloudflare Secrets 中设置 JIANGUOYUN_USERNAME 与 JIANGUOYUN_PASSWORD',
    };
  }
  return { config: { username, password, dir: normalizeDir(env.JIANGUOYUN_DIR) }, error: '' };
}

/** 坚果云 WebDAV 要求 Basic 认证，口令可能含非 ASCII 字符，这里按 UTF-8 编码后再 Base64 */
function basicAuthValue(username: string, password: string): string {
  const bytes = new TextEncoder().encode(`${username}:${password}`);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `Basic ${btoa(binary)}`;
}

function buildUrl(dir: string, filename?: string): string {
  const segments = dir.split('/').filter(Boolean).map(encodeURIComponent);
  if (filename) segments.push(encodeURIComponent(filename));
  return `${DAV_ENDPOINT}/${segments.join('/')}`;
}

/** 逐级创建远端目录；已存在时坚果云返回 405，视为成功 */
async function ensureRemoteDir(config: ResolvedConfig, authorization: string): Promise<void> {
  const segments = config.dir.split('/').filter(Boolean);
  let current = '';
  for (const segment of segments) {
    current += `/${encodeURIComponent(segment)}`;
    const res = await fetch(`${DAV_ENDPOINT}${current}`, {
      method: 'MKCOL',
      headers: { Authorization: authorization },
    });
    if (![200, 201, 204, 405].includes(res.status)) {
      throw new Error(`创建坚果云目录「${segment}」失败 (${res.status})`);
    }
  }
}

/** PUT 到同名路径即覆盖远端文件 */
async function putFile(url: string, authorization: string, body: string, contentType: string): Promise<void> {
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: authorization,
      'Content-Type': contentType,
    },
    body,
  });
  if (res.ok) return;
  if (res.status === 401) {
    throw new Error('坚果云认证失败：请检查账号与「应用密码」（不是网页登录密码）是否正确');
  }
  const detail = await res.text().catch(() => '');
  throw new Error(`上传坚果云失败 (${res.status})${detail ? `：${detail.slice(0, 120)}` : ''}`);
}

async function writeSyncState(
  db: D1Database,
  state: {
    at: string;
    status: 'success' | 'error';
    message: string;
    files: string[];
    trigger: SyncTrigger;
  },
): Promise<void> {
  const rows: Array<[string, string]> = [
    [SETTING_KEYS.at, state.at],
    [SETTING_KEYS.status, state.status],
    [SETTING_KEYS.message, state.message],
    [SETTING_KEYS.files, JSON.stringify(state.files)],
    [SETTING_KEYS.trigger, state.trigger],
  ];
  await db.batch(
    rows.map(([key, value]) =>
      db
        .prepare(
          `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
        )
        .bind(key, value),
    ),
  );
}

export async function readSyncState(env: JianguoyunEnv): Promise<SyncState> {
  const res = await env.DB.prepare(
    `SELECT key, value FROM settings WHERE key IN (${Object.values(SETTING_KEYS).map(() => '?').join(', ')})`,
  )
    .bind(...Object.values(SETTING_KEYS))
    .all<{ key: string; value: string }>();
  const map = new Map<string, string>();
  for (const row of res.results ?? []) {
    map.set(row.key, row.value);
  }

  const statusRaw = map.get(SETTING_KEYS.status);
  const triggerRaw = map.get(SETTING_KEYS.trigger);
  let files: string[] = [];
  const filesRaw = map.get(SETTING_KEYS.files);
  if (filesRaw) {
    try {
      const parsed = JSON.parse(filesRaw);
      if (Array.isArray(parsed)) files = parsed.filter((f): f is string => typeof f === 'string');
    } catch {
      files = [];
    }
  }

  return {
    configured: Boolean((env.JIANGUOYUN_USERNAME ?? '').trim() && (env.JIANGUOYUN_PASSWORD ?? '').trim()),
    dir: normalizeDir(env.JIANGUOYUN_DIR),
    lastSyncAt: map.get(SETTING_KEYS.at) ?? null,
    lastSyncStatus: statusRaw === 'success' || statusRaw === 'error' ? statusRaw : null,
    lastSyncMessage: map.get(SETTING_KEYS.message) ?? null,
    lastSyncFiles: files,
    lastSyncTrigger: triggerRaw === 'manual' || triggerRaw === 'cron' ? triggerRaw : null,
  };
}

/**
 * 把全量数据（JSON + CSV）上传到坚果云 WebDAV。
 * 不抛异常：失败信息写入 settings，并通过返回值的 lastSyncStatus 表示结果。
 */
export async function syncToJianguoyun(env: JianguoyunEnv, trigger: SyncTrigger): Promise<SyncState> {
  const at = new Date().toISOString();
  const { config, error } = resolveConfig(env);

  if (!config) {
    await writeSyncState(env.DB, { at, status: 'error', message: error, files: [], trigger });
    return readSyncState(env);
  }

  try {
    const source = await loadExportSource(env.DB);
    const authorization = basicAuthValue(config.username, config.password);

    await ensureRemoteDir(config, authorization);
    await putFile(
      buildUrl(config.dir, BACKUP_JSON_NAME),
      authorization,
      buildJsonExport(source),
      'application/json; charset=utf-8',
    );
    await putFile(
      buildUrl(config.dir, BACKUP_CSV_NAME),
      authorization,
      buildCsvExport(source),
      'text/csv; charset=utf-8',
    );

    await writeSyncState(env.DB, {
      at,
      status: 'success',
      message: `已覆盖备份 ${BACKUP_JSON_NAME}、${BACKUP_CSV_NAME}`,
      files: [BACKUP_JSON_NAME, BACKUP_CSV_NAME],
      trigger,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '同步失败';
    await writeSyncState(env.DB, { at, status: 'error', message, files: [], trigger });
  }

  return readSyncState(env);
}
