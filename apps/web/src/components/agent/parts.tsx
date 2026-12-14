import { memo, useState } from 'react';
import type { AgentEffort, AgentMode, TodoItem, TurnSummary } from '@yonga/protocol';
import type { ToolView } from './timeline.ts';
import { IconCheck, IconUndo } from '../../icons.tsx';
import { CheckView, checkMeta } from './CheckView.tsx';
import { NavView, navMeta } from './NavView.tsx';

// ---------------------------------------------------------------- modlar

export const MODES: { id: AgentMode; label: string; desc: string }[] = [
  { id: 'sor', label: 'Sor', desc: 'Her dosya değişikliğinden ve komuttan önce onay ister' },
  { id: 'otomatik', label: 'Otomatik', desc: 'Sormadan uygular (tehlikeli komutlar yine sorulur); sonunda ayrıntılı özet' },
  { id: 'plan', label: 'Plan', desc: 'Salt okunur: kodu inceler ve plan çıkarır, hiçbir şeyi değiştirmez' },
];

export function ModeSwitch({ mode, onChange, disabled }: { mode: AgentMode; onChange: (m: AgentMode) => void; disabled?: boolean }) {
  return (
    <div className="segmented" role="radiogroup" aria-label="İzin modu">
      {MODES.map((m) => (
        <button
          key={m.id}
          role="radio"
          aria-checked={m.id === mode}
          className={m.id === mode ? 'on' : ''}
          title={m.desc}
          disabled={disabled}
          onClick={() => onChange(m.id)}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- efor

export const EFFORTS: { id: AgentEffort; label: string; desc: string }[] = [
  { id: 'hizli', label: 'Hızlı', desc: 'Düşünmeden yanıt: soru-cevap, küçük düzeltme (saniyeler)' },
  { id: 'normal', label: 'Normal', desc: 'Günlük iş için dengeli' },
  { id: 'yuksek', label: 'Yüksek', desc: 'Uzun düşünme: zor hata, tasarım kararı' },
  { id: 'derin', label: 'Derin', desc: 'En büyük model ve en geniş bağlam; ilk yanıt dakikalar sürebilir (uzun işler için)' },
];

export const isEffortId = (v: unknown): v is AgentEffort => EFFORTS.some((e) => e.id === v);

export function EffortSwitch({ effort, onChange, disabled }: { effort: AgentEffort; onChange: (e: AgentEffort) => void; disabled?: boolean }) {
  return (
    <div className="segmented" role="radiogroup" aria-label="Efor">
      {EFFORTS.map((e) => (
        <button
          key={e.id}
          role="radio"
          aria-checked={e.id === effort}
          className={e.id === effort ? 'on' : ''}
          title={e.desc}
          disabled={disabled}
          onClick={() => onChange(e.id)}
        >
          {e.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- diff

export const DiffView = memo(function DiffView({ diff, max = 400 }: { diff: string; max?: number }) {
  const [all, setAll] = useState(false);
  const lines = diff.split('\n').filter((l) => !l.startsWith('--- ') && !l.startsWith('+++ '));
  const shown = all ? lines : lines.slice(0, max);
  let a = 0;
  let b = 0;
  return (
    <div className="diff">
      {shown.map((l, i) => {
        if (l.startsWith('@@')) {
          const m = /@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(l);
          a = m ? Number(m[1]) : 0;
          b = m ? Number(m[2]) : 0;
          return (
            <div key={i} className="dl hunk">
              <span className="ln" />
              <span className="ln" />
              <span className="tx">{l}</span>
            </div>
          );
        }
        const t = l[0];
        const cls = t === '+' ? 'add' : t === '-' ? 'del' : '';
        const la = t === '+' ? '' : String(a++);
        const lb = t === '-' ? '' : String(b++);
        return (
          <div key={i} className={`dl ${cls}`}>
            <span className="ln">{la}</span>
            <span className="ln">{lb}</span>
            <span className="tx">{l || ' '}</span>
          </div>
        );
      })}
      {lines.length > shown.length && (
        <button className="diff-more" onClick={() => setAll(true)}>
          {lines.length - shown.length} satır daha göster
        </button>
      )}
    </div>
  );
});

// ---------------------------------------------------------------- araç satırı ve izin kartı

const STATUS_LABEL: Record<ToolView['status'], string> = {
  bekliyor: 'sırada',
  calisiyor: 'çalışıyor',
  tamam: '',
  hata: 'hata',
  reddedildi: 'reddedildi',
};

export interface PermissionActions {
  answer: (reqId: string, decision: 'evet' | 'hayir' | 'oturum' | 'hepsi', note?: string) => Promise<void>;
  live: boolean;
}

function PermissionCard({ t, actions }: { t: ToolView; actions: PermissionActions }) {
  const p = t.permission!;
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const decided = p.decision;
  const stale = !decided && !actions.live;

  async function act(d: 'evet' | 'hayir' | 'oturum' | 'hepsi') {
    setBusy(true);
    try {
      await actions.answer(p.req.reqId, d, d === 'hayir' ? note.trim() || undefined : undefined);
    } finally {
      setBusy(false);
    }
  }

  if (decided) {
    const label = { evet: 'Onaylandı', oturum: 'Onaylandı (oturum boyunca)', hepsi: 'Onaylandı · otomatik moda geçildi', hayir: 'Reddedildi' }[decided];
    return (
      <div className={`perm-done ${decided === 'hayir' ? 'no' : 'yes'}`}>
        {label}
        {p.note && <span className="faint"> — "{p.note}"</span>}
      </div>
    );
  }
  if (stale) return <div className="perm-done no">Yanıtlanmadı (oturum kesildi)</div>;

  const target = p.req.kind === 'komut' ? 'bu komuta' : p.req.kind === 'dosya' ? 'bu dosyaya' : 'buna';
  return (
    <div className="perm" role="group" aria-label="İzin isteği">
      <div className="perm-head">
        <span className="label" style={{ color: 'var(--accent)' }}>
          İzin gerekiyor
        </span>
        <span>{p.req.title}</span>
      </div>
      {p.req.warning && <div className="perm-warn">{p.req.warning}</div>}
      {p.req.command && <pre className="cmd">{p.req.command}</pre>}
      {p.req.kind === 'okuma' && p.req.path && <pre className="cmd">{p.req.path}</pre>}
      {p.req.diff && <DiffView diff={p.req.diff} max={200} />}
      <div className="perm-actions">
        <button className="btn primary sm" disabled={busy} onClick={() => void act('evet')}>
          <IconCheck size={14} /> Onayla
        </button>
        {p.req.allowSession && (
          <button className="btn sm" disabled={busy} onClick={() => void act('oturum')} title={`Bu oturumda ${target} tekrar sorma`}>
            Oturum boyunca {target} izin ver
          </button>
        )}
        {p.req.kind !== 'okuma' && (
          <button className="btn sm" disabled={busy} onClick={() => void act('hepsi')} title="Bu oturum otomatik moda geçer; tehlikeli komutlar yine sorulur">
            Tümüne onay
          </button>
        )}
        <span className="grow" />
        <span className="perm-deny">
          <input
            className="input perm-note"
            placeholder="Ret nedeni (isteğe bağlı, ajana iletilir)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void act('hayir');
            }}
          />
          <button className="btn sm danger" disabled={busy} onClick={() => void act('hayir')}>
            Reddet
          </button>
        </span>
      </div>
    </div>
  );
}

export const ToolRow = memo(function ToolRow({ t, actions }: { t: ToolView; actions: PermissionActions }) {
  const d = t.display;
  const pending = !!t.permission && !t.permission.decision && actions.live;
  // Diff'ler varsayılan açık; komut ve metin çıktıları tıklayınca açılır.
  const [open, setOpen] = useState<boolean | null>(null);
  // Derleme/analiz sonuçları bulgu ya da bellek raporu varsa açık gelir.
  const checkOpen = d?.kind === 'check' && (d.errors > 0 || !d.ok || !!d.memory || (d.what === 'analiz' && d.warnings > 0));
  const isOpen = open ?? ((d?.kind === 'diff' && t.status === 'tamam') || checkOpen);
  const hasBody = !!d || !!t.output;

  let meta: string | null = null;
  let bad = false;
  if (d?.kind === 'diff') meta = `${d.created ? 'yeni · ' : ''}+${d.added} −${d.removed}`;
  else if (d?.kind === 'command') {
    meta = d.timedOut ? 'zaman aşımı' : `çıkış ${d.exitCode ?? '—'}`;
    bad = d.exitCode !== 0;
  } else if (d?.kind === 'check') ({ text: meta, bad } = checkMeta(d));
  else if (d?.kind === 'nav') meta = navMeta(d);

  return (
    <div className={`tool st-${t.status}`}>
      <button className="tool-head" onClick={() => hasBody && setOpen(!isOpen)} aria-expanded={isOpen} disabled={!hasBody}>
        <span className="tool-sq" />
        <span className="tool-title">{t.title}</span>
        {meta && <span className={`tool-meta${bad ? ' bad' : ''}`}>{meta}</span>}
        {STATUS_LABEL[t.status] && <span className="tool-state">{STATUS_LABEL[t.status]}</span>}
      </button>
      {t.permission && (pending || t.permission.decision || !actions.live) && <PermissionCard t={t} actions={actions} />}
      {isOpen && (
        <div className="tool-body">
          {d?.kind === 'diff' ? (
            <DiffView diff={d.diff} />
          ) : d?.kind === 'command' ? (
            <>
              <pre className="cmd">{d.command}</pre>
              <pre className="out">{d.output || '[çıktı yok]'}</pre>
            </>
          ) : d?.kind === 'check' ? (
            <CheckView d={d} />
          ) : d?.kind === 'nav' ? (
            <NavView d={d} />
          ) : (
            <pre className="out">{t.output}</pre>
          )}
        </div>
      )}
    </div>
  );
});

// ---------------------------------------------------------------- tur özeti

function fmtMs(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)} sn` : `${Math.floor(s / 60)} dk ${Math.round(s % 60)} sn`;
}

const fmtTok = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

export function SummaryCard({
  s,
  undone,
  canUndo,
  laterChanges,
  onUndo,
}: {
  s: TurnSummary;
  undone: boolean;
  canUndo: boolean;
  laterChanges: boolean;
  onUndo: (force: boolean) => Promise<string[] | null>;
}) {
  const [conflicts, setConflicts] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  async function undo(force: boolean) {
    setBusy(true);
    try {
      const c = await onUndo(force);
      setConflicts(c && c.length ? c : null);
    } finally {
      setBusy(false);
    }
  }
  const pct = s.context ? Math.round((s.context.used / s.context.limit) * 100) : null;
  return (
    <div className="summary">
      <div className="summary-head">
        <span className="label">Tur {s.turn}</span>
        <span className="faint">
          {fmtMs(s.durationMs)} · {s.toolCalls} araç çağrısı
          {s.denied ? ` · ${s.denied} reddedildi` : ''}
          {s.stopped ? ' · durduruldu' : ''}
          {s.stepLimit ? ' · adım sınırı' : ''}
          {s.retries ? ` · ${s.retries} yeniden deneme` : ''}
          {pct !== null ? ` · bağlam %${pct}` : ''}
          {s.tokens && s.tokens.prompt + s.tokens.completion > 0 ? ` · ${fmtTok(s.tokens.prompt)}/${fmtTok(s.tokens.completion)} token` : ''}
        </span>
        <span className="grow" />
        {s.dogrulama && (
          <span
            className={`badge ${s.dogrulama.durum === 'derlendi' ? 'plain' : 'err'}`}
            title={
              s.dogrulama.durum === 'derlendi'
                ? 'Son değişiklikten sonra proje başarıyla derlendi'
                : s.dogrulama.durum === 'hatali'
                  ? `Derleyici hataları: ${Object.entries(s.dogrulama.hatalar ?? {}).map(([f, n]) => `${f} (${n})`).join(', ')}`
                  : 'Bu turda değişen kod derlenmedi; doğrulanmadı'
            }
          >
            {s.dogrulama.durum === 'derlendi' ? 'derlendi' : s.dogrulama.durum === 'hatali' ? 'derleyici hatası var' : 'derlenmedi'}
          </span>
        )}
        {s.files.length > 0 &&
          (undone ? (
            <span className="badge plain">geri alındı</span>
          ) : (
            <button className="btn ghost sm" disabled={!canUndo || busy} onClick={() => void undo(false)} title="Ajanın bu turda yaptığı dosya değişikliklerini geri al">
              <IconUndo size={14} /> {laterChanges ? 'Bu turdan itibaren geri al' : 'Geri al'}
            </button>
          ))}
      </div>
      {s.files.length > 0 && (
        <div className="summary-rows">
          {s.files.map((f) => (
            <div key={f.path} className="summary-row">
              <span className="mono">{f.path}</span>
              {f.kind !== 'degisti' && <span className="faint">{f.kind === 'olusturuldu' ? 'yeni' : 'silindi'}</span>}
              <span className="grow" />
              <span className="mono add">+{f.added}</span>
              <span className="mono del">−{f.removed}</span>
            </div>
          ))}
        </div>
      )}
      {s.commands.length > 0 && (
        <div className="summary-rows">
          {s.commands.map((c, i) => (
            <div key={i} className="summary-row">
              <span className="mono cmd-line">{c.command}</span>
              <span className="grow" />
              <span className={`mono ${c.exitCode === 0 ? 'add' : 'del'}`}>{c.timedOut ? 'zaman aşımı' : `çıkış ${c.exitCode ?? '—'}`}</span>
            </div>
          ))}
        </div>
      )}
      {s.error && <div className="notice error">{s.error}</div>}
      {conflicts && (
        <div className="notice">
          <span>
            Bu dosyalar ajan değişikliğinden sonra elle değiştirilmiş, dokunulmadı: <span className="mono">{conflicts.join(', ')}</span>
          </span>
          <span className="grow" />
          <button className="btn sm danger" disabled={busy} onClick={() => void undo(true)}>
            Yine de geri al
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- görev listesi

export function TodoPanel({ items }: { items: TodoItem[] }) {
  const [open, setOpen] = useState(true);
  if (!items.length) return null;
  const done = items.filter((i) => i.status === 'tamam').length;
  return (
    <div className="todo">
      <button className="todo-head" onClick={() => setOpen(!open)}>
        <span className="label">Görevler</span>
        <span className="faint mono">
          {done}/{items.length}
        </span>
      </button>
      {open && (
        <ul>
          {items.map((t, i) => (
            <li key={i} className={`todo-${t.status}`}>
              <span className="todo-box">{t.status === 'tamam' ? <IconCheck size={11} /> : null}</span>
              {t.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
