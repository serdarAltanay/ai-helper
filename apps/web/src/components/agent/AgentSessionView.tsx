import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AgentEffort, AgentEnvelope, AgentMode, AgentSessionInfo, PermissionDecision } from '@yonga/protocol';
import { agentApi, cliModeliMi, streamAgentEvents } from '../../api.ts';
import { CliUyarisi } from '../CliUyarisi.tsx';
import { KuyrukSeridi } from '../KuyrukSeridi.tsx';
import { navigate } from '../../router.ts';
import { Composer } from '../Composer.tsx';
import { AjanEkListesi, useAjanEkleri } from '../Ekler.tsx';
import { AssistantBody } from '../Message.tsx';
import { IconFolder, Ucus } from '../../icons.tsx';
import { buildView, type Item } from './timeline.ts';
import { EFFORTS, EffortSwitch, MODES, ModeSwitch, SummaryCard, TodoPanel, ToolRow, type PermissionActions } from './parts.tsx';
import { ModelPicker, rememberModel } from '../ModelPicker.tsx';
import { agentExtra } from './jobs-api.ts';
import { baseName } from './FolderPicker.tsx';
import type { Notify } from '../../App.tsx';

interface Props {
  id: string;
  notify: Notify;
  onSessionsChanged: () => void;
}

type LivePartial = { content: string; reasoning: string };

const fmtK = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const MODE_LABEL: Record<AgentMode, string> = { sor: 'Sor', otomatik: 'Otomatik', plan: 'Plan' };

