import { useCallback, useEffect, useState } from 'react';
import type { FolderListing, RecentFolder } from '@yonga/protocol';
import { agentApi, ApiError } from '../../api.ts';
import { IconFolder, IconRight, IconUp, IconX } from '../../icons.tsx';
import type { Notify } from '../../App.tsx';

export function baseName(p: string): string {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

/** Uygulama içi klasör gezgini: Windows klasör penceresi açılamazsa ya da tercih edilirse. */
function FolderBrowser({ start, onChoose, onClose }: { start: string | null; onChoose: (p: string) => void; onClose: () => void }) {
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const open = useCallback(async (p: string | null) => {
    setLoading(true);
    setError(null);
    try {
      setListing(await agentApi.list(p));
    } catch (err) {
      setError((err as Error).message);
      // Başlangıç klasörü artık yoksa köklere düş.
      setListing((cur) => cur ?? { path: null, parent: null, entries: [] });
      if (p !== null) {
        try {
          setListing(await agentApi.list(null));
        } catch {
          /* kökler de alınamadı: hata metni yeterli */
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void open(start);
  }, [open, start]);

  const up = listing?.path ? (listing.parent ?? null) : undefined;

  return (
    <div className="fb">
      <div className="fb-head">
        <button className="btn sm icon" title="Üst klasör" disabled={up === undefined || loading} onClick={() => void open(up ?? null)}>
          <IconUp size={14} />
        </button>
        <span className="fb-path mono" title={listing?.path ?? ''}>
          {listing?.path ?? 'Bu bilgisayar'}
        </span>
        <button className="btn ghost sm icon" title="Gezgini kapat" onClick={onClose}>
          <IconX size={14} />
        </button>
      </div>
      {error && <div className="fb-err err-text">{error}</div>}
      <div className="fb-list" aria-busy={loading}>
        {listing && listing.entries.length === 0 && !error && <div className="fb-empty faint">Alt klasör yok.</div>}
        {listing?.entries.map((e) => (
          <button key={e.path} className="fb-row" onClick={() => void open(e.path)} title={e.path}>
            <IconFolder size={14} />
            <span className="fb-name">{e.name}</span>
            <IconRight size={12} className="fb-go" />
          </button>
        ))}
      </div>
      <div className="fb-foot">
        <span className="faint mono">{listing?.path ? `${listing.entries.length} alt klasör` : 'Sürücüler ve kısayollar'}</span>
        <span className="grow" />
        <button className="btn primary sm" disabled={!listing?.path || loading} onClick={() => listing?.path && onChoose(listing.path)}>
          Bu klasörde çalış
        </button>
      </div>
    </div>
  );
}

interface Props {
  folder: string | null;
  onFolder: (p: string) => void;
  notify: Notify;
}

/** Ajanın çalışacağı yerel klasör: Windows klasör penceresi, uygulama içi gezgin, son klasörler veya yazılan yol. */
export function FolderPicker({ folder, onFolder, notify }: Props) {
  const [recent, setRecent] = useState<RecentFolder[]>([]);
  const [browsing, setBrowsing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedErr, setTypedErr] = useState<string | null>(null);

  const loadRecent = useCallback(() => {
    agentApi
      .recent()
      .then(setRecent)
      .catch(() => {});
  }, []);
  useEffect(loadRecent, [loadRecent]);

  /** Sunucuda doğrular (var mı, sürücü kökü / kullanıcı klasörü değil mi) ve seçer. */
  async function choose(p: string): Promise<boolean> {
    try {
      const r = await agentApi.check(p);
      if (r.ok && r.path) {
        onFolder(r.path);
        setBrowsing(false);
        return true;
      }
      notify(r.problem ?? 'Bu klasör kullanılamaz.', true);
    } catch (err) {
      notify((err as Error).message, true);
    }
    return false;
  }

  async function pickNative() {
    setPicking(true);
    try {
      const r = await agentApi.pick(folder);
      if (r.path) {
        if (r.problem) notify(r.problem, true);
        else {
          onFolder(r.path);
          setBrowsing(false);
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 501) {
        setBrowsing(true);
        notify(`${err.message} Uygulama içi gezgin açıldı.`, true);
      } else notify((err as Error).message, true);
    } finally {
      setPicking(false);
    }
  }

  async function applyTyped() {
    const p = typed.trim().replace(/^"(.*)"$/, '$1');
    if (!p) return;
    try {
      const r = await agentApi.check(p);
      if (r.ok && r.path) {
        onFolder(r.path);
        setTyped('');
        setTypedErr(null);
      } else setTypedErr(r.problem ?? 'Bu klasör kullanılamaz.');
    } catch (err) {
      setTypedErr((err as Error).message);
    }
  }

  async function forget(p: string) {
    try {
      await agentApi.forget(p);
    } finally {
      loadRecent();
    }
  }

  return (
    <div className="fp">
      <div className="fp-current">
        <IconFolder size={16} className={folder ? 'fp-ico on' : 'fp-ico'} />
        {folder ? (
          <div className="fp-sel" title={folder}>
            <span className="fp-name">{baseName(folder)}</span>
            <span className="fp-path mono">{folder}</span>
          </div>
        ) : (
          <span className="faint">Çalışma klasörü seçilmedi</span>
        )}
        <span className="grow" />
        <button className="btn sm" disabled={picking} onClick={() => void pickNative()} title="Windows klasör seçme penceresini açar">
          {picking ? 'Pencere açık…' : folder ? 'Değiştir…' : 'Klasör seç…'}
        </button>
        <button className={`btn ghost sm${browsing ? ' on' : ''}`} onClick={() => setBrowsing((b) => !b)} title="Uygulama içinde klasörlerde gezin">
          Gözat
        </button>
      </div>

      {browsing ? (
        <FolderBrowser start={folder} onChoose={(p) => void choose(p)} onClose={() => setBrowsing(false)} />
      ) : (
        recent.length > 0 && (
          <div className="fp-recent">
            <div className="label fp-label">Son klasörler</div>
            {recent.map((r) => (
              <div
                key={r.path}
                className={`fp-row${r.path === folder ? ' on' : ''}`}
                role="button"
                tabIndex={0}
                title={r.path}
                onClick={() => void choose(r.path)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void choose(r.path);
                }}
              >
                <span className="fp-row-name">{r.name}</span>
                <span className="fp-row-path mono">{r.path}</span>
                <button
                  className="btn ghost sm icon"
                  title="Listeden kaldır (klasöre dokunulmaz)"
                  onClick={(e) => {
                    e.stopPropagation();
                    void forget(r.path);
                  }}
                >
                  <IconX size={12} />
                </button>
              </div>
            ))}
          </div>
        )
      )}

      <div className="fp-typed">
        <input
          className="input mono"
          placeholder="veya yolu yazın: D:\Projeler\motor-surucu"
          value={typed}
          spellCheck={false}
          onChange={(e) => {
            setTyped(e.target.value);
            setTypedErr(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void applyTyped();
          }}
        />
        <button className="btn sm" disabled={!typed.trim()} onClick={() => void applyTyped()}>
          Kullan
        </button>
      </div>
      {typedErr && <div className="err-text fp-err">{typedErr}</div>}
    </div>
  );
}
