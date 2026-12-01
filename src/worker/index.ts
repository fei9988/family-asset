import { Hono } from 'hono';
import type { SnapshotPayload } from '../shared/types';
import {
  buildClearSessionCookie,
  buildSetSessionCookie,
  createSessionToken,
  extractSessionCookie,
  timingSafeEqualString,
  verifySessionToken,
} from './auth';
import {
  createSnapshot,
  deleteSnapshot,
  getDashboard,
  getLatestSnapshotForMember,
  getMeta,
  listSnapshots,
  updateSnapshot,
} from './db';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  APP_PASSCODE?: string;
  SESSION_SECRET?: string;
}

const app = new Hono<{ Bindings: Env }>();

function isSecureRequest(url: string): boolean {
  return url.startsWith('https://');
}

function getConfiguredPasscode(env: Env): string {
  return (env.APP_PASSCODE ?? '').trim();
}

function validateDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date);
}

function csvCell(val: string | number): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// 鉴权接口（无需登录态）
app.get('/api/auth/me', async (c) => {
  const passcode = getConfiguredPasscode(c.env);
  if (!passcode) {
    return c.json({ authenticated: false, configured: false });
  }
  const token = extractSessionCookie(c.req.header('cookie'));
  const authenticated = await verifySessionToken(token, passcode, c.env.SESSION_SECRET);
  return c.json({ authenticated, configured: true });
});

app.post('/api/auth/login', async (c) => {
  const passcode = getConfiguredPasscode(c.env);
  if (!passcode) {
    return c.json({ error: '服务端未配置 APP_PASSCODE，请先在 Cloudflare Secrets 中设置口令' }, 500);
  }
  const body = await c.req.json<{ passcode?: string }>().catch(() => ({ passcode: '' }));
  const input = (body.passcode ?? '').trim();
  const ok = await timingSafeEqualString(input, passcode);
  if (!ok) {
    return c.json({ error: '口令不正确' }, 401);
  }

  const token = await createSessionToken(passcode, c.env.SESSION_SECRET);
  c.header('Set-Cookie', buildSetSessionCookie(token, isSecureRequest(c.req.url)));
  return c.json({ ok: true });
});

app.post('/api/auth/logout', (c) => {
  c.header('Set-Cookie', buildClearSessionCookie(isSecureRequest(c.req.url)));
  return c.json({ ok: true });
});

// 其余所有 /api/* 接口强制校验登录态
app.use('/api/*', async (c, next) => {
  if (c.req.path.startsWith('/api/auth/')) {
    return next();
  }
  const passcode = getConfiguredPasscode(c.env);
  if (!passcode) {
    return c.json({ error: '服务端未配置 APP_PASSCODE' }, 500);
  }
  const token = extractSessionCookie(c.req.header('cookie'));
  const authenticated = await verifySessionToken(token, passcode, c.env.SESSION_SECRET);
  if (!authenticated) {
    return c.json({ error: '未登录或会话已过期' }, 401);
  }
  return next();
});

app.get('/api/dashboard', async (c) => {
  const data = await getDashboard(c.env.DB);
  return c.json(data);
});

app.get('/api/meta', async (c) => {
  const meta = await getMeta(c.env.DB);
  return c.json(meta);
});

app.get('/api/snapshots', async (c) => {
  const memberIdParam = c.req.query('memberId');
  const memberId = memberIdParam ? Number(memberIdParam) : undefined;
  const snapshots = await listSnapshots(c.env.DB, Number.isFinite(memberId) ? memberId : undefined);
  return c.json({ snapshots });
});

app.get('/api/snapshots/latest/:memberId', async (c) => {
  const memberId = Number(c.req.param('memberId'));
  if (!Number.isInteger(memberId) || memberId <= 0) {
    return c.json({ error: '无效的成员 ID' }, 400);
  }
  const snapshot = await getLatestSnapshotForMember(c.env.DB, memberId);
  return c.json({ snapshot });
});

app.post('/api/snapshots', async (c) => {
  const body = await c.req.json<SnapshotPayload>().catch(() => null);
  if (!body || !Number.isInteger(body.memberId) || !validateDate(body.snapshotDate) || !Array.isArray(body.items)) {
    return c.json({ error: '参数格式不正确，请检查成员、日期和账户明细' }, 400);
  }
  const id = await createSnapshot(c.env.DB, body);
  return c.json({ id }, 201);
});

app.put('/api/snapshots/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const body = await c.req.json<SnapshotPayload>().catch(() => null);
  if (!Number.isInteger(id) || !body || !Number.isInteger(body.memberId) || !validateDate(body.snapshotDate) || !Array.isArray(body.items)) {
    return c.json({ error: '参数格式不正确' }, 400);
  }
  const updated = await updateSnapshot(c.env.DB, id, body);
  if (!updated) return c.json({ error: '记录不存在' }, 404);
  return c.json({ ok: true });
});

app.delete('/api/snapshots/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: '无效 ID' }, 400);
  const deleted = await deleteSnapshot(c.env.DB, id);
  if (!deleted) return c.json({ error: '记录不存在' }, 404);
  return c.json({ ok: true });
});

// 账户管理
app.post('/api/accounts', async (c) => {
  const body: { name?: string; category?: string; color?: string } = await c.req.json().catch(() => ({}));
  const name = (body.name ?? '').trim();
  if (!name) return c.json({ error: '账户名称不能为空' }, 400);

  const maxOrderRow = await c.env.DB.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM accounts').first<{ m: number }>();
  const nextOrder = (maxOrderRow?.m ?? 0) + 1;
  try {
    const res = await c.env.DB.prepare(
      'INSERT INTO accounts (name, category, color, sort_order, is_active) VALUES (?, ?, ?, ?, 1)',
    )
      .bind(name, (body.category ?? '银行').trim() || '银行', body.color || '#3b82f6', nextOrder)
      .run();
    return c.json({ id: Number(res.meta.last_row_id) }, 201);
  } catch {
    return c.json({ error: '账户名称已存在' }, 409);
  }
});