export function AgentSessionView({ id, notify, onSessionsChanged }: Props) {
  const [info, setInfo] = useState<AgentSessionInfo | null>(null);
  const [envs, setEnvs] = useState<AgentEnvelope[]>([]);
  const [busy, setBusy] = useState(false);
  const [partial, setPartial] = useState<LivePartial | null>(null);
  const [usage, setUsage] = useState<{ used: number; limit: number } | null>(null);
  const [conn, setConn] = useState<'baglaniyor' | 'acik' | 'kopuk'>('baglaniyor');

  const ekler = useAjanEkleri(notify);
  const threadRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const changedRef = useRef(onSessionsChanged);
  changedRef.current = onSessionsChanged;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  // Durum yükle, sonra olay akışına bağlan (kopunca kaldığı yerden yeniden bağlanır).
  useEffect(() => {
    let cancelled = false;
    const ac = new AbortController();
    let lastSeq = 0;
    let opened = 0;

    // Gelen olaylar biriktirilir ve kısa aralıklarla tek seferde yansıtılır (arka plan sekmede de çalışır).
    let pending: AgentEnvelope[] = [];
    let live: LivePartial | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      if (pending.length) {
        const add = pending;
        pending = [];
        setEnvs((e) => e.concat(add));
      }
      setPartial(live ? { ...live } : null);
    };
    const schedule = () => {
      if (!timer) timer = setTimeout(flush, 40);
    };

    const onEnv = (env: AgentEnvelope) => {
      const ev = env.ev;
      if (env.seq === 0) {
        if (ev.t === 'assistant_start') live = { content: '', reasoning: '' };
        else if (ev.t === 'delta' && live) live.content += ev.text;
        else if (ev.t === 'reasoning' && live) live.reasoning += ev.text;
        else if (ev.t === 'usage') setUsage({ used: ev.used, limit: ev.limit });
        schedule();
        return;
      }
      if (env.seq <= lastSeq) return;
      lastSeq = env.seq;
      pending.push(env);
      if (ev.t === 'assistant' || ev.t === 'turn_end') live = null;
      if (ev.t === 'user') {
        setBusy(true);
        // Oturumun başlığı ilk mesajla belli olur
        if (ev.turn === 1) {
          agentApi
            .state(id)
            .then((s) => !cancelled && setInfo(s.info))
            .catch(() => {});
          changedRef.current();
        }
      }
      if (ev.t === 'turn_end') {
        setBusy(false);
        if (ev.summary.context) setUsage(ev.summary.context);
        changedRef.current();
      }
      if (ev.t === 'mode') setInfo((i) => i && { ...i, mode: ev.mode });
      if (ev.t === 'effort') setInfo((i) => i && { ...i, effort: ev.effort });
      if (ev.t === 'model_retry') live = null; // kopan denemenin yarım yanıtı atıldı
      schedule();
    };

    ekler.birak(); // gönderilmemiş ekler önceki oturuma aitti
    setInfo(null);
    setEnvs([]);
    setPartial(null);
    setUsage(null);
    setBusy(false);
    setConn('baglaniyor');
    stickRef.current = true;

    void (async () => {
      try {
        const st = await agentApi.state(id);
        if (cancelled) return;
        setInfo(st.info);
        setBusy(st.info.busy);
        setEnvs(st.events);
        lastSeq = st.events.length ? st.events[st.events.length - 1]!.seq : 0;
      } catch (err) {
        if (cancelled) return;
        notifyRef.current((err as Error).message, true);
        navigate({ name: 'agent' }, true);
        return;
      }
      let delay = 500;
      while (!cancelled) {
        try {
          await streamAgentEvents(id, lastSeq, onEnv, ac.signal, () => {
            setConn('acik');
            delay = 500;
            // Yeniden bağlanmada sunucu yeniden başlamış olabilir: çalışıyor bilgisini tazele.
            if (opened++ > 0)
              agentApi
                .state(id)
                .then((s) => !cancelled && setBusy(s.info.busy))
                .catch(() => {});
          });
        } catch {
          /* bağlantı koptu */
        }
        if (cancelled) return;
        setConn('kopuk');
        live = null; // yarım yanıt yeniden bağlanınca baştan gönderilir
        schedule();
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 2, 5000);
      }
    })();

    return () => {
      cancelled = true;
      ac.abort();
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const view = useMemo(() => buildView(envs, info?.mode ?? 'sor'), [envs, info?.mode]);

  // Çalışan arka plan işinin oturumu başka bir süreçte yazılıyor: durumu aralıklarla diskten tazele.
  const jobRunning = !!info?.job && busy;
  useEffect(() => {
    if (!jobRunning) return;
    let cancelled = false;
    const t = setInterval(() => {
      agentApi
        .state(id)
        .then((st) => {
          if (cancelled) return;
          setEnvs(st.events);
          setInfo(st.info);
          setBusy(st.info.busy);
        })
        .catch(() => {});
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [id, jobRunning]);

  // En alttaysa yeni içerikle birlikte aşağı kaydır.
  useLayoutEffect(() => {
    const el = threadRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [envs, partial, busy]);

  const actions: PermissionActions = useMemo(
    () => ({
      live: busy,
      answer: async (reqId: string, decision: PermissionDecision, note?: string) => {
        try {
          await agentApi.answer(id, reqId, decision, note);
        } catch (err) {
          notifyRef.current((err as Error).message, true);
        }
      },
    }),
    [id, busy],
  );

  async function send(text: string): Promise<boolean> {
    try {
      await agentApi.send(
        id,
        text,
        ekler.hazir.map((e) => e.id),
      );
      ekler.gonderildi();
      setBusy(true);
      stickRef.current = true;
      return true;
    } catch (err) {
      notify((err as Error).message, true);
      return false;
    }
  }

  async function changeMode(m: AgentMode) {
    try {
      setInfo(await agentApi.setMode(id, m));
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  async function changeModel(v: string | null) {
    try {
      setInfo(await agentExtra.setModel(id, v));
      rememberModel(v);
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  async function changeEffort(e: AgentEffort) {
    try {
      setInfo(await agentExtra.setEffort(id, e));
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  async function undo(turn: number, force: boolean): Promise<string[] | null> {
    try {
      const r = await agentApi.undo(id, turn, force);
      if (r.restored.length) notify(`${r.restored.length} dosya geri alındı.`);
      return r.conflicts;
    } catch (err) {
      notify((err as Error).message, true);
      return null;
    }
  }

  if (!info) {
    return (
      <div className="topbar">
        <span className="topbar-title faint">Yükleniyor…</span>
      </div>
    );
  }

  const ctx = usage ?? view.context;
  const pct = ctx ? Math.min(100, Math.round((ctx.used / ctx.limit) * 100)) : 0;
  const modeInfo = MODES.find((m) => m.id === view.mode)!;
  const effort: AgentEffort = info.effort ?? 'normal';
  const effortInfo = EFFORTS.find((e) => e.id === effort)!;
  // Daha sonraki turlarda geri alınmamış değişiklik var mı (geri alma o turdan itibaren hepsini kapsar).
  const changedTurns = view.items.filter((i): i is Extract<Item, { k: 'summary' }> => i.k === 'summary' && !i.undone && i.summary.files.length > 0);
  const lastChangedTurn = changedTurns.length ? changedTurns[changedTurns.length - 1]!.summary.turn : 0;

  return (
    <>
      <div className="topbar">
        <span className="topbar-title">{info.title || 'Ajan oturumu'}</span>
        <span className="chip mono" title={info.root}>
          <IconFolder size={13} />
          {baseName(info.root)}
        </span>
        <span className="grow" />
        {conn === 'kopuk' && <span className="err-text mono" style={{ fontSize: 11.5 }}>bağlantı koptu, yeniden deneniyor</span>}
        {ctx && (
          <span className="meter" title={`Bağlam: ${ctx.used.toLocaleString('tr-TR')} / ${ctx.limit.toLocaleString('tr-TR')} token. %55'te eski araç çıktıları, %70'te eski turlar özetlenir.`}>
            <span className="label">Bağlam</span>
            <span className="meter-bar">
              <span className={pct >= 70 ? 'hi' : ''} style={{ width: `${pct}%` }} />
            </span>
            <span className="mono">
              {fmtK(ctx.used)}/{fmtK(ctx.limit)}
            </span>
          </span>
        )}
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
          {view.items.map((it) => (
            <ItemView
              key={it.key}
              oturum={id}
              it={it}
              actions={actions}
              busy={busy}
              lastChangedTurn={lastChangedTurn}
              onUndo={undo}
            />
          ))}
          {partial && (partial.content || partial.reasoning) ? (
            <div className="agent-step">
              <div className="asst-head">
                <Ucus />
                <span className="label">yazıyor</span>
              </div>
              {partial.reasoning && !partial.content && (
                <details className="reasoning" open>
                  <summary className="label">Düşünme · {partial.reasoning.length} karakter</summary>
                  <div className="reasoning-body">{partial.reasoning}</div>
                </details>
              )}
              {partial.content && <AssistantBody content={partial.content} />}
            </div>
          ) : (
            busy &&
            !view.waiting && (
              <div className="working">
                <Ucus />
                <span className="label">{conn !== 'acik' ? 'bağlanıyor' : view.running ? 'çalışıyor' : 'hazırlanıyor'}</span>
              </div>
            )
          )}
        </div>
      </div>

      <div className="agent-dock">
        <TodoPanel items={view.todos} />
        <CliUyarisi model={info.model} />
        <KuyrukSeridi mesgul={busy} kapali={cliModeliMi(info.model)} />
      </div>
      <Composer
        controls={
          <>
            <ModeSwitch mode={view.mode} onChange={(m) => void changeMode(m)} disabled={jobRunning} />
            <EffortSwitch effort={effort} onChange={(e) => void changeEffort(e)} disabled={jobRunning} />
            <ModelPicker value={info.model ?? null} onChange={(v) => void changeModel(v)} efor={effort} disabled={jobRunning} />
          </>
        }
        disabled={jobRunning}
        status={
          jobRunning ? (
            <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent)' }}>
              arka plan işi sürüyor
            </span>
          ) : view.waiting ? (
            <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent)' }}>
              onayınız bekleniyor
            </span>
          ) : null
        }
        placeholder={
          jobRunning
            ? 'Bu oturum çalışan bir arka plan işine ait; iş bitene ya da durdurulana kadar yalnızca izlenebilir.'
            : busy
              ? 'Ajan çalışıyor… Durdurmak için kare düğmesine basın.'
              : 'Devam edin, düzeltme isteyin ya da yeni bir görev verin…'
        }
        hint={`${modeInfo.label}: ${modeInfo.desc} · ${effortInfo.label} efor`}
        streaming={busy && !jobRunning}
        onSend={send}
        onFiles={jobRunning ? undefined : ekler.ekle}
        ekler={ekler.serit}
        bosGonderilebilir={ekler.hazir.length > 0}
        bekletme={ekler.yukleniyor ? 'ekler yükleniyor…' : null}
        bahset={(q) => agentApi.dosyaAra(info.root, q)}
        onStop={() => void agentApi.stop(id).catch((err: Error) => notify(err.message, true))}
        autoFocus
      />
    </>
  );
}

function ItemView({
  oturum,
  it,
  actions,
  busy,
  lastChangedTurn,
  onUndo,
}: {
  oturum: string;
  it: Item;
  actions: PermissionActions;
  busy: boolean;
  lastChangedTurn: number;
  onUndo: (turn: number, force: boolean) => Promise<string[] | null>;
}) {
  switch (it.k) {
    case 'user':
      return (
        <div className="turn turn-user agent-user">
          <div className="user-col">
            <AjanEkListesi oturum={oturum} ekler={it.ekler} />
            <div className="user-msg">{it.text}</div>
          </div>
        </div>
      );
    case 'assistant':
      return (
        <div className="agent-step">
          {it.head && (
            <div className="asst-head">
              <span className="sq" />
              <span className="label">{it.backend ?? 'ajan'}</span>
            </div>
          )}
          {it.reasoning && (
            <details className="reasoning">
              <summary className="label">Düşünme · {it.reasoning.length} karakter</summary>
              <div className="reasoning-body">{it.reasoning}</div>
            </details>
          )}
          {it.content && <AssistantBody content={it.content} />}
          {it.tools.length > 0 && (
            <div className="tools">
              {it.tools.map((t) => (
                <ToolRow key={t.id} t={t} actions={actions} />
              ))}
            </div>
          )}
        </div>
      );
    case 'summary':
      return (
        <SummaryCard
          s={it.summary}
          undone={it.undone}
          canUndo={!busy}
          laterChanges={lastChangedTurn > it.summary.turn}
          onUndo={(force) => onUndo(it.summary.turn, force)}
        />
      );
    case 'undo':
      return (
        <div className="notice">
          <span>
            {it.restored.length ? (
              <>
                Tur {it.turn} ve sonrasındaki değişiklikler geri alındı: <span className="mono">{it.restored.join(', ')}</span>
              </>
            ) : (
              <>Tur {it.turn}: geri alınan dosya yok.</>
            )}
            {it.conflicts.length > 0 && (
              <>
                {' '}
                Elle değiştirildiği için dokunulmadı: <span className="mono">{it.conflicts.join(', ')}</span>
              </>
            )}
          </span>
        </div>
      );
    case 'compact':
      return (
        <div className="divider" title="Tam döküm diskte kalır; ajan gerektiğinde geçmişte arama yaparak ayrıntıya ulaşır.">
          <span>
            Bağlam özetlendi · tur 1–{it.upToTurn} · önceki {fmtK(it.tokensBefore)} token
          </span>
        </div>
      );
    case 'mode':
      return (
        <div className="divider">
          <span>Mod: {MODE_LABEL[it.mode]}</span>
        </div>
      );
    case 'effort':
      return (
        <div className="divider">
          <span>Efor: {EFFORTS.find((e) => e.id === it.effort)?.label ?? it.effort}</span>
        </div>
      );
    case 'retry':
      return (
        <div className="notice" title={it.reason}>
          Model bağlantısı kesildi ({it.reason}); {Math.round(it.waitMs / 1000)} sn sonra yeniden denendi
          {it.discarded ? ', yarım kalan yanıt atıldı' : ''}.
        </div>
      );
    case 'notice':
      return <div className="notice">{it.text}</div>;
    case 'error':
      return <div className="notice error">{it.text}</div>;
  }
}
