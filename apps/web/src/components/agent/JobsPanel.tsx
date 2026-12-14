// Arka plan işleri listesi (yonga is …): durum, ilerleme, durdurma, devam, günlük ve rapor.
import { useEffect, useRef, useState } from 'react';
import type { JobState, JobStatus } from '@yonga/protocol';
import { navigate } from '../../router.ts';
import { AssistantBody } from '../Message.tsx';
import { baseName } from './FolderPicker.tsx';
import { agentExtra } from './jobs-api.ts';
import { EFFORTS } from './parts.tsx';
import type { Notify } from '../../App.tsx';
import './jobs.css';

const STATUS: Record<JobStatus, { label: string; cls: string }> = {
  basliyor: { label: 'başlıyor', cls: 'run' },
  calisiyor: { label: 'çalışıyor', cls: 'run' },
  bitti: { label: 'bitti', cls: 'ok' },
  'suresi-doldu': { label: 'süresi doldu', cls: 'warn' },
  durduruldu: { label: 'durduruldu', cls: 'warn' },
  hata: { label: 'hata', cls: 'bad' },
  kesildi: { label: 'kesildi', cls: 'bad' },
};

const active = (j: JobState) => j.durum === 'basliyor' || j.durum === 'calisiyor';
const resumable = (j: JobState) => j.durum === 'kesildi' || j.durum === 'hata' || j.durum === 'durduruldu' || j.durum === 'suresi-doldu';

function span(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m} dk`;
  return `${Math.floor(m / 60)} sa${m % 60 ? ` ${m % 60} dk` : ''}`;
}

const fmtK = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

interface Props {
  notify: Notify;
  /** Değişince liste hemen yenilenir (ör. yeni iş başlatıldı). */
  refreshKey: number;
}

export function JobsPanel({ notify, refreshKey }: Props) {
  const [jobs, setJobs] = useState<JobState[] | null>(null);
  const [open, setOpen] = useState<{ id: string; kind: 'log' | 'report'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = async () => {
      try {
        const list = await agentExtra.jobs();
        if (cancelled) return;
        setJobs(list);
        setNow(Date.now());
        // Açık günlük canlı kalsın.
        const o = openRef.current;
        if (o?.kind === 'log' && list.some((j) => j.id === o.id && active(j))) {
          const r = await agentExtra.log(o.id);
          if (!cancelled) setOpen((cur) => (cur && cur.id === o.id && cur.kind === 'log' ? { ...cur, text: r.text } : cur));
        }
        timer = setTimeout(() => void load(), list.some(active) ? 4000 : 20_000);
      } catch {
        if (!cancelled) timer = setTimeout(() => void load(), 20_000);
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [refreshKey]);

  async function act(j: JobState, what: 'stop' | 'resume') {
    setBusy(j.id);
    try {
      const st = what === 'stop' ? await agentExtra.stopJob(j.id) : await agentExtra.resumeJob(j.id);
      setJobs((list) => list?.map((x) => (x.id === st.id ? st : x)) ?? null);
      notifyRef.current(what === 'stop' ? 'İş durduruldu.' : 'İş sürdürülüyor.');
    } catch (err) {
      notifyRef.current((err as Error).message, true);
    } finally {
      setBusy(null);
    }
  }

  async function show(j: JobState, kind: 'log' | 'report') {
    if (open?.id === j.id && open.kind === kind) return setOpen(null);
    try {
      const r = kind === 'log' ? await agentExtra.log(j.id) : await agentExtra.report(j.id);
      setOpen({ id: j.id, kind, text: r.text ?? 'Rapor henüz yazılmadı (iş bitince oluşur).' });
    } catch (err) {
      notifyRef.current((err as Error).message, true);
    }
  }

  if (!jobs || jobs.length === 0) return null;
  return (
    <section className="jobs" aria-label="Arka plan işleri">
      <div className="jobs-head">
        <span className="label">Arka plan işleri</span>
        <span className="faint mono" style={{ fontSize: 11.5 }}>
          {jobs.filter(active).length ? `${jobs.filter(active).length} çalışıyor` : `${jobs.length} iş`}
        </span>
      </div>
      <div className="jobs-list">
        {jobs.slice(0, 20).map((j) => {
          const st = STATUS[j.durum];
          const start = Date.parse(j.baslangic);
          const end = Date.parse(j.bitisHedefi);
          const cur = j.bitis ? Date.parse(j.bitis) : active(j) ? now : Date.parse(j.guncelleme);
          const frac = Math.max(0, Math.min(1, (cur - start) / Math.max(1, end - start)));
          return (
            <div className="job" key={j.id}>
              <div className="job-top">
                <span className={`job-status ${st.cls}`}>{st.label}</span>
                <span className="job-title" title={j.gorev}>
                  {j.gorev}
                </span>
              </div>
              <div className="job-meta">
                <span title={j.kok}>{baseName(j.kok)}</span>
                <span>{EFFORTS.find((e) => e.id === j.efor)?.label ?? j.efor}</span>
                <span title={`Süre sınırı: ${new Date(j.bitisHedefi).toLocaleString('tr-TR')}`}>
                  <span className="job-bar">
                    <span className={active(j) ? 'run' : ''} style={{ width: `${Math.round(frac * 100)}%` }} />
                  </span>{' '}
                  {span(cur - start)} / {span(end - start)}
                </span>
                <span>
                  {j.tur} tur · {j.adim} adım
                </span>
                {j.token.istem + j.token.uretim > 0 && (
                  <span>
                    {fmtK(j.token.istem)}/{fmtK(j.token.uretim)} token
                  </span>
                )}
                {j.degisenDosyalar.length > 0 && <span>{j.degisenDosyalar.length} dosya</span>}
                {(j.kopma > 0 || j.devam > 0 || j.yenidenBaslatma > 0) && (
                  <span title="model bağlantı kopması · adım sınırında otomatik devam · yeniden başlatma">
                    {j.kopma} kopma · {j.devam} devam · {j.yenidenBaslatma} yeniden
                  </span>
                )}
              </div>
              {j.sonEtkinlik && active(j) && <div className="job-last">{j.sonEtkinlik}</div>}
              {j.hata && <div className="job-err">{j.hata}</div>}
              <div className="job-actions">
                <button className={`btn ghost sm${open?.id === j.id && open.kind === 'log' ? ' on' : ''}`} onClick={() => void show(j, 'log')}>
                  Günlük
                </button>
                {!active(j) && (
                  <button className={`btn ghost sm${open?.id === j.id && open.kind === 'report' ? ' on' : ''}`} onClick={() => void show(j, 'report')}>
                    Rapor
                  </button>
                )}
                {j.oturum && !active(j) && (
                  <button className="btn ghost sm" onClick={() => navigate({ name: 'agentSession', id: j.oturum! })}>
                    Oturumu aç
                  </button>
                )}
                <span className="grow" />
                {active(j) && (
                  <button className="btn sm" disabled={busy === j.id} onClick={() => void act(j, 'stop')}>
                    {busy === j.id ? 'Durduruluyor…' : 'Durdur'}
                  </button>
                )}
                {resumable(j) && (
                  <button className="btn sm" disabled={busy === j.id} onClick={() => void act(j, 'resume')} title="Aynı oturumdan kaldığı yerden sürdür">
                    Devam ettir
                  </button>
                )}
              </div>
              {open?.id === j.id && (
                <div className="job-detail">
                  {open.kind === 'log' ? <pre>{open.text || '(günlük boş)'}</pre> : <AssistantBody content={open.text} />}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