app.put('/api/accounts/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: '无效 ID' }, 400);
  const body: { name?: string; category?: string; color?: string; sortOrder?: number; isActive?: boolean } =
    await c.req.json().catch(() => ({}));

  const current = await c.env.DB.prepare(
    'SELECT id, name, category, color, sort_order, is_active FROM accounts WHERE id = ?',
  )
    .bind(id)
    .first<{ id: number; name: string; category: string; color: string; sort_order: number; is_active: number }>();
  if (!current) return c.json({ error: '账户不存在' }, 404);

  const name = body.name !== undefined ? body.name.trim() : current.name;
  if (!name) return c.json({ error: '账户名称不能为空' }, 400);

  try {
    await c.env.DB.prepare(
      'UPDATE accounts SET name = ?, category = ?, color = ?, sort_order = ?, is_active = ? WHERE id = ?',
    )
      .bind(
        name,
        body.category !== undefined ? body.category.trim() || '银行' : current.category,
        body.color ?? current.color,
        body.sortOrder ?? current.sort_order,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : current.is_active,
        id,
      )
      .run();
    return c.json({ ok: true });
  } catch {
    return c.json({ error: '账户名称冲突' }, 409);
  }
});

app.delete('/api/accounts/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: '无效 ID' }, 400);

  const ref = await c.env.DB.prepare('SELECT COUNT(*) AS cnt FROM snapshot_items WHERE account_id = ?')
    .bind(id)
    .first<{ cnt: number }>();

  if ((ref?.cnt ?? 0) > 0) {
    // 已有历史快照引用该账户，改为停用保留历史明细完整性
    await c.env.DB.prepare('UPDATE accounts SET is_active = 0 WHERE id = ?').bind(id).run();
    return c.json({ ok: true, archived: true });
  }
  await c.env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(id).run();
  return c.json({ ok: true, deleted: true });
});

// 成员管理
app.post('/api/members', async (c) => {
  const body: { name?: string; color?: string } = await c.req.json().catch(() => ({}));
  const name = (body.name ?? '').trim();
  if (!name) return c.json({ error: '成员名称不能为空' }, 400);

  const maxOrderRow = await c.env.DB.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM members').first<{ m: number }>();
  const nextOrder = (maxOrderRow?.m ?? 0) + 1;
  try {
    const res = await c.env.DB.prepare(
      'INSERT INTO members (name, color, sort_order, is_active) VALUES (?, ?, ?, 1)',
    )
      .bind(name, body.color || '#10b981', nextOrder)
      .run();
    return c.json({ id: Number(res.meta.last_row_id) }, 201);
  } catch {
    return c.json({ error: '成员名称已存在' }, 409);
  }
});

app.put('/api/members/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: '无效 ID' }, 400);
  const body: { name?: string; color?: string; isActive?: boolean } = await c.req.json().catch(() => ({}));

  const current = await c.env.DB.prepare(
    'SELECT id, name, color, is_active FROM members WHERE id = ?',
  )
    .bind(id)
    .first<{ id: number; name: string; color: string; is_active: number }>();
  if (!current) return c.json({ error: '成员不存在' }, 404);

  const name = body.name !== undefined ? body.name.trim() : current.name;
  if (!name) return c.json({ error: '成员名称不能为空' }, 400);

  try {
    await c.env.DB.prepare('UPDATE members SET name = ?, color = ?, is_active = ? WHERE id = ?')
      .bind(
        name,
        body.color ?? current.color,
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : current.is_active,
        id,
      )
      .run();
    return c.json({ ok: true });
  } catch {
    return c.json({ error: '成员名称冲突' }, 409);
  }
});

// 全局设置
app.put('/api/settings', async (c) => {
  const body: { title?: string; targetAmount?: number } = await c.req.json().catch(() => ({}));
  const stmts: D1PreparedStatement[] = [];
  if (body.title !== undefined && body.title.trim()) {
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES ('title', ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
      ).bind(body.title.trim()),
    );
  }
  if (body.targetAmount !== undefined && Number.isFinite(body.targetAmount) && body.targetAmount > 0) {
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES ('target_amount', ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
      ).bind(String(Math.round(body.targetAmount))),
    );
  }
  if (stmts.length > 0) {
    await c.env.DB.batch(stmts);
  }
  const meta = await getMeta(c.env.DB);
  return c.json({ settings: meta.settings });
});

// 全量备份导出（JSON / CSV）
app.get('/api/export', async (c) => {
  const format = c.req.query('format') === 'csv' ? 'csv' : 'json';
  const [meta, snapshots] = await Promise.all([getMeta(c.env.DB), listSnapshots(c.env.DB)]);
  const dateTag = new Date().toISOString().slice(0, 10);

  if (format === 'json') {
    const payload = {
      exportedAt: new Date().toISOString(),
      ...meta,
      snapshots,
    };
    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'Content-Disposition': `attachment; filename="family-assets-${dateTag}.json"`,
      },
    });
  }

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

  return new Response('\uFEFF' + lines.join('\r\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=UTF-8',
      'Content-Disposition': `attachment; filename="family-assets-${dateTag}.csv"`,
    },
  });
});

app.all('/api/*', (c) => c.json({ error: '接口不存在' }, 404));

// 非 /api 请求回落给静态前端资源
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
