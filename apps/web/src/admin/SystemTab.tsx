import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { SystemInfo } from '@yonga/protocol';
import { api } from '../api.ts';
import { fmtBytes, fmtDateTime, fmtDuration } from '../util.ts';
import type { Notify } from '../App.tsx';

export function SystemTab({ notify, onMeChanged }: { notify: Notify; onMeChanged: () => Promise<void> }) {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [prompt, setPrompt] = useState('');
  const [savedPrompt, setSavedPrompt] = useState('');
  const [defaultPrompt, setDefaultPrompt] = useState('');
  const [backingUp, setBackingUp] = useState(false);

  const load = useCallback(() => {
    api.admin.system().then(setInfo).catch((err: Error) => notify(err.message, true));
  }, [notify]);

  useEffect(() => {
    load();
    api.admin
      .prompt()
      .then((p) => {
        setPrompt(p.value);
        setSavedPrompt(p.value);
        setDefaultPrompt(p.defaultValue);
      })
      .catch((err: Error) => notify(err.message, true));
  }, [notify, load]);

  async function backupNow() {
    setBackingUp(true);
    try {
      const b = await api.admin.backupNow();
      notify(`Yedek alındı: ${b.name} (${fmtBytes(b.sizeBytes)})`);
      load();
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setBackingUp(false);
    }
  }

  async function savePrompt() {
    try {
      await api.admin.setPrompt(prompt);
      setSavedPrompt(prompt);
      notify('Sistem istemi kaydedildi. Yeni mesajlarda geçerli olur.');
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  return (
    <>
      <section className="section">
        <div className="section-head">
          <div>
            <h2>Sistem bilgisi</h2>
            <p>Bakım ve sorun giderme için temel bilgiler.</p>
          </div>
        </div>
        {info && (
          <div className="panel kv">
            <div className="k">Sürüm</div>
            <div className="mono">{info.version}</div>
            <div className="k">Node.js</div>
            <div className="mono">{info.nodeVersion}</div>
            <div className="k">SQLite</div>
            <div className="mono">{info.sqliteVersion}</div>
            <div className="k">Veri klasörü</div>
            <div className="mono" style={{ overflowWrap: 'anywhere' }}>
              {info.dataDir}
            </div>
            <div className="k">Veritabanı</div>
            <div className="mono">
              {fmtBytes(info.dbSizeBytes)} · şema {info.schemaVersion}
            </div>
            <div className="k">Çalışma süresi</div>
            <div className="mono">{fmtDuration(info.uptimeSec)}</div>
            <div className="k">Sohbet / mesaj</div>
            <div className="mono">
              {info.conversationCount} / {info.messageCount}
            </div>
          </div>
        )}
      </section>

      {info && <InstallSection info={info} />}

      {info && (
        <section className="section">
          <div className="section-head">
            <div>
              <h2>Yedekler</h2>
              <p>
                Veritabanı servis durmadan her gün yedeklenir{info.backups.keepDays > 0 ? ` (son ${info.backups.keepDays} gün tutulur)` : ' (kapalı: backupKeepDays = 0)'}. Güncelleme
                öncesinde de ayrıca yedek alınır. Doküman özgünleri (veri klasöründeki documents) yedeğe girmez; o klasörü ve bu klasörü düzenli olarak
                başka bir diske kopyalayın.
              </p>
            </div>
            <button className="btn" disabled={backingUp} onClick={() => void backupNow()}>
              {backingUp ? 'Yedekleniyor…' : 'Şimdi yedekle'}
            </button>
          </div>
          <div className="panel">
            <div className="kv">
              <div className="k">Klasör</div>
              <div className="mono" style={{ overflowWrap: 'anywhere' }}>
                {info.backups.dir}
              </div>
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>Dosya</th>
                  <th className="num">Boyut</th>
                  <th>Tarih</th>
                </tr>
              </thead>
              <tbody>
                {info.backups.items.slice(0, 12).map((b) => (
                  <tr key={b.name}>
                    <td className="mono">{b.name}</td>
                    <td className="num mono">{fmtBytes(b.sizeBytes)}</td>
                    <td className="mono">{fmtDateTime(b.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {info.backups.items.length === 0 && <div className="table-empty">Henüz yedek yok. İlk günlük yedek açılıştan yarım dakika sonra alınır.</div>}
          </div>
        </section>
      )}

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Sistem istemi</h2>
            <p>Her sohbetin başına eklenen talimat. Gömülü C++ uzmanlığını, kurum kodlama standartlarını ve yasakları burada tanımlayın.</p>
          </div>
        </div>
        <div className="panel">
          <textarea
            className="textarea"
            style={{ width: '100%', minHeight: 260, border: 0, background: 'transparent', fontFamily: 'var(--font-mono)', fontSize: 13 }}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
          <div className="card-foot row" style={{ borderTop: '1px solid var(--line)', padding: '10px 12px', background: 'var(--bg)' }}>
            <span className="faint mono" style={{ fontSize: 11.5 }}>
              {prompt.length} karakter
            </span>
            <span className="grow" />
            <button className="btn ghost" disabled={prompt === defaultPrompt} onClick={() => setPrompt(defaultPrompt)}>
              Varsayılana dön
            </button>
            <button className="btn primary" disabled={prompt === savedPrompt || !prompt.trim()} onClick={() => void savePrompt()}>
              Kaydet
            </button>
          </div>
        </div>
      </section>

      <PasswordSection notify={notify} onMeChanged={onMeChanged} />
    </>
  );
}

const ISLEM: Record<string, string> = { kur: 'Kurulum', guncelle: 'Güncelleme', 'geri-al': 'Geri alma', araclar: 'Araç paketi' };

function InstallSection({ info }: { info: SystemInfo }) {
  const inst = info.install;
  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2>Kurulum ve güncelleme</h2>
          <p>
            {inst ? (
              <>
                Güncelleme ve geri alma bu sunucuda, yönetici komut isteminden yapılır: <span className="mono">yonga-kurulum guncelle &lt;paket&gt;</span>,{' '}
                <span className="mono">yonga-kurulum geri-al</span>. Geliştirici bilgisayarları yeni sürümü bu sunucudan{' '}
                <span className="mono">yonga guncelle</span> ile alır.
              </>
            ) : (
              'Geliştirme ortamı: Gateway kaynak klasöründen çalışıyor, kurulum paketi yok. İstemciler bu sunucudan güncelleme alamaz.'
            )}
          </p>
        </div>
      </div>
      {inst && (
        <div className="panel">
          <div className="kv">
            <div className="k">Kurulum klasörü</div>
            <div className="mono" style={{ overflowWrap: 'anywhere' }}>
              {inst.root}
            </div>
            <div className="k">Etkin sürüm</div>
            <div className="mono">{inst.active}</div>
            <div className="k">Diskteki sürümler</div>
            <div className="mono">{inst.versions.join(', ')}</div>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Tarih</th>
                <th>İşlem</th>
                <th>Sürüm</th>
              </tr>
            </thead>
            <tbody>
              {inst.history.map((h, i) => (
                <tr key={i}>
                  <td className="mono">{fmtDateTime(h.tarih)}</td>
                  <td>{ISLEM[h.islem] ?? h.islem}</td>
                  <td className="mono">{h.onceki ? `${h.onceki} → ${h.surum}` : h.surum}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function PasswordSection({ notify, onMeChanged }: { notify: Notify; onMeChanged: () => Promise<void> }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== again) return setError('Yeni parolalar eşleşmiyor.');
    setError('');
    try {
      await api.admin.changePassword(current, next);
      setCurrent('');
      setNext('');
      setAgain('');
      notify('Parola değiştirildi. Diğer tüm yönetici oturumları kapatıldı.');
      await onMeChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2>Yönetici parolası</h2>
          <p>Değiştirildiğinde diğer bilgisayarlardaki tüm yönetici oturumları kapanır.</p>
        </div>
      </div>
      <form className="panel form-row" style={{ borderBottom: 0 }} onSubmit={submit}>
        <div className="field">
          <span className="label">Mevcut parola</span>
          <input className="input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="field">
          <span className="label">Yeni parola</span>
          <input className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} />
        </div>
        <div className="field">
          <span className="label">Yeni parola (tekrar)</span>
          <input className="input" type="password" value={again} onChange={(e) => setAgain(e.target.value)} />
        </div>
        <button className="btn" disabled={!current || !next || !again}>
          Değiştir
        </button>
        {error && <div className="err-text" style={{ width: '100%' }}>{error}</div>}
      </form>
    </section>
  );
}
