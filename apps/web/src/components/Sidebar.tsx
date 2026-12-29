import { useEffect, useState, type ReactNode } from 'react';
import type { AgentSessionInfo, ConversationSummary, Me } from '@yonga/protocol';
import { agentApi, api, yerelSohbetMi } from '../api.ts';
import { navigate, type Bolum, type Route } from '../router.ts';
import { groupByAge } from '../util.ts';
import { BrandMark, IconFolder, IconPlus, IconSettings, IconTrash } from '../icons.tsx';
import { baseName } from './agent/FolderPicker.tsx';
import { yerelAdres } from './agent/YerelAjanBekle.tsx';
import type { AgentStatus } from './agent/AgentHome.tsx';
import type { Notify } from '../App.tsx';

interface Props {
  me: Me;
  route: Route;
  /** Gösterilen liste: Yönetim açıkken en son kullanılan bölüm. */
  bolum: Bolum;
  /** Dar ekranda açık mı (geniş ekranda etkisiz). */
  open: boolean;
  /** null: henüz alınamadı. */
  conversations: ConversationSummary[] | null;
  /** Gateway'e ulaşılamıyor: sunucudaki geçmiş eksik olabilir. */
  sunucuYok: boolean;
  onChanged: () => void;
  agentStatus: AgentStatus;
  agentSessions: AgentSessionInfo[] | null;
  onAgentChanged: () => void;
  notify: Notify;
}

/** İki adımlı silme: ilk tık "Sil?" durumuna geçirir, 3 sn içinde ikinci tık siler. */
function useArmed() {
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return [armed, setArmed] as const;
}

function DeleteButton({ armed, title, onClick }: { armed: boolean; title: string; onClick: () => void }) {
  return (
    <button
      className={`btn ghost sm${armed ? ' danger' : ' icon'}`}
      style={armed ? { color: 'var(--err)' } : undefined}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {armed ? 'Sil?' : <IconTrash size={14} />}
    </button>
  );
}

const Bilgi = ({ children }: { children: ReactNode }) => (
  <div className="side-group faint" style={{ fontSize: 12.5 }}>
    {children}
  </div>
);

