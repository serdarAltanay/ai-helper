import { Fragment, useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Backend, Profile, ProfilAyarlari } from '@yonga/protocol';
import { api } from '../api.ts';
import { IconDown, IconRefresh, IconTrash, IconUp, IconX } from '../icons.tsx';
import type { Notify } from '../App.tsx';

const ROLE_NAMES = ['Birincil', 'Yedek', 'Acil durum'];
const roleName = (i: number) => ROLE_NAMES[i] ?? `Yedek ${i}`;

/** Sohbet/ajan profilleri: düşünme bütçesi anlamlı. */
const CHAT_PROFILES = new Set(['sohbet', 'ajan', 'hizli', 'yuksek', 'derin']);

export function ModelsTab({ notify, onProfilesChanged }: { notify: Notify; onProfilesChanged: () => void }) {
  const [backends, setBackends] = useState<Backend[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);

  const loadBackends = useCallback(async () => {
    try {
      setBackends(await api.admin.backends());
    } catch (err) {
      notify((err as Error).message, true);
    }
  }, [notify]);

  const loadProfiles = useCallback(async () => {
    try {
      setProfiles(await api.admin.profiles());
    } catch (err) {
      notify((err as Error).message, true);
    }
  }, [notify]);

  useEffect(() => {
    void loadBackends();
    void loadProfiles();
    // Kuyruk sayıları canlı görünsün.
    const t = setInterval(() => void loadBackends(), 5_000);
    return () => clearInterval(t);
  }, [loadBackends, loadProfiles]);

  return (
    <>
      <BackendsSection backends={backends} reload={loadBackends} onDeleted={loadProfiles} notify={notify} />
      <section className="section">
        <div className="section-head">
          <div>
            <h2>Profiller ve yedek zinciri</h2>
            <p>
              İstemciler modele değil profile bağlanır. Her istek zincirdeki ilk sağlıklı sunucuya gider; bağlantı hatası, zaman aşımı
              veya sunucu hatası olursa aynı istek otomatik olarak sıradakine aktarılır. Efor ayarları (düşünme bütçesi, zaman aşımları,
              istek varsayılanları) her profilin kartında düzenlenir.
            </p>
          </div>
        </div>
        <div className="profile-grid">
          {profiles.map((p) => (
            <ProfileCard
              key={p.id}
              profile={p}
              backends={backends}
              notify={notify}
              onSaved={() => {
                void loadProfiles();
                onProfilesChanged();
              }}
            />
          ))}
        </div>
      </section>
    </>
  );
}

