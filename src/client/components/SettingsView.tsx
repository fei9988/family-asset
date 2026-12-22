import { useEffect, useState, type FormEvent } from 'react';
import { CloudUpload, Download, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import type { MetaData, SyncState } from '../../shared/types';
import { api, ApiError } from '../api';

interface SettingsViewProps {
  meta: MetaData;
  onChanged: () => void;
}

const PRESET_COLORS = ['#2563eb', '#f97316', '#10b981', '#7c3aed', '#0284c7', '#dc2626', '#f59e0b', '#0d9488'];
const ACCOUNT_CATEGORIES = ['银行', '公积金', '移动支付', '证券基金', '定期理财', '负债', '其他'];

function formatSyncTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('zh-CN', { hour12: false });
}

export function SettingsView({ meta, onChanged }: SettingsViewProps) {
  const [title, setTitle] = useState(meta.settings.title);
  const [targetWan, setTargetWan] = useState(String(meta.settings.targetAmount / 10000));
  const [savingSettings, setSavingSettings] = useState(false);

  const [newAccName, setNewAccName] = useState('');
  const [newAccCategory, setNewAccCategory] = useState('银行');
  const [newAccColor, setNewAccColor] = useState('#2563eb');

  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberColor, setNewMemberColor] = useState('#10b981');

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [syncState, setSyncState] = useState<SyncState | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState('');

  useEffect(() => {
    api
      .getSyncStatus()
      .then((res) => setSyncState(res.state))
      .catch(() => setSyncState(null));
  }, []);

  async function runSync() {
    setSyncing(true);
    setSyncError('');
    try {
      const res = await api.syncNow();
      setSyncState(res.state);
      if (res.state.lastSyncStatus === 'success') {
        flash('已同步到坚果云');
      } else {
        setSyncError(res.state.lastSyncMessage ?? '同步失败');
      }
    } catch (err) {
      setSyncError(err instanceof ApiError ? err.message : '同步失败');
    } finally {
      setSyncing(false);
    }
  }

  function flash(msg: string) {
    setError('');
    setNotice(msg);
    setTimeout(() => setNotice(''), 2500);
  }

  async function saveSettings(e: FormEvent) {
    e.preventDefault();
    const targetAmount = Number(targetWan) * 10000;
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
      setError('目标金额必须大于 0');
      return;
    }
    setSavingSettings(true);
    try {
      await api.updateSettings({ title: title.trim() || '家庭资产统计系统', targetAmount });
      flash('系统设置已保存');
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '保存失败');
    } finally {
      setSavingSettings(false);
    }
  }

  async function addAccount(e: FormEvent) {
    e.preventDefault();
    if (!newAccName.trim()) return;
    try {
      await api.createAccount({
        name: newAccName.trim(),
        category: newAccCategory,
        color: newAccColor,
      });
      setNewAccName('');
      flash('账户已添加');
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '添加账户失败');
    }
  }

  async function toggleAccountActive(id: number, currentActive: boolean) {
    try {
      await api.updateAccount(id, { isActive: !currentActive });
      flash(currentActive ? '已停用该账户（历史数据不受影响）' : '已重新启用该账户');
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败');
    }
  }

  async function removeAccount(id: number, name: string) {
    if (!window.confirm(`确认删除账户「${name}」吗？若已有历史记录使用该账户，将自动转为停用状态。`)) {
      return;
    }
    try {
      const res = await api.deleteAccount(id);
      flash(res.archived ? `「${name}」存在历史记录，已转为停用` : `已删除账户「${name}」`);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '删除失败');
    }
  }

  async function addMember(e: FormEvent) {
    e.preventDefault();
    if (!newMemberName.trim()) return;
    try {
      await api.createMember({ name: newMemberName.trim(), color: newMemberColor });
      setNewMemberName('');
      flash('成员已添加');
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '添加成员失败');
    }
  }

  async function toggleMemberActive(id: number, currentActive: boolean) {
    try {
      await api.updateMember(id, { isActive: !currentActive });
      flash(currentActive ? '已停用该成员' : '已启用该成员');
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败');
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      {notice && (
        <div className="rounded-control bg-celadon-mist/60 border border-celadon-mist px-4 py-2.5 text-sm text-celadon-deep">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-control bg-cinnabar-mist/60 border border-cinnabar-mist px-4 py-2.5 text-sm text-cinnabar">
          {error}
        </div>
      )}

      {/* 坚果云同步 */}
      <div className="sheet p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-ink">坚果云自动备份</h2>
            <p className="text-xs text-ink-faint mt-0.5">
              每月 10 日 09:00 自动备份，也可随时手动同步；始终覆盖同一份文件，只保留最新数据
            </p>
          </div>
          <span
            className={`text-[11px] px-2 py-0.5 rounded-full ${
              syncState?.configured
                ? 'bg-celadon-mist text-celadon-deep'
                : 'bg-cinnabar-mist text-cinnabar'
            }`}
          >
            {syncState ? (syncState.configured ? '已配置' : '未配置') : '检查中'}
          </span>
        </div>

        <div className="text-xs text-ink-soft space-y-1">
          <div>备份目录：{syncState?.dir ?? '—'}</div>
          <div>
            上次同步：
            {syncState?.lastSyncAt
              ? `${formatSyncTime(syncState.lastSyncAt)}（${
                  syncState.lastSyncStatus === 'success' ? '成功' : '失败'
                }${syncState.lastSyncTrigger === 'cron' ? '，自动' : '，手动'}）`
              : '暂无记录'}
          </div>
          {syncState?.lastSyncMessage && (
            <div className="text-ink-faint break-all">{syncState.lastSyncMessage}</div>
          )}
        </div>

        {syncError && <div className="text-xs text-cinnabar break-all">{syncError}</div>}

        <button
          type="button"
          onClick={runSync}
          disabled={syncing}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-ink hover:bg-celadon-deep disabled:opacity-60 text-sheet text-sm font-medium transition cursor-pointer"
        >
          {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />}
          {syncing ? '同步中...' : '立即同步到坚果云'}
        </button>

        {syncState && !syncState.configured && (
          <p className="text-xs text-ink-faint leading-relaxed">
            首次使用需配置账号：执行
            <code className="mx-1 px-1 rounded bg-sheet-deep text-ink-soft">npx wrangler secret put JIANGUOYUN_USERNAME</code>
            与
            <code className="mx-1 px-1 rounded bg-sheet-deep text-ink-soft">npx wrangler secret put JIANGUOYUN_PASSWORD</code>
            （密码填坚果云「应用密码」），改完重新 deploy 生效。
          </p>
        )}
      </div>

      {/* 目标与基础配置 */}
      <form
        onSubmit={saveSettings}
        className="sheet p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold text-ink">目标与系统配置</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-ink-soft mb-1.5">系统名称</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2 rounded-control border border-rule bg-transparent text-sm focus:border-celadon focus:ring-2 focus:ring-celadon/15 outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-soft mb-1.5">家庭资产目标（万元）</label>
            <input
              type="number"
              step="1"
              min="1"
              value={targetWan}
              onChange={(e) => setTargetWan(e.target.value)}
              className="w-full px-3.5 py-2 rounded-control border border-rule bg-transparent text-sm tabular-nums focus:border-celadon focus:ring-2 focus:ring-celadon/15 outline-none"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={savingSettings}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-ink hover:bg-celadon-deep text-sheet text-sm font-medium transition cursor-pointer"
        >
          <Save className="w-4 h-4" />
          {savingSettings ? '保存中...' : '保存配置'}
        </button>
      </form>

      {/* 账户管理 */}
      <div className="sheet p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">资金账户管理</h2>
          <p className="text-xs text-ink-faint mt-0.5">随时新增银行、券商、定期或负债账户，录入表单和看板自动同步</p>
        </div>

        <form onSubmit={addAccount} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder="新增账户名（如：建设银行、招商证券）"
            value={newAccName}
            onChange={(e) => setNewAccName(e.target.value)}
            className="flex-1 min-w-[180px] px-3 py-2 rounded-control border border-rule bg-transparent text-sm focus:border-celadon focus:ring-2 focus:ring-celadon/15 outline-none"
          />
          <select
            value={newAccCategory}
            onChange={(e) => setNewAccCategory(e.target.value)}
            className="px-3 py-2 rounded-control border border-rule bg-transparent text-sm outline-none"
          >
            {ACCOUNT_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <div className="flex items-center gap-1 px-2 py-1.5 rounded-control border border-rule">
            {PRESET_COLORS.slice(0, 6).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setNewAccColor(c)}
                className={`w-4 h-4 rounded-full cursor-pointer ${
                  newAccColor === c ? 'ring-2 ring-offset-1 ring-ink' : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-control bg-ink hover:bg-celadon-deep text-sheet text-sm font-medium transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            添加
          </button>
        </form>

        <div className="divide-y divide-rule-soft border border-rule rounded-sheet overflow-hidden">
          {meta.accounts.map((acc) => (
            <div key={acc.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: acc.color }} />
                <span className={`text-sm font-medium ${acc.isActive ? 'text-ink' : 'text-ink-faint line-through'}`}>
                  {acc.name}
                </span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-sheet-deep text-ink-faint">
                  {acc.category}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleAccountActive(acc.id, acc.isActive)}
                  className="text-xs px-2.5 py-1 rounded-control border border-rule hover:bg-sheet-deep text-ink-soft cursor-pointer"
                >
                  {acc.isActive ? '停用' : '启用'}
                </button>
                <button
                  type="button"
                  onClick={() => removeAccount(acc.id, acc.name)}
                  className="p-1.5 rounded-control text-ink-faint hover:text-cinnabar hover:bg-cinnabar-mist/60 cursor-pointer"
                  title="删除账户"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 成员管理 */}
      <div className="sheet p-5 space-y-4">
        <h2 className="text-sm font-semibold text-ink">家庭成员管理</h2>
        <form onSubmit={addMember} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder="新增成员名（如：共同账户）"
            value={newMemberName}
            onChange={(e) => setNewMemberName(e.target.value)}
            className="flex-1 min-w-[180px] px-3 py-2 rounded-control border border-rule bg-transparent text-sm focus:border-celadon focus:ring-2 focus:ring-celadon/15 outline-none"
          />
          <div className="flex items-center gap-1 px-2 py-1.5 rounded-control border border-rule">
            {PRESET_COLORS.slice(0, 6).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setNewMemberColor(c)}
                className={`w-4 h-4 rounded-full cursor-pointer ${
                  newMemberColor === c ? 'ring-2 ring-offset-1 ring-ink' : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-control bg-ink hover:bg-celadon-deep text-sheet text-sm font-medium transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            添加
          </button>
        </form>

        <div className="divide-y divide-rule-soft border border-rule rounded-sheet overflow-hidden">
          {meta.members.map((m) => (
            <div key={m.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: m.color }} />
                <span className={`text-sm font-medium ${m.isActive ? 'text-ink' : 'text-ink-faint line-through'}`}>
                  {m.name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => toggleMemberActive(m.id, m.isActive)}
                className="text-xs px-2.5 py-1 rounded-control border border-rule hover:bg-sheet-deep text-ink-soft cursor-pointer"
              >
                {m.isActive ? '停用' : '启用'}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* 数据备份 */}
      <div className="sheet p-5 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">数据导出与备份</h2>
          <p className="text-xs text-ink-faint mt-0.5">随时下载全量数据到本地保存，不绑定任何云平台</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <a
            href="/api/export?format=csv"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control border border-rule bg-transparent hover:bg-sheet-deep text-sm font-medium text-ink-soft transition"
          >
            <Download className="w-4 h-4 text-celadon-deep" />
            导出 Excel 表格 (CSV)
          </a>
          <a
            href="/api/export?format=json"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-control border border-rule bg-transparent hover:bg-sheet-deep text-sm font-medium text-ink-soft transition"
          >
            <Download className="w-4 h-4 text-celadon-deep" />
            导出完整备份 (JSON)
          </a>
        </div>
      </div>
    </div>
  );
}