export function Sidebar({ me, route, bolum, open, conversations, sunucuYok, onChanged, agentStatus, agentSessions, onAgentChanged, notify }: Props) {
  const [armed, setArmed] = useArmed();
  const agentTab = bolum === 'ajan';
  /** Sayfa Gateway'den açıldı ve bu bilgisayarda yerel ajan çalışıyor: geçmişin yerelde duran kısmı onun adresinde. */
  const yerelAjan = agentStatus === 'yok' ? (me.istemci?.ajan ?? null) : null;

  async function removeConversation(id: string) {
    if (armed !== id) return setArmed(id);
    setArmed(null);
    try {
      await api.deleteConversation(id);
      if (route.name === 'chat' && route.id === id) navigate({ name: 'new' });
      onChanged();
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  async function removeSession(id: string) {
    if (armed !== id) return setArmed(id);
    setArmed(null);
    try {
      await agentApi.remove(id);
      if (route.name === 'agentSession' && route.id === id) navigate({ name: 'agent' });
      onAgentChanged();
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  const activeId = route.name === 'chat' || route.name === 'agentSession' ? route.id : null;

  return (
    <aside className={`side${open ? ' open' : ''}`}>
      <div className="brand">
        <BrandMark className="brand-mark" />
        <span className="brand-name">{me.appName}</span>
        <span className="brand-ver">v{me.version}</span>
      </div>

      <div className="side-tabs" role="tablist">
        <button role="tab" aria-selected={!agentTab} className={`side-tab${!agentTab ? ' on' : ''}`} onClick={() => navigate({ name: 'new' })}>
          Sohbet
        </button>
        <button
          role="tab"
          aria-selected={agentTab}
          className={`side-tab${agentTab ? ' on' : ''}`}
          onClick={() => navigate({ name: 'agent' })}
          title="Bilgisayarınızdaki bir klasörde dosya okuyan, değiştiren ve komut çalıştıran ajan"
        >
          Ajan
        </button>
      </div>

      <div className="side-actions">
        {agentTab ? (
          <button className="btn" onClick={() => navigate({ name: 'agent' })} disabled={agentStatus !== 'hazir'}>
            <IconPlus /> Yeni ajan oturumu
          </button>
        ) : (
          <button className="btn" onClick={() => navigate({ name: 'new' })}>
            <IconPlus /> Yeni sohbet
          </button>
        )}
      </div>

      <nav className="side-list">
        {agentTab ? (
          <>
            {agentStatus === 'yukleniyor' && <Bilgi>Geçmiş yükleniyor…</Bilgi>}
            {yerelAjan && (
              <Bilgi>
                Oturumlar bu bilgisayarın yerel adresinde: <a href={yerelAdres(yerelAjan.port)}>127.0.0.1:{yerelAjan.port}</a>
              </Bilgi>
            )}
            {!yerelAjan && (agentStatus === 'yok' || agentStatus === 'anahtar') && <Bilgi>Yerel ajan bağlı değil.</Bilgi>}
            {agentStatus === 'hazir' && !agentSessions?.length && <Bilgi>{agentSessions ? 'Henüz ajan oturumu yok.' : 'Geçmiş yükleniyor…'}</Bilgi>}
            {agentStatus === 'hazir' &&
              groupByAge((agentSessions ?? []).map((s) => ({ ...s, updatedAt: s.updated }))).map((g) => (
                <div key={g.label}>
                  <div className="side-group label">{g.label}</div>
                  {g.items.map((s) => (
                    <div
                      key={s.id}
                      className={`conv two${s.id === activeId ? ' active' : ''}`}
                      onClick={() => navigate({ name: 'agentSession', id: s.id })}
                      title={`${s.title}\n${s.root}`}
                    >
                      <div className="conv-main">
                        <span className="conv-title">{s.title || 'Yeni oturum'}</span>
                        <span className="conv-sub mono">
                          {s.busy && <span className="dot busy" title="Çalışıyor" />}
                          {baseName(s.root)}
                        </span>
                      </div>
                      <DeleteButton armed={armed === s.id} title="Oturum kaydını sil (dosyalara dokunulmaz)" onClick={() => void removeSession(s.id)} />
                    </div>
                  ))}
                </div>
              ))}
          </>
        ) : (
          <>
            {!conversations?.length && <Bilgi>{sunucuYok ? 'Sunucudaki sohbetler şu an alınamıyor.' : conversations ? 'Henüz sohbet yok.' : 'Geçmiş yükleniyor…'}</Bilgi>}
            {groupByAge(conversations ?? []).map((g) => (
              <div key={g.label}>
                <div className="side-group label">{g.label}</div>
                {g.items.map((c) => (
                  <div
                    key={c.id}
                    className={`conv${c.id === activeId ? ' active' : ''}`}
                    onClick={() => navigate({ name: 'chat', id: c.id })}
                    title={yerelSohbetMi(c.id) ? `${c.title}\nBu bilgisayarda saklanıyor` : c.title}
                  >
                    <span className="conv-title">{c.title}</span>
                    {yerelSohbetMi(c.id) && <span className="conv-etiket mono">yerel</span>}
                    <DeleteButton armed={armed === c.id} title="Sohbeti sil" onClick={() => void removeConversation(c.id)} />
                  </div>
                ))}
              </div>
            ))}
            {yerelAjan && yerelAjan.sohbet > 0 && (
              <Bilgi>
                Bu bilgisayarda saklanan {yerelAjan.sohbet} sohbet daha var: <a href={yerelAdres(yerelAjan.port, '#/')}>aç</a>
              </Bilgi>
            )}
          </>
        )}
      </nav>

      <div className="side-foot">
        {agentStatus === 'hazir' && (
          <a className={`nav-link${route.name === 'bilgisayar' ? ' active' : ''}`} href="#/bilgisayar" title="Yerel ajan ve kendi yapay zekâ hizmetiniz">
            <IconFolder /> Bu bilgisayar
          </a>
        )}
        {me.role === 'admin' && (
          <a className={`nav-link${route.name === 'admin' ? ' active' : ''}`} href="#/yonetim/erisim">
            <IconSettings /> Yönetim
          </a>
        )}
        <div className="whoami" title="Bu bilgisayarın IP adresi ve rolü">
          <span className="dot up" />
          <span>{me.ip}</span>
          <span className="grow" />
          <span>{me.role === 'admin' ? 'yönetici' : 'kullanıcı'}</span>
        </div>
      </div>
    </aside>
  );
}
