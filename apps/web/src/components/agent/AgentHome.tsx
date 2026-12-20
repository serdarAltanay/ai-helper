import { useEffect, useState } from 'react';
import type { AgentEffort, AgentInfo, AgentMode } from '@yonga/protocol';
import { agentApi } from '../../api.ts';
import { navigate } from '../../router.ts';
import { Composer } from '../Composer.tsx';
import { FolderPicker } from './FolderPicker.tsx';
import { ProjectCard } from './ProjectCard.tsx';
import { EFFORTS, EffortSwitch, isEffortId, MODES, ModeSwitch } from './parts.tsx';
import { lastModel, ModelPicker, rememberModel } from '../ModelPicker.tsx';
import { JobsPanel } from './JobsPanel.tsx';
import { agentExtra } from './jobs-api.ts';
import type { Notify } from '../../App.tsx';

/** yukleniyor: yerel ajan aranıyor · hazir · yok: sayfa Gateway'den açılmış · anahtar: yerel anahtar eksik/yanlış */
export type AgentStatus = 'yukleniyor' | 'hazir' | 'yok' | 'anahtar';

const FOLDER_KEY = 'ajan.klasor';
const MODE_KEY = 'ajan.mod';
const EFFORT_KEY = 'ajan.efor';
const JOB_TIMES = ['1sa', '4sa', '8sa', '12sa'];

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, v: string | null): void {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, v);
  } catch {
    /* depolama kapalı */
  }
}
const isMode = (v: string | null): v is AgentMode => v === 'sor' || v === 'otomatik' || v === 'plan';

interface Props {
  status: AgentStatus;
  info: AgentInfo | null;
  notify: Notify;
  onSessionsChanged: () => void;
}

export function AgentHome({ status, info, notify, onSessionsChanged }: Props) {
  const [folder, setFolder] = useState<string | null>(() => stored(FOLDER_KEY));
  const [mode, setMode] = useState<AgentMode>(() => {
    const m = stored(MODE_KEY);
    return isMode(m) ? m : (info?.defaultMode ?? 'sor');
  });

  // Kayıtlı klasör silinmiş / taşınmış olabilir: bir kez doğrula.
  useEffect(() => {
    if (status !== 'hazir' || !folder) return;
    agentApi
      .check(folder)
      .then((r) => {
        if (!r.ok) chooseFolder(null);
      })
      .catch(() => {});
    // yalnızca ilk açılışta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const [effort, setEffort] = useState<AgentEffort>(() => {
    const e = stored(EFFORT_KEY);
    return isEffortId(e) ? e : (info?.defaultEffort ?? 'normal');
  });
  const [model, setModel] = useState<string | null>(lastModel);
  const [asJob, setAsJob] = useState(false);
  const [jobTime, setJobTime] = useState('12sa');
  const [jobsKey, setJobsKey] = useState(0);

  function chooseModel(v: string | null) {
    setModel(v);
    rememberModel(v);
  }

  function chooseEffort(e: AgentEffort) {
    setEffort(e);
    store(EFFORT_KEY, e);
  }

  function chooseFolder(p: string | null) {
    setFolder(p);
    store(FOLDER_KEY, p);
  }
  function chooseMode(m: AgentMode) {
    setMode(m);
    store(MODE_KEY, m);
  }

  async function start(text: string): Promise<boolean> {
    if (!folder) return false;
    if (asJob) {
      try {
        // Arka plan işinde soru sorulamaz: SOR modu yerine otomatik (plan seçiliyse salt okunur kalır).
        await agentExtra.startJob(folder, text, effort, mode === 'plan' ? 'plan' : 'otomatik', jobTime, model);
        notify('Arka plan işi başlatıldı. Bu pencereyi ya da tarayıcıyı kapatsanız da sürer.');
        setJobsKey((k) => k + 1);
        return true;
      } catch (err) {
        notify((err as Error).message, true);
        return false;
      }
    }
    try {
      const s = await agentExtra.createSession(folder, mode, effort, model);
      await agentApi.send(s.id, text);
      onSessionsChanged();
      navigate({ name: 'agentSession', id: s.id });
      return true;
    } catch (err) {
      notify((err as Error).message, true);
      return false;
    }
  }

  if (status === 'yok' || status === 'anahtar') return <Unavailable status={status} />;

  const modeInfo = MODES.find((m) => m.id === mode)!;
  const effortInfo = EFFORTS.find((e) => e.id === effort)!;
  return (
    <>
      <div className="topbar">
        <span className="topbar-title faint">Yeni ajan oturumu</span>
      </div>
      {status === 'yukleniyor' ? (
        <div className="empty" />
      ) : (
        <div className="empty agent-home">
          <div className="empty-inner">
            <h1>Hangi klasörde çalışalım?</h1>
            <p className="muted">
              Ajan yalnızca seçtiğiniz klasörün içinde dosya okur, değiştirir ve komut çalıştırır. Her turun değişiklikleri geri alınabilir.
            </p>
            {info && !info.gatewayOk && (
              <div className="notice error" style={{ margin: '0 0 14px' }}>
                Model sunucusuna (Gateway) ulaşılamıyor: <span className="mono">{info.gateway}</span>
                {info.gatewayError ? ` — ${info.gatewayError}` : ''}. Ajan model olmadan çalışamaz.
              </div>
            )}
            {info?.updateAvailable && (
              <div className="notice" style={{ margin: '0 0 14px' }}>
                Yeni sürüm var: <span className="mono">{info.updateAvailable}</span> (kurulu: <span className="mono">{info.version}</span>). Terminalde{' '}
                <span className="mono">yonga guncelle</span> çalıştırıp bu pencereyi yeniden açın.
              </div>
            )}
            <FolderPicker folder={folder} onFolder={chooseFolder} notify={notify} />
            {folder && <ProjectCard key={folder} folder={folder} notify={notify} />}
            <Composer
              controls={
                <>
                  <ModeSwitch mode={mode} onChange={chooseMode} />
                  <EffortSwitch effort={effort} onChange={chooseEffort} />
                  <ModelPicker value={model} onChange={chooseModel} efor={effort} />
                </>
              }
              status={
                !folder ? (
                  <span className="faint mono" style={{ fontSize: 11.5 }}>önce klasör seçin</span>
                ) : (
                  <label className="job-bg" title="Terminal ya da tarayıcı kapansa da süren, süre sınırlı iş (yonga is baslat)">
                    <input type="checkbox" checked={asJob} onChange={(e) => setAsJob(e.target.checked)} />
                    arka plan işi
                    {asJob && (
                      <select value={jobTime} onChange={(e) => setJobTime(e.target.value)} aria-label="Süre sınırı">
                        {JOB_TIMES.map((t) => (
                          <option key={t} value={t}>
                            {t.replace('sa', ' sa')}
                          </option>
                        ))}
                      </select>
                    )}
                  </label>
                )
              }
              disabled={!folder}
              placeholder={
                mode === 'plan'
                  ? 'Ne incelensin? Örn: UART sürücüsünü DMA ile çalışacak şekilde nasıl değiştirmeliyiz?'
                  : 'Ne yapılsın? Örn: uart.c içindeki taşma hatasını bul ve düzelt, sonra derle.'
              }
              hint={
                asJob
                  ? `Arka plan işi · ${effortInfo.label} efor · ${jobTime.replace('sa', ' sa')} süre sınırı · ${mode === 'plan' ? 'salt okunur' : 'otomatik mod (onay gerektiren işlemler reddedilir)'}`
                  : `${modeInfo.label}: ${modeInfo.desc} · ${effortInfo.label} efor: ${effortInfo.desc}`
              }
              streaming={false}
              onSend={start}
              onStop={() => {}}
              autoFocus
            />
            <JobsPanel notify={notify} refreshKey={jobsKey} />
          </div>
        </div>
      )}
    </>
  );
}

