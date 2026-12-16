import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState, type FormEvent } from 'react';
import GuangheApp from './GuangheApp';

export default function App() {
  const [authorized, setAuthorized] = useState(false);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void invoke<boolean>('local_session_active').then(active => {
      if (active) setAuthorized(true);
    }).catch(() => undefined);
  }, []);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await invoke('local_login', { username, password });
      setPassword('');
      setAuthorized(true);
    } catch (reason) {
      setError(typeof reason === 'string' ? reason : '无法连接桌面程序，请使用 Tauri 启动。');
    } finally {
      setPending(false);
    }
  }

  const copyright = (
    <small className="absolute top-0 right-5 2xl:right-8 whitespace-nowrap text-[12px] leading-7 text-text-main/70">
      Copyright@2024-2027 PAISHU.AI All Rights Reserved
    </small>
  );

  if (authorized) return <>{copyright}<GuangheApp /></>;

  const inputClass = 'w-full rounded-lg border border-border-line/40 bg-bg-input px-3 py-2.5 text-sm text-text-main outline-none focus:border-primary';
  return (
    <main className="grid min-h-screen place-items-center bg-bg-main p-4 text-text-main">
      {copyright}
      <form onSubmit={login} className="w-full max-w-sm space-y-4 rounded-xl border border-border-line/30 bg-bg-panel p-6">
        <h1 className="flex items-center gap-3 text-xl font-bold"><img src="/favicon.png" alt="" width={48} height={48} />语策Agent · 本地登录</h1>
        <label className="block space-y-1.5 text-sm">
          <span>账号</span>
          <input className={inputClass} autoComplete="username" required value={username} onChange={event => setUsername(event.target.value)} />
        </label>
        <label className="block space-y-1.5 text-sm">
          <span>密码</span>
          <input className={inputClass} type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button className="w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-white focus-visible:outline-2 disabled:opacity-60" disabled={pending}>
          {pending ? '登录中…' : '登录'}
        </button>
      </form>
    </main>
  );
}
