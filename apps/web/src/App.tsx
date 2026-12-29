import { useCallback, useEffect, useState } from 'react';
import type { AgentInfo, AgentSessionInfo, ConversationSummary, Me } from '@yonga/protocol';
import { agentApi, api, ApiError, yerelAnahtarAl, yerelSohbetMi, type ChatProfile } from './api.ts';
import { isAgentRoute, useBolum, useRoute } from './router.ts';
import { Sidebar } from './components/Sidebar.tsx';
import { ChatView } from './components/ChatView.tsx';
import { AgentHome, type AgentStatus } from './components/agent/AgentHome.tsx';
import { AgentSessionView } from './components/agent/AgentSessionView.tsx';
import { BilgisayarView } from './components/BilgisayarView.tsx';
import { AdminView } from './admin/AdminView.tsx';
import { BrandMark, IconMenu } from './icons.tsx';

export interface Toast {
  text: string;
  error?: boolean;
}
export type Notify = (text: string, error?: boolean) => void;

export function App() {
  const route = useRoute();
  const [me, setMe] = useState<Me | null>(null);
  /** Yerel ajan açık ama Gateway'e ulaşılamıyor (ya da erişim izni yok): açıklaması. */
  const [gatewayHatasi, setGatewayHatasi] = useState<string | null>(null);
  const [fatal, setFatal] = useState<{ text: string; ip?: string } | null>(null);
  /** null: henüz alınamadı ("yok" ile karışmasın). */
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null);
  const [profiles, setProfiles] = useState<ChatProfile[]>([]);
  const [toast, setToast] = useState<Toast | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const [agentStatus, setAgentStatus] = useState<AgentStatus>('yukleniyor');
  const [agentInfo, setAgentInfo] = useState<AgentInfo | null>(null);
  const [agentSessions, setAgentSessions] = useState<AgentSessionInfo[] | null>(null);
  const onAgent = isAgentRoute(route);
  const bolum = useBolum(route);
  const ajanListesi = bolum === 'ajan';

  // Dar ekranda kenar çubuğu, sayfa değişince kapanır.
  useEffect(() => setSideOpen(false), [route]);

  const notify: Notify = useCallback((text, error = false) => setToast({ text, error }), []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.error ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadMe = useCallback(async (yenidenDene = true) => {
    try {
      const m = await api.me();
      setMe(m);
      setGatewayHatasi(null);
      document.title = m.appName;
    } catch (err) {
      // Saklanan yerel anahtar eskimiş olabilir: bir kez yenisini iste.
      if (yenidenDene && err instanceof ApiError && err.status === 401 && (await yerelAnahtarAl(true))) return loadMe(false);
      // Gateway'e ulaşılamıyor ama yerel ajan açık: arayüz yine açılır (geçmiş ajan oturumları, CLI modelleri).
      const yerel = err instanceof ApiError && err.status === 401 ? null : await agentApi.info().catch(() => null);
      if (yerel) {
        setGatewayHatasi((err as Error).message);
        setMe((m) => m ?? { ip: '', role: 'user', admin: { setupRequired: false, canSetup: false, loggedIn: false }, appName: 'Yonga', version: yerel.version });
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        const ip = /\(([^)]+)\)/.exec(err.message)?.[1];
        setFatal({ text: 'Bu bilgisayarın erişim izni yok.', ip });
      } else if (err instanceof ApiError && err.status === 401) {
        // `yonga ui` yerel sunucusu: adres anahtarsız ya da eski anahtarla açılmış.
        setFatal({ text: err.message });
      } else {
        setFatal({ text: `Sunucuya ulaşılamadı: ${(err as Error).message}` });
      }
    }
  }, []);

  // Sunucudaki sohbetler + bu bilgisayarda tutulanlar (CLI modelleri). Biri alınamazsa öbürü yine görünür.
  const refreshConversations = useCallback(async () => {
    const [sunucu, yerel] = await Promise.all([api.conversations().catch(() => null), agentApi.sohbetler().catch(() => null)]);
    setConversations((eski) => {
      const yerelListe = Array.isArray(yerel) ? yerel : (eski ?? []).filter((c) => yerelSohbetMi(c.id));
      if (!sunucu && !eski && !yerelListe.length) return null;
      return [...(sunucu ?? (eski ?? []).filter((c) => !yerelSohbetMi(c.id))), ...yerelListe].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    });
  }, []);

  const refreshProfiles = useCallback(async () => {
    try {
      setProfiles(await api.profiles());
    } catch {
      /* geçici hata: sessiz */
    }
  }, []);

  // Yerel ajan: arayüz `yonga ui` üzerinden açıldıysa /agent/api vardır; Gateway'den açıldıysa yoktur.
  const loadAgent = useCallback(async () => {
    try {
      setAgentInfo(await agentApi.info());
      setAgentStatus('hazir');
    } catch (err) {
      setAgentStatus(err instanceof ApiError && err.status === 401 ? 'anahtar' : 'yok');
    }
  }, []);

  const refreshAgentSessions = useCallback(async () => {
    try {
      setAgentSessions(await agentApi.sessions());
    } catch {
      /* geçici hata: sessiz */
    }
  }, []);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  // Gateway geri gelince sayfa kendiliğinden toparlansın.
  useEffect(() => {
    if (!gatewayHatasi) return;
    const t = setInterval(() => void loadMe(), 15_000);
    return () => clearInterval(t);
  }, [gatewayHatasi, loadMe]);

  // Ajan sekmesine her girişte yerel ajanı ve Gateway durumunu tazele.
  useEffect(() => {
    if (onAgent || agentStatus === 'yukleniyor') void loadAgent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onAgent, loadAgent]);

  // Kenar çubuğunda ajan oturumları görünürken listeyi (çalışıyor işaretleri) güncel tut.
  useEffect(() => {
    if (agentStatus !== 'hazir') return;
    void refreshAgentSessions();
    if (!ajanListesi) return;
    const t = setInterval(() => void refreshAgentSessions(), 10_000);
    return () => clearInterval(t);
  }, [agentStatus, ajanListesi, refreshAgentSessions]);

  useEffect(() => {
    if (!me) return;
    void refreshConversations();
    void refreshProfiles();
    const t = setInterval(() => void refreshProfiles(), 15_000);
    return () => clearInterval(t);
  }, [me, refreshConversations, refreshProfiles]);

  // İlk liste isteği geçici bir hatayla düştüyse geçmiş kullanıcı bir şey yapmadan gelsin.
  useEffect(() => {
    if (!me || conversations !== null || gatewayHatasi) return;
    const t = setInterval(() => void refreshConversations(), 3000);
    return () => clearInterval(t);
  }, [me, conversations, gatewayHatasi, refreshConversations]);

  if (fatal) {
    return (
      <div className="center-msg">
        <div className="row" style={{ marginBottom: 18 }}>
          <BrandMark className="brand-mark" />
          <span className="brand-name">Yonga</span>
        </div>
        <h1 style={{ font: '400 22px var(--font-serif)', margin: '0 0 10px' }}>{fatal.text}</h1>
        {fatal.ip && (
          <p className="muted">
            IP adresiniz: <span className="mono" style={{ color: 'var(--accent)' }}>{fatal.ip}</span>. Bu adresi sistem yöneticisine
            iletin; yönetim panelindeki Erişim listesine eklendikten sonra sayfayı yenileyin.
          </p>
        )}
      </div>
    );
  }

  if (!me) {
    return (
      <div className="acilis">
        <span className="brand-name">Yonga</span>
        <span>açılıyor…</span>
      </div>
    );
  }

  return (
    <div className="app">
      <button className="btn icon side-toggle" title="Menü" aria-label="Menü" onClick={() => setSideOpen((o) => !o)}>
        <IconMenu />
      </button>
      <div className={`scrim${sideOpen ? ' open' : ''}`} onClick={() => setSideOpen(false)} />
      <Sidebar
        me={me}
        route={route}
        bolum={bolum}
        open={sideOpen}
        conversations={conversations}
        sunucuYok={gatewayHatasi !== null}
        onChanged={refreshConversations}
        agentStatus={agentStatus}
        agentSessions={agentSessions}
        onAgentChanged={refreshAgentSessions}
        notify={notify}
      />
      <main className="main">
        {gatewayHatasi && route.name !== 'admin' && (
          <div className="ust-serit" role="status">
            Sunucuya (Gateway) ulaşılamıyor; yalnızca <a href="#/bilgisayar">Bu bilgisayar</a> sayfasında ekli modeller kullanılabilir. <span className="faint">{gatewayHatasi}</span>
          </div>
        )}
        {route.name === 'admin' ? (
          <AdminView me={me} tab={route.tab} onMeChanged={loadMe} onProfilesChanged={refreshProfiles} notify={notify} />
        ) : route.name === 'bilgisayar' && agentStatus !== 'yok' ? (
          <BilgisayarView info={agentInfo} notify={notify} />
        ) : route.name === 'agentSession' && agentStatus === 'hazir' ? (
          <AgentSessionView key={route.id} id={route.id} notify={notify} onSessionsChanged={refreshAgentSessions} />
        ) : onAgent ? (
          <AgentHome status={agentStatus} info={agentInfo} notify={notify} onSessionsChanged={refreshAgentSessions} />
        ) : (
          <ChatView
            conversationId={route.name === 'chat' ? route.id : null}
            profiles={profiles}
            onConversationsChanged={refreshConversations}
            notify={notify}
          />
        )}
      </main>
      {toast && <div className={`toast${toast.error ? ' error' : ''}`}>{toast.text}</div>}
    </div>
  );
}
