import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Efor, ProfileId } from '@yonga/protocol';
import { api, streamMessage, type ChatProfile } from '../api.ts';
import { navigate } from '../router.ts';
import { Message, type UiMessage } from './Message.tsx';
import { Composer } from './Composer.tsx';
import { SourcePicker } from './SourcePicker.tsx';
import { lastModel, ModelPicker, rememberModel } from './ModelPicker.tsx';
import type { Notify } from '../App.tsx';

const SOURCES_KEY = 'ajan.kaynaklar';

function lastSources(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SOURCES_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

interface Props {
  conversationId: string | null;
  profiles: ChatProfile[];
  onConversationsChanged: () => void;
  notify: Notify;
}

/**
 * Efor → profil; her profilin zinciri o eforun modelini gösterir (katmana göre farklı boyutta modeller). Yüksek ayrıca
 * `x-yonga-efor: yuksek` gönderir: yüksek profili olmayan eski Gateway'de sohbet profilinin yüksek ayarları geçerli olur.
 */
const EFORLAR: { id: Efor; label: string; profile: ProfileId; title: string }[] = [
  { id: 'hizli', label: 'Hızlı', profile: 'hizli', title: 'Küçük ve hızlı model, düşünmeden kısa yanıt: soru-cevap, küçük düzeltme' },
  { id: 'normal', label: 'Normal', profile: 'sohbet', title: 'Günlük iş: kısa düşünme' },
  { id: 'yuksek', label: 'Yüksek', profile: 'yuksek', title: 'Zor hata, tasarım: daha güçlü model, uzun düşünme ve yanıt' },
  { id: 'derin', label: 'Derin', profile: 'derin', title: 'En güvenilir model, sınırsız düşünme; yanıt çok uzun sürebilir' },
];
const eforInfo = (e: Efor) => EFORLAR.find((x) => x.id === e)!;

const EFOR_KEY = 'ajan.efor';

function lastEfor(): Efor {
  try {
    const v = localStorage.getItem(EFOR_KEY);
    if (v === 'hizli' || v === 'normal' || v === 'yuksek' || v === 'derin') return v;
    // Önceki sürüm profil saklıyordu.
    if (localStorage.getItem('ajan.profil') === 'hizli') return 'hizli';
  } catch {
    /* depolama kapalı olabilir */
  }
  return 'normal';
}

/** Kayıtlı sohbetin eforu (eski sohbetlerde profilden çıkarılır). */
function eforOf(profileId: ProfileId, efor: Efor | null | undefined): Efor {
  if (efor) return efor;
  if (profileId === 'hizli') return 'hizli';
  if (profileId === 'derin') return 'derin';
  if (profileId === 'yuksek') return 'yuksek';
  return 'normal';
}

export function ChatView({ conversationId, profiles, onConversationsChanged, notify }: Props) {
  const [title, setTitle] = useState('');
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [efor, setEfor] = useState<Efor>(lastEfor);
  const [model, setModel] = useState<string | null>(lastModel);
  const wanted = eforInfo(efor).profile;
  // Yüksek profili olmayan eski Gateway: sohbet profili + x-yonga-efor: yuksek
  const profileId: ProfileId = wanted === 'yuksek' && profiles.length > 0 && !profiles.some((p) => p.id === 'yuksek') ? 'sohbet' : wanted;
  const [streaming, setStreaming] = useState(false);
  /** Model sunucusu meşgulken Gateway kuyruğundaki bekleme nedeni (yanıt başlayınca silinir). */
  const [bekleme, setBekleme] = useState<string | null>(null);
  const [collections, setCollections] = useState<string[]>(lastSources);

  const abortRef = useRef<AbortController | null>(null);
  /** Bu görünümün az önce oluşturduğu sohbet: rota değişince sunucudan yeniden yüklenmez. */
  const justCreatedRef = useRef<string | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  // Görünüm kapanırsa süren yanıtı durdur (sunucu yarım yanıtı kaydeder).
  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (conversationId && conversationId === justCreatedRef.current) {
      justCreatedRef.current = null;
      return;
    }
    abortRef.current?.abort();
    setStreaming(false);
    if (!conversationId) {
      setMessages([]);
      setTitle('');
      setCollections(lastSources());
      return;
    }
    let cancelled = false;
    api
      .conversation(conversationId)
      .then((c) => {
        if (cancelled) return;
        setTitle(c.title);
        setEfor(eforOf(c.profileId, c.efor));
        setCollections(c.collections ?? []);
        setMessages(
          c.messages.map((m) => ({
            key: `m${m.id}`,
            role: m.role,
            content: m.content,
            reasoning: m.reasoning ?? '',
            backend: m.backend,
            incomplete: m.incomplete,
            sources: m.sources,
          })),
        );
        stickRef.current = true;
      })
      .catch((err: Error) => {
        if (cancelled) return;
        notify(err.message, true);
        navigate({ name: 'new' }, true);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId, notify]);

  // En alttaysa yeni içerikle birlikte aşağı kaydır.
  useLayoutEffect(() => {
    const el = threadRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function chooseCollections(ids: string[]) {
    setCollections(ids);
    try {
      localStorage.setItem(SOURCES_KEY, JSON.stringify(ids));
    } catch {
      /* önemsiz */
    }
    if (conversationId) api.setConversationCollections(conversationId, ids).catch(() => {});
  }

  function chooseModel(v: string | null) {
    setModel(v);
    rememberModel(v);
  }

  function chooseEfor(e: Efor) {
    setEfor(e);
    try {
      localStorage.setItem(EFOR_KEY, e);
    } catch {
      /* önemsiz */
    }
  }

  async function send(text: string) {
    if (streaming) return;
    let id = conversationId;
    if (!id) {
      try {
        id = (await api.createConversation(profileId)).id;
        justCreatedRef.current = id;
        navigate({ name: 'chat', id });
      } catch (err) {
        notify((err as Error).message, true);
        return;
      }
    }

    const stamp = Date.now();
    const asstKey = `a${stamp}`;
    setMessages((ms) => [
      ...ms,
      { key: `u${stamp}`, role: 'user', content: text, reasoning: '', backend: null, incomplete: false },
      { key: asstKey, role: 'assistant', content: '', reasoning: '', backend: null, incomplete: false, streaming: true },
    ]);
    setTitle((t) => t || text.slice(0, 60));
    stickRef.current = true;

    const ac = new AbortController();
    abortRef.current = ac;
    setStreaming(true);

    // Parçalar birikir, ekrana kare başına en fazla bir kez yansıtılır.
    let content = '';
    let reasoning = '';
    let backend: string | null = null;
    let error: string | undefined;
    let incomplete = false;
    let sources: UiMessage['sources'] = null;
    let sourceNote: string | null = null;
    let raf = 0;
    const flush = () => {
      raf = 0;
      setMessages((ms) => ms.map((m) => (m.key === asstKey ? { ...m, content, reasoning, backend, sources, sourceNote } : m)));
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(flush);
    };

    try {
      await streamMessage(
        id,
        text,
        profileId,
        collections,
        (ev) => {
          switch (ev.type) {
            case 'bekliyor':
              setBekleme(ev.message);
              break;
            case 'start':
              backend = ev.backend;
              setBekleme(null);
              schedule();
              break;
            case 'sources':
              sources = ev.sources;
              sourceNote = ev.note;
              schedule();
              break;
            case 'reasoning':
              reasoning += ev.text;
              schedule();
              break;
            case 'delta':
              content += ev.text;
              schedule();
              break;
            case 'error':
              error = ev.message;
              incomplete = true;
              break;
            case 'done':
              setTitle(ev.title);
              break;
          }
        },
        ac.signal,
        efor,
        model,
      );
    } catch (err) {
      if (ac.signal.aborted) incomplete = true;
      else error = (err as Error).message;
    } finally {
      setBekleme(null);
      if (raf) cancelAnimationFrame(raf);
      setMessages((ms) =>
        ms.map((m) => (m.key === asstKey ? { ...m, content, reasoning, backend, sources, sourceNote, streaming: false, error, incomplete } : m)),
      );
      if (abortRef.current === ac) {
        abortRef.current = null;
        setStreaming(false);
      }
      onConversationsChanged();
    }
  }

  const current = profiles.find((p) => p.id === profileId);
  const composer = (
    <Composer
      controls={
        <>
          <div className="segmented" role="radiogroup" aria-label="Efor">
            {EFORLAR.map((e) => {
              const p = profiles.find((x) => x.id === e.profile) ?? (e.profile === 'yuksek' ? profiles.find((x) => x.id === 'sohbet') : undefined);
              const ok = p?.available === true;
              return (
                <button
                  key={e.id}
                  role="radio"
                  aria-checked={e.id === efor}
                  className={e.id === efor ? 'on' : ''}
                  disabled={!ok && e.id !== efor}
                  title={ok ? e.title : `${e.title} — şu an kullanılabilir model sunucusu yok`}
                  onClick={() => chooseEfor(e.id)}
                >
                  {e.label}
                </button>
              );
            })}
          </div>
          <ModelPicker value={model} onChange={chooseModel} efor={efor} disabled={streaming} />
          <SourcePicker selected={collections} onChange={chooseCollections} />
        </>
      }
      status={
        profiles.length > 0 && !current?.available ? (
          <span className="err-text mono" style={{ fontSize: 11.5 }}>
            model sunucusu yok
          </span>
        ) : streaming && bekleme ? (
          <span className="faint mono" style={{ fontSize: 11.5 }} title={bekleme}>
            sırada · {bekleme}
          </span>
        ) : (
          efor === 'derin' && (
            <span className="faint mono" style={{ fontSize: 11.5 }}>
              derin: yanıt uzun sürebilir
            </span>
          )
        )
      }
      disabled={profiles.length > 0 && !current?.available}
      placeholder="Soru sorun, kod yapıştırın veya bir mimariyi tartışın…"
      hint="Enter gönder · Shift+Enter yeni satır · yanıtlar kontrol edilmeden üretime alınmamalıdır"
      streaming={streaming}
      onSend={(t) => void send(t)}
      onStop={() => abortRef.current?.abort()}
      autoFocus
    />
  );

  if (!conversationId && messages.length === 0) {
    return (
      <>
        <div className="topbar">
          <span className="topbar-title faint">Yeni sohbet</span>
        </div>
        <div className="empty">
          <div className="empty-inner">
            <h1>Ne üzerinde çalışıyoruz?</h1>
            <p className="muted">Gömülü C/C++ kodu, sürücüler, RTOS, yazılım mimarisi ve teknik dokümantasyon.</p>
            {composer}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="topbar">
        <span className="topbar-title">{title || 'Sohbet'}</span>
        <span className="grow" />
        <span className="badge" title={eforInfo(efor).title}>
          efor: {eforInfo(efor).label.toLocaleLowerCase('tr')}
        </span>
      </div>
      <div
        className="thread"
        ref={threadRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        <div className="thread-col">
          {messages.map((m) => (
            <Message key={m.key} m={m} />
          ))}
        </div>
      </div>
      {composer}
    </>
  );
}
