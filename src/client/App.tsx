import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Eye,
  EyeOff,
  History,
  LogOut,
  PlusCircle,
  Settings,
} from 'lucide-react';
import type { DashboardData, MetaData, Snapshot } from '../shared/types';
import { api, ApiError } from './api';
import { DashboardView } from './components/DashboardView';
import { HistoryView } from './components/HistoryView';
import { LoginView } from './components/LoginView';
import { RecordFormView } from './components/RecordFormView';
import { SettingsView } from './components/SettingsView';

type TabKey = 'dashboard' | 'record' | 'history' | 'settings';

export function App() {
  const [authState, setAuthState] = useState<'loading' | 'unauthenticated' | 'authenticated'>('loading');
  const [authConfigured, setAuthConfigured] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>('dashboard');
  const [masked, setMasked] = useState(false);

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [meta, setMeta] = useState<MetaData | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [editingSnapshot, setEditingSnapshot] = useState<Snapshot | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState('');

  const loadAllData = useCallback(async () => {
    setLoadingData(true);
    setLoadError('');
    try {
      const [dashRes, metaRes, snapRes] = await Promise.all([
        api.getDashboard(),
        api.getMeta(),
        api.getSnapshots(),
      ]);
      setDashboard(dashRes);
      setMeta(metaRes);
      setSnapshots(snapRes.snapshots);
      document.title = dashRes.settings.title || '家庭资产统计系统';
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthState('unauthenticated');
      } else {
        setLoadError(err instanceof Error ? err.message : '数据加载失败');
      }
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    api
      .getAuthMe()
      .then((res) => {
        setAuthConfigured(res.configured);
        if (res.authenticated) {
          setAuthState('authenticated');
          loadAllData();
        } else {
          setAuthState('unauthenticated');
        }
      })
      .catch(() => {
        setAuthState('unauthenticated');
      });
  }, [loadAllData]);

  async function handleLogout() {
    await api.logout().catch(() => {});
    setAuthState('unauthenticated');
    setDashboard(null);
    setMeta(null);
    setSnapshots([]);
  }

  function handleStartEdit(snap: Snapshot) {
    setEditingSnapshot(snap);
    setActiveTab('record');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleSavedRecord() {
    setEditingSnapshot(null);
    setActiveTab('dashboard');
    loadAllData();
  }

  if (authState === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-ink-faint">
        正在加载...
      </div>
    );
  }

  if (authState === 'unauthenticated') {
    return (
      <LoginView
        configured={authConfigured}
        onSuccess={() => {
          setAuthState('authenticated');
          loadAllData();
        }}
      />
    );
  }

  const navItems: Array<{ key: TabKey; label: string; icon: typeof BarChart3 }> = [
    { key: 'dashboard', label: '资产总览', icon: BarChart3 },
    { key: 'record', label: editingSnapshot ? '编辑记录' : '记一笔', icon: PlusCircle },
    { key: 'history', label: '历史记录', icon: History },
    { key: 'settings', label: '设置', icon: Settings },
  ];

  return (
    <div className="min-h-screen pb-24 sm:pb-10">
      {/* 顶部账本页眉 */}
      <header className="sticky top-0 z-20 border-b border-rule bg-paper/92 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="seal h-9 w-9 shrink-0 text-lg">家</span>
            <div className="min-w-0">
              <div className="truncate font-display text-[17px] font-semibold leading-tight text-ink">
                {dashboard?.settings.title || '家庭资产账本'}
              </div>
              <div className="truncate text-[11px] leading-tight text-ink-faint">
                {dashboard && dashboard.members.length > 0
                  ? `${dashboard.members.map((m) => m.name).join('、')}的长期账本`
                  : '家庭资产账本'}
              </div>
            </div>
          </div>

          <nav className="hidden items-center gap-6 sm:flex">
            {navItems.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => {
                    if (item.key !== 'record') setEditingSnapshot(null);
                    setActiveTab(item.key);
                  }}
                  className={`relative pb-1 text-sm transition-colors cursor-pointer ${
                    active
                      ? 'font-medium text-celadon-deep'
                      : 'text-ink-soft hover:text-ink'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-px h-0.5 bg-celadon" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setMasked((v) => !v)}
              className="rounded-control p-2 text-ink-faint transition-colors hover:bg-celadon-mist/60 hover:text-ink cursor-pointer"
              title={masked ? '显示金额' : '隐藏金额'}
            >
              {masked ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
            <button
              onClick={handleLogout}
              className="rounded-control p-2 text-ink-faint transition-colors hover:bg-cinnabar-mist hover:text-cinnabar cursor-pointer"
              title="退出登录"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* 主内容 */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        {loadError && (
          <div className="mb-5 flex items-center justify-between border-l-2 border-cinnabar bg-cinnabar-mist/60 px-4 py-3 text-sm text-cinnabar">
            <span>{loadError}</span>
            <button
              onClick={loadAllData}
              className="text-xs font-medium underline cursor-pointer"
            >
              重试
            </button>
          </div>
        )}

        {loadingData && !dashboard ? (
          <div className="py-24 text-center text-sm text-ink-faint">正在读取账本...</div>
        ) : (
          <>
            {activeTab === 'dashboard' && dashboard && (
              <DashboardView
                data={dashboard}
                masked={masked}
                onAddNew={() => {
                  setEditingSnapshot(null);
                  setActiveTab('record');
                }}
                onEditSnapshot={handleStartEdit}
              />
            )}

            {activeTab === 'record' && meta && (
              <RecordFormView
                meta={meta}
                editingSnapshot={editingSnapshot}
                onSaved={handleSavedRecord}
                onCancelEdit={() => {
                  setEditingSnapshot(null);
                  setActiveTab('history');
                }}
              />
            )}

            {activeTab === 'history' && meta && (
              <HistoryView
                meta={meta}
                snapshots={snapshots}
                masked={masked}
                onEdit={handleStartEdit}
                onChanged={loadAllData}
              />
            )}

            {activeTab === 'settings' && meta && (
              <SettingsView meta={meta} onChanged={loadAllData} />
            )}
          </>
        )}
      </main>

      {/* 移动端底部导航 */}
      <nav className="sm:hidden fixed bottom-0 inset-x-0 z-20 border-t border-rule bg-sheet/95 backdrop-blur">
        <div className="flex h-16 items-stretch px-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => {
                  if (item.key !== 'record') setEditingSnapshot(null);
                  setActiveTab(item.key);
                }}
                className={`flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-celadon-deep' : 'text-ink-faint'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