function Unavailable({ status }: { status: 'yok' | 'anahtar' }) {
  return (
    <>
      <div className="topbar">
        <span className="topbar-title faint">Ajan</span>
      </div>
      <div className="empty">
        <div className="empty-inner" style={{ maxWidth: 620 }}>
          <h1>{status === 'anahtar' ? 'Yerel ajan anahtarı geçersiz' : 'Ajan bu bilgisayarda çalıştırılır'}</h1>
          {status === 'anahtar' ? (
            <p className="muted">
              Bu sekme yerel ajana bağlandı ancak erişim anahtarı eksik ya da değişmiş. Terminalde <span className="mono">yonga ui</span> komutunu
              yeniden çalıştırın; açılan adres anahtarı içerir.
            </p>
          ) : (
            <p className="muted">
              Kod ajanının tarayıcı arayüzü var: proje klasörünü seçer, ajanla sohbet eder, değişiklikleri onaylar ya da geri alırsınız. Ajan
              dosyalarınıza yalnızca kendi bilgisayarınızda çalışan yerel süreç üzerinden eriştiği için bu arayüz yerel adreste açılır; bu sayfa
              doğrudan sunucudan açıldığı için yerel klasörlere ulaşamaz.
            </p>
          )}
          <div className="panel panel-pad steps">
            <div className="step">
              <span className="step-n mono">1</span>
              <div>
                Başlat menüsünden <b>Yonga</b> kısayolunu açın ya da terminalde:
                <pre className="cmd">yonga ui</pre>
                <span className="faint">Tarayıcı yerel adreste (127.0.0.1:8781) açılır; klasörü oradan seçersiniz. Sohbet, belgeler ve görseller orada da kullanılabilir.</span>
              </div>
            </div>
            <div className="step">
              <span className="step-n mono">2</span>
              <div>
                Ya da doğrudan proje klasöründe terminalden:
                <pre className="cmd">cd D:\Projeler\motor-surucu{'\n'}yonga</pre>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
