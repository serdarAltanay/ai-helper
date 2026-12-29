import { useState, type FormEvent, type ReactNode } from 'react';
import type { Me } from '@yonga/protocol';
import { api } from '../api.ts';
import { navigate, type AdminTab } from '../router.ts';
import { IconLogout } from '../icons.tsx';
import type { Notify } from '../App.tsx';
import { AccessTab } from './AccessTab.tsx';
import { ModelsTab } from './ModelsTab.tsx';
import { AuditTab } from './AuditTab.tsx';
import { SystemTab } from './SystemTab.tsx';
import { DocumentsTab } from './DocumentsTab.tsx';
import { IzlemeTab } from './IzlemeTab.tsx';
import { KuyrukTab } from './KuyrukTab.tsx';
import { ServerTab } from './ServerTab.tsx';

interface Props {
  me: Me;
  tab: AdminTab;
  onMeChanged: () => Promise<void>;
  onProfilesChanged: () => void;
  notify: Notify;
}

const TABS: { id: AdminTab; label: string }[] = [
  { id: 'erisim', label: 'Erişim' },
  { id: 'modeller', label: 'Modeller' },
  { id: 'izleme', label: 'İzleme' },
  { id: 'kuyruk', label: 'İş kuyruğu' },
  { id: 'sunucu', label: 'Sunucu' },
  { id: 'dokumanlar', label: 'Dokümanlar' },
  { id: 'denetim', label: 'Denetim' },
  { id: 'sistem', label: 'Sistem' },
];

export function AdminView({ me, tab, onMeChanged, onProfilesChanged, notify }: Props) {
  if (me.role !== 'admin') {
    return (
      <Gate title="Yönetici erişimi yok">
        Bu bilgisayarın IP adresi (<span className="mono">{me.ip}</span>) yönetici olarak tanımlı değil.
      </Gate>
    );
  }
  if (me.admin.setupRequired) {
    return me.admin.canSetup ? (
      <SetupForm onDone={onMeChanged} />
    ) : (
      <Gate title="İlk kurulum bekleniyor">
        Yönetici parolası henüz belirlenmemiş. İlk kurulum güvenlik nedeniyle yalnızca sunucunun kendisinden (localhost) yapılabilir.
      </Gate>
    );
  }
  if (!me.admin.loggedIn) return <LoginForm onDone={onMeChanged} />;

  async function logout() {
    await api.admin.logout().catch(() => undefined);
    await onMeChanged();
  }

  return (
    <>
      <div className="topbar" style={{ padding: '0 12px 0 20px' }}>
        <span className="topbar-title" style={{ marginRight: 12, flex: 'none' }}>
          Yönetim
        </span>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={`tab${t.id === tab ? ' on' : ''}`} onClick={() => navigate({ name: 'admin', tab: t.id })}>
              {t.label}
            </button>
          ))}
        </nav>
        <span className="grow" />
        <button className="btn ghost sm" onClick={() => void logout()}>
          <IconLogout size={14} /> Oturumu kapat
        </button>
      </div>
      <div className="page">
        <div className="page-col">
          {tab === 'erisim' && <AccessTab me={me} notify={notify} />}
          {tab === 'modeller' && <ModelsTab notify={notify} onProfilesChanged={onProfilesChanged} />}
          {tab === 'izleme' && <IzlemeTab notify={notify} />}
          {tab === 'kuyruk' && <KuyrukTab />}
          {tab === 'sunucu' && <ServerTab notify={notify} />}
          {tab === 'dokumanlar' && <DocumentsTab notify={notify} />}
          {tab === 'denetim' && <AuditTab notify={notify} />}
          {tab === 'sistem' && <SystemTab notify={notify} onMeChanged={onMeChanged} />}
        </div>
      </div>
    </>
  );
}

function Gate({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="page">
      <div className="auth-box">
        <h1>{title}</h1>
        <p>{children}</p>
      </div>
    </div>
  );
}

function LoginForm({ onDone }: { onDone: () => Promise<void> }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.admin.login(password);
      await onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="auth-box">
        <h1>Yönetici girişi</h1>
        <p>IP adresiniz yönetici listesinde. Devam etmek için yönetici parolasını girin.</p>
        <form onSubmit={submit}>
          <input className="input" type="password" autoFocus placeholder="Parola" value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <div className="err-text">{error}</div>}
          <button className="btn primary" disabled={busy || !password}>
            Giriş yap
          </button>
        </form>
      </div>
    </div>
  );
}

function SetupForm({ onDone }: { onDone: () => Promise<void> }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (a !== b) return setError('Parolalar eşleşmiyor.');
    setBusy(true);
    setError('');
    try {
      await api.admin.setup(a);
      await onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="auth-box">
        <h1>İlk kurulum</h1>
        <p>
          Yönetici parolasını belirleyin (en az 10 karakter). Bu parola, yönetici IP'lerinden panele girişte istenir. Kurtarma için
          internet olmadığından parolayı güvenli bir yerde saklayın.
        </p>
        <form onSubmit={submit}>
          <input className="input" type="password" autoFocus placeholder="Parola" value={a} onChange={(e) => setA(e.target.value)} />
          <input className="input" type="password" placeholder="Parola (tekrar)" value={b} onChange={(e) => setB(e.target.value)} />
          {error && <div className="err-text">{error}</div>}
          <button className="btn primary" disabled={busy || !a || !b}>
            Parolayı belirle
          </button>
        </form>
      </div>
    </div>
  );
}
