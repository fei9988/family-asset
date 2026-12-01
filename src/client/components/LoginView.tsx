import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { api, ApiError } from '../api';

interface LoginViewProps {
  configured: boolean;
  onSuccess: () => void;
}

export function LoginView({ configured, onSuccess }: LoginViewProps) {
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!passcode.trim()) {
      setError('请输入家庭访问口令');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await api.login(passcode.trim());
      onSuccess();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '登录失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="reveal w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <span className="seal h-11 w-11 text-xl">家</span>
          <div>
            <div className="font-display text-xl font-semibold text-ink">家庭资产账本</div>
            <div className="text-xs text-ink-faint">记录积累，看清方向。</div>
          </div>
        </div>

        <div className="sheet overflow-hidden">
          <div className="border-b border-rule px-7 py-6">
            <h1 className="text-2xl text-ink">打开账本</h1>
            <p className="mt-1 text-sm text-ink-soft">输入家庭口令，查看和记录资产。</p>
          </div>

          <div className="px-7 py-6">
            {!configured && (
              <div className="mb-5 border-l-2 border-brass bg-brass-mist/60 px-3.5 py-3 text-xs leading-relaxed text-brass">
                服务端尚未配置 <code className="font-semibold">APP_PASSCODE</code>。
                请先运行 <code>npx wrangler secret put APP_PASSCODE</code>，或本地配置 <code>.dev.vars</code>。
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
              <div>
                <label className="mb-2 block text-xs text-ink-soft" htmlFor="passcode">
                  访问口令
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-0 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
                  <input
                    id="passcode"
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="输入家庭口令"
                    autoFocus
                    autoComplete="current-password"
                    className="w-full border-0 border-b border-rule bg-transparent py-2.5 pl-7 pr-2 text-base text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-celadon"
                  />
                </div>
              </div>

              {error && (
                <p className="border-l-2 border-cinnabar bg-cinnabar-mist/60 px-3 py-2 text-xs text-cinnabar">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading || !configured}
                className="w-full rounded-control bg-ink py-3 text-sm font-medium text-sheet transition-colors hover:bg-celadon-deep disabled:cursor-not-allowed disabled:bg-ink-faint/40 cursor-pointer"
              >
                {loading ? '验证中...' : '进入账本'}
              </button>
            </form>

            <p className="mt-6 text-center text-[11px] text-ink-faint">
              登录状态在当前设备保持 30 天
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