function BackendsSection({
  backends,
  reload,
  onDeleted,
  notify,
}: {
  backends: Backend[];
  reload: () => Promise<void>;
  onDeleted: () => Promise<void>;
  notify: Notify;
}) {
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [armed, setArmed] = useState<number | null>(null);
  const [checking, setChecking] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);

  useEffect(() => {
    if (armed === null) return;
    const t = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(t);
  }, [armed]);

  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      const b = await api.admin.addBackend({ name, baseUrl, model, apiKey: apiKey || undefined });
      notify(b.status === 'up' ? `${b.name} eklendi ve yanıt veriyor.` : `${b.name} eklendi ancak şu an yanıt vermiyor: ${b.lastError ?? ''}`, b.status !== 'up');
      setName('');
      setBaseUrl('');
      setModel('');
      setApiKey('');
      await reload();
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  async function check(b: Backend) {
    setChecking(b.id);
    try {
      const r = await api.admin.checkBackend(b.id);
      notify(r.status === 'up' ? `${r.name}: yanıt veriyor (${r.latencyMs} ms)` : `${r.name}: ${r.lastError}`, r.status !== 'up');
      await reload();
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setChecking(null);
    }
  }

  async function toggle(b: Backend) {
    try {
      await api.admin.updateBackend(b.id, { enabled: !b.enabled });
      await reload();
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  async function remove(b: Backend) {
    if (armed !== b.id) return setArmed(b.id);
    setArmed(null);
    try {
      await api.admin.deleteBackend(b.id);
      notify(`${b.name} silindi ve tüm zincirlerden çıkarıldı.`);
      await reload();
      await onDeleted();
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2>Model sunucuları</h2>
          <p>
            OpenAI uyumlu uç noktalar (llama.cpp, vLLM, SGLang). Adres <span className="mono">/v1</span> ile biter; model adı sunucudaki model
            ya da ön ayar adıdır. Eşzamanlı istek sınırı doluysa yeni istekler Gateway'de bekler; etkileşimli istekler arka plan
            işlerinin önüne geçer. Durum her 30 saniyede bir kontrol edilir.
          </p>
        </div>
      </div>
      <div className="panel">
        <form className="form-row" onSubmit={add}>
          <div className="field">
            <span className="label">Ad</span>
            <input className="input" style={{ width: 150 }} placeholder="yerel-ana" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field grow">
            <span className="label">Adres</span>
            <input className="input mono" placeholder="http://127.0.0.1:8800/v1" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          </div>
          <div className="field">
            <span className="label">Model adı</span>
            <input className="input mono" style={{ width: 160 }} placeholder="ana" value={model} onChange={(e) => setModel(e.target.value)} />
          </div>
          <div className="field">
            <span className="label">API anahtarı</span>
            <input className="input mono" style={{ width: 130 }} type="password" placeholder="(isteğe bağlı)" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          </div>
          <button className="btn primary" disabled={!name.trim() || !baseUrl.trim() || !model.trim()}>
            Ekle
          </button>
        </form>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 30 }} />
                <th>Ad · adres</th>
                <th>Model</th>
                <th className="num">İstek</th>
                <th className="num">Bağlam</th>
                <th className="num">Gecikme</th>
                <th>Son hata</th>
                <th>Etkin</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {backends.map((b) => (
                <Fragment key={b.id}>
                  <tr style={b.enabled ? undefined : { opacity: 0.55 }}>
                    <td>
                      <span className={`dot ${b.enabled ? b.status : ''}`} title={b.status} style={{ display: 'inline-block' }} />
                    </td>
                    <td className="wrap" style={{ minWidth: 130 }}>
                      {b.name}
                      {b.etiket && <span className="faint"> · {b.etiket}</span>}
                      <div className="mono faint" style={{ fontSize: 11.5 }}>
                        {b.baseUrl}
                      </div>
                    </td>
                    <td className="mono" style={{ fontSize: 12.5 }}>
                      {b.model}
                    </td>
                    <td className="num mono" style={{ fontSize: 12.5 }} title="süren / sınır · kuyrukta bekleyen">
                      {b.active}/{b.maxConcurrent || '∞'}
                      {b.queued > 0 && (
                        <div className="faint" style={{ fontSize: 11.5 }}>
                          {b.queued} bekliyor{b.queuedBackground ? ` (${b.queuedBackground} arka plan)` : ''}
                        </div>
                      )}
                    </td>
                    <td className="num mono" style={{ fontSize: 12.5 }} title={b.contextLength ? 'elle girildi' : 'llama-server\'dan okundu'}>
                      {b.contextLength ? b.contextLength.toLocaleString('tr-TR') : b.detectedContextLength ? <span className="faint">{b.detectedContextLength.toLocaleString('tr-TR')}</span> : '—'}
                    </td>
                    <td className="num mono" style={{ fontSize: 12.5 }}>
                      {b.latencyMs !== null ? `${b.latencyMs} ms` : '—'}
                    </td>
                    <td className="wrap faint" style={{ fontSize: 12 }}>
                      {b.lastError ?? ''}
                    </td>
                    <td>
                      <button className={`toggle${b.enabled ? ' on' : ''}`} aria-pressed={b.enabled} onClick={() => void toggle(b)} />
                    </td>
                    <td className="actions">
                      <button className={`btn ghost sm${editing === b.id ? ' on' : ''}`} onClick={() => setEditing(editing === b.id ? null : b.id)}>
                        Düzenle
                      </button>
                      <button className="btn ghost sm icon" title="Şimdi kontrol et" disabled={checking === b.id} onClick={() => void check(b)}>
                        <IconRefresh size={14} />
                      </button>
                      <button
                        className={`btn sm ${armed === b.id ? 'danger' : 'ghost icon'}`}
                        style={armed === b.id ? { color: 'var(--err)', borderColor: 'var(--err)' } : undefined}
                        title="Sil"
                        onClick={() => void remove(b)}
                      >
                        {armed === b.id ? 'Silmeyi onayla' : <IconTrash size={14} />}
                      </button>
                    </td>
                  </tr>
                  {b.queueNote && (
                    <tr>
                      <td />
                      <td colSpan={8} className="wrap faint" style={{ fontSize: 12, height: 'auto', paddingBottom: 8 }}>
                        Kuyruk: {b.queueNote}
                      </td>
                    </tr>
                  )}
                  {editing === b.id && (
                    <tr>
                      <td colSpan={9} style={{ padding: 0, background: 'var(--bg)' }}>
                        <BackendEditor
                          backend={b}
                          notify={notify}
                          onDone={async (saved) => {
                            if (saved) await reload();
                            setEditing(null);
                          }}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {backends.length === 0 && <div className="table-empty">Henüz model sunucusu eklenmedi.</div>}
      </div>
    </section>
  );
}

function BackendEditor({ backend: b, notify, onDone }: { backend: Backend; notify: Notify; onDone: (saved: boolean) => Promise<void> }) {
  const [baseUrl, setBaseUrl] = useState(b.baseUrl);
  const [model, setModel] = useState(b.model);
  const [apiKey, setApiKey] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [maxConcurrent, setMaxConcurrent] = useState(String(b.maxConcurrent));
  const [contextLength, setContextLength] = useState(b.contextLength ? String(b.contextLength) : '');
  const [etiket, setEtiket] = useState(b.etiket);
  const [saving, setSaving] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const mc = Number(maxConcurrent || '0');
    const cl = contextLength.trim() ? Number(contextLength) : null;
    if (!Number.isInteger(mc) || mc < 0) return notify('Eşzamanlı istek sınırı 0 (sınırsız) ya da pozitif tam sayı olmalı.', true);
    if (cl !== null && (!Number.isInteger(cl) || cl < 256)) return notify('Bağlam uzunluğu boş (otomatik) ya da en az 256 olmalı.', true);
    setSaving(true);
    try {
      const r = await api.admin.updateBackend(b.id, {
        baseUrl,
        model,
        apiKey: clearKey ? '' : apiKey ? apiKey : undefined,
        maxConcurrent: mc,
        contextLength: cl,
        etiket,
      });
      notify(`${r.name} güncellendi.`);
      await onDone(true);
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="form-row" style={{ borderBottom: 0, flexWrap: 'wrap' }} onSubmit={save}>
      <div className="field grow" style={{ minWidth: 240 }}>
        <span className="label">Adres</span>
        <input className="input mono" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
      </div>
      <div className="field">
        <span className="label">Model adı</span>
        <input className="input mono" style={{ width: 150 }} value={model} onChange={(e) => setModel(e.target.value)} />
      </div>
      <div className="field">
        <span className="label">Seçicide görünen ad</span>
        <input className="input" style={{ width: 180 }} placeholder={b.name} value={etiket} onChange={(e) => setEtiket(e.target.value)} />
      </div>
      <div className="field">
        <span className="label">API anahtarı</span>
        <input
          className="input mono"
          style={{ width: 150 }}
          type="password"
          disabled={clearKey}
          placeholder={b.hasApiKey ? '(değiştirmek için yazın)' : '(yok)'}
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
        />
        {b.hasApiKey && (
          <label className="faint" style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}>
            <input type="checkbox" checked={clearKey} onChange={(e) => setClearKey(e.target.checked)} /> anahtarı sil
          </label>
        )}
      </div>
      <div className="field">
        <span className="label">Eşzamanlı istek</span>
        <input className="input mono" style={{ width: 90 }} inputMode="numeric" placeholder="0" value={maxConcurrent} onChange={(e) => setMaxConcurrent(e.target.value)} />
        <span className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>
          0 = sınırsız
        </span>
      </div>
      <div className="field">
        <span className="label">Bağlam (token)</span>
        <input
          className="input mono"
          style={{ width: 120 }}
          inputMode="numeric"
          placeholder={b.detectedContextLength ? `otomatik: ${b.detectedContextLength}` : 'otomatik'}
          value={contextLength}
          onChange={(e) => setContextLength(e.target.value)}
        />
        <span className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>
          boş = llama-server'dan
        </span>
      </div>
      <div className="row" style={{ gap: 6, alignSelf: 'center' }}>
        <button type="button" className="btn ghost" onClick={() => void onDone(false)}>
          Vazgeç
        </button>
        <button className="btn primary" disabled={saving || !baseUrl.trim() || !model.trim()}>
          Kaydet
        </button>
      </div>
    </form>
  );
}

function ProfileCard({ profile, backends, notify, onSaved }: { profile: Profile; backends: Backend[]; notify: Notify; onSaved: () => void }) {
  const [chain, setChain] = useState<number[]>(profile.chain);
  const [saving, setSaving] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  useEffect(() => setChain(profile.chain), [profile.chain]);

  const dirty = chain.join(',') !== profile.chain.join(',');
  const byId = new Map(backends.map((b) => [b.id, b]));
  const available = backends.filter((b) => !chain.includes(b.id));

  const move = (i: number, d: -1 | 1) => {
    const next = [...chain];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    setChain(next);
  };

  async function save() {
    setSaving(true);
    try {
      await api.admin.setChain(profile.id, chain);
      notify(`${profile.label} zinciri kaydedildi.`);
      onSaved();
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  }

  const healthy = chain.some((id) => byId.get(id)?.enabled && byId.get(id)?.status === 'up');

  return (
    <div className="panel profile-card">
      <div className="card-head">
        <div>
          <div className="row">
            <strong>{profile.label}</strong>
            <span className="badge mono">{profile.id}</span>
          </div>
          <div className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>
            {profile.description}
          </div>
          <div className="faint mono" style={{ fontSize: 11.5, marginTop: 4 }}>
            {settingsSummary(profile.id, profile.ayarlar)}
          </div>
        </div>
        <span className={`badge${healthy ? '' : ' accent'}`}>{healthy ? 'hazır' : chain.length ? 'sunucu yanıt vermiyor' : 'atanmamış'}</span>
      </div>
      <div className="chain">
        {chain.map((id, i) => {
          const b = byId.get(id);
          return (
            <div className="chain-item" key={id}>
              <span className="chain-pos">{String(i + 1).padStart(2, '0')}</span>
              <span className="label">{roleName(i)}</span>
              <span className="row" style={{ minWidth: 0 }}>
                <span className={`dot ${b?.enabled ? b.status : ''}`} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b?.name ?? `#${id}`}</span>
                <span className="mono faint" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {b?.model}
                </span>
                {b && !b.enabled && <span className="badge">devre dışı</span>}
              </span>
              <span className="row" style={{ gap: 2 }}>
                <button className="btn ghost sm icon" title="Yukarı" disabled={i === 0} onClick={() => move(i, -1)}>
                  <IconUp size={14} />
                </button>
                <button className="btn ghost sm icon" title="Aşağı" disabled={i === chain.length - 1} onClick={() => move(i, 1)}>
                  <IconDown size={14} />
                </button>
                <button className="btn ghost sm icon" title="Zincirden çıkar" onClick={() => setChain(chain.filter((x) => x !== id))}>
                  <IconX size={14} />
                </button>
              </span>
            </div>
          );
        })}
        {chain.length === 0 && <div className="table-empty">Bu profile sunucu atanmamış; profil kullanılamaz.</div>}
      </div>
      <div className="card-foot">
        <select
          className="select grow"
          value=""
          disabled={available.length === 0}
          onChange={(e) => {
            const id = Number(e.target.value);
            if (id) setChain([...chain, id]);
          }}
        >
          <option value="">{available.length ? `+ ${roleName(chain.length)} olarak ekle…` : 'Eklenecek sunucu yok'}</option>
          {available.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} — {b.model}
            </option>
          ))}
        </select>
        {dirty && (
          <button className="btn ghost" onClick={() => setChain(profile.chain)}>
            Vazgeç
          </button>
        )}
        <button className="btn primary" disabled={!dirty || saving} onClick={() => void save()}>
          Kaydet
        </button>
        <button className={`btn ghost${showSettings ? ' on' : ''}`} onClick={() => setShowSettings(!showSettings)}>
          Ayarlar
        </button>
      </div>
      {showSettings && <ProfileSettings profile={profile} notify={notify} onSaved={onSaved} />}
    </div>
  );
}

function budgetText(b: number | null): string {
  if (b === null) return 'model varsayılanı';
  if (b === 0) return 'kapalı';
  if (b < 0) return 'sınırsız';
  return `${b.toLocaleString('tr-TR')} token`;
}

function settingsSummary(id: string, a: ProfilAyarlari): string {
  const parts: string[] = [];
  if (CHAT_PROFILES.has(id)) {
    parts.push(`düşünme ${budgetText(a.dusunmeButcesi)}`);
    if (a.yuksekDusunmeButcesi !== null && a.yuksekDusunmeButcesi !== a.dusunmeButcesi) parts.push(`yüksek ${budgetText(a.yuksekDusunmeButcesi)}`);
  }
  if (a.baslikZamanAsimiSn) parts.push(`ilk yanıt ≤ ${a.baslikZamanAsimiSn} sn`);
  if (a.durmaZamanAsimiSn !== null) parts.push(a.durmaZamanAsimiSn === 0 ? 'durma sınırsız' : `durma ≤ ${a.durmaZamanAsimiSn} sn`);
  return parts.join(' · ');
}

const numText = (n: number | null) => (n === null ? '' : String(n));
const jsonText = (o: Record<string, unknown>) => (Object.keys(o).length ? JSON.stringify(o, null, 2) : '');

function ProfileSettings({ profile, notify, onSaved }: { profile: Profile; notify: Notify; onSaved: () => void }) {
  const a = profile.ayarlar;
  const chat = CHAT_PROFILES.has(profile.id);
  const [budget, setBudget] = useState(numText(a.dusunmeButcesi));
  const [highBudget, setHighBudget] = useState(numText(a.yuksekDusunmeButcesi));
  const [headerSec, setHeaderSec] = useState(numText(a.baslikZamanAsimiSn));
  const [idleSec, setIdleSec] = useState(numText(a.durmaZamanAsimiSn));
  const [defaults, setDefaults] = useState(jsonText(a.varsayilan));
  const [high, setHigh] = useState(jsonText(a.yuksek));
  const [saving, setSaving] = useState(false);

  function parseNum(label: string, s: string, min: number): number | null | string {
    if (!s.trim()) return null;
    const n = Number(s);
    if (!Number.isInteger(n) || n < min) return `${label}: ${min} veya daha büyük tam sayı olmalı (boş = varsayılan).`;
    return n;
  }
  function parseObj(label: string, s: string): Record<string, unknown> | string {
    if (!s.trim()) return {};
    try {
      const v = JSON.parse(s) as unknown;
      if (typeof v !== 'object' || v === null || Array.isArray(v)) return `${label} bir JSON nesnesi olmalı.`;
      return v as Record<string, unknown>;
    } catch (err) {
      return `${label}: geçersiz JSON (${(err as Error).message})`;
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const vals = {
      dusunmeButcesi: parseNum('Düşünme bütçesi', budget, -1),
      yuksekDusunmeButcesi: parseNum('Yüksek efor bütçesi', highBudget, -1),
      baslikZamanAsimiSn: parseNum('İlk yanıt zaman aşımı', headerSec, 0),
      durmaZamanAsimiSn: parseNum('Durma zaman aşımı', idleSec, 0),
      varsayilan: parseObj('İstek varsayılanları', defaults),
      yuksek: parseObj('Yüksek efor ekleri', high),
    };
    const bad = Object.values(vals).find((v) => typeof v === 'string');
    if (bad) return notify(bad as string, true);
    setSaving(true);
    try {
      await api.admin.setProfileSettings(profile.id, vals as Partial<ProfilAyarlari>);
      notify(`${profile.label} ayarları kaydedildi. Yeni isteklerde geçerli.`);
      onSaved();
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  }

  const field = (label: string, value: string, set: (v: string) => void, help: string, placeholder = '') => (
    <div className="field">
      <span className="label">{label}</span>
      <input className="input mono" style={{ width: 130 }} inputMode="numeric" placeholder={placeholder} value={value} onChange={(e) => set(e.target.value)} />
      <span className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>
        {help}
      </span>
    </div>
  );

  return (
    <form onSubmit={save} style={{ borderTop: '1px solid var(--line)', padding: '12px 14px', display: 'grid', gap: 12 }}>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        {chat && field('Düşünme bütçesi', budget, setBudget, '0 kapalı · -1 sınırsız', 'model varsayılanı')}
        {chat && field('Yüksek eforda', highBudget, setHighBudget, 'boş = aynı bütçe', 'aynı')}
        {field('İlk yanıt (sn)', headerSec, setHeaderSec, 'boş = genel ayar', 'genel')}
        {field('Durma (sn)', idleSec, setIdleSec, '0 = sınırsız · boş = genel', 'genel')}
      </div>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'stretch' }}>
        <div className="field grow" style={{ minWidth: 220 }}>
          <span className="label">İstek varsayılanları (JSON)</span>
          <textarea
            className="textarea mono"
            style={{ minHeight: 80, fontSize: 12.5 }}
            placeholder={'{"temperature": 0.6, "top_k": 20}'}
            value={defaults}
            onChange={(e) => setDefaults(e.target.value)}
          />
        </div>
        {chat && (
          <div className="field grow" style={{ minWidth: 220 }}>
            <span className="label">Yüksek eforda eklenecekler (JSON)</span>
            <textarea className="textarea mono" style={{ minHeight: 80, fontSize: 12.5 }} placeholder={'{"max_tokens": 32768}'} value={high} onChange={(e) => setHigh(e.target.value)} />
          </div>
        )}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <span className="faint" style={{ fontSize: 11.5 }}>
          Varsayılanlar yalnızca istemcinin vermediği alanları doldurur. Düşünme bütçesi yalnızca akışlı isteklerde Gateway tarafından uygulanır.
        </span>
        <span className="grow" />
        <button className="btn primary" disabled={saving}>
          Ayarları kaydet
        </button>
      </div>
    </form>
  );
}
