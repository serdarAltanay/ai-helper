import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Collection, DocumentInfo, RagSearchResult } from '@yonga/protocol';
import { api, uploadDocument, type ChunkPreview, type RagStatus } from '../api.ts';
import { fmtBytes, fmtDateTime } from '../util.ts';
import { IconRefresh, IconTrash, IconX } from '../icons.tsx';
import type { Notify } from '../App.tsx';

/** İki adımlı silme düğmesinin durumu: ilk tık "Sil?" yapar, 3 sn içinde ikinci tık siler. */
function useArmed<T>() {
  const [armed, setArmed] = useState<T | null>(null);
  useEffect(() => {
    if (armed === null) return;
    const t = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return [armed, setArmed] as const;
}

const pages = (a: number | null, b: number | null) => (a ? `s. ${a}${b && b !== a ? `–${b}` : ''}` : '');

export function DocumentsTab({ notify }: { notify: Notify }) {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState<RagStatus | null>(null);

  const load = useCallback(async () => {
    try {
      const [cols, st] = await Promise.all([api.collections(), api.admin.ragStatus()]);
      setCollections(cols);
      setStatus(st);
      setSelected((s) => (s && cols.some((c) => c.id === s) ? s : (cols[0]?.id ?? null)));
    } catch (err) {
      notify((err as Error).message, true);
    }
  }, [notify]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [load]);

  const current = collections.find((c) => c.id === selected) ?? null;

  return (
    <>
      <CollectionsSection collections={collections} selected={selected} onSelect={setSelected} reload={load} notify={notify} />
      {current && <DocumentsSection key={current.id} collection={current} onChanged={load} notify={notify} />}
      <SearchSection collections={collections} preferred={selected} notify={notify} />
      {status && <StatusSection status={status} onSaved={setStatus} notify={notify} />}
    </>
  );
}

// ---------------------------------------------------------------- koleksiyonlar

function CollectionsSection({
  collections,
  selected,
  onSelect,
  reload,
  notify,
}: {
  collections: Collection[];
  selected: string | null;
  onSelect: (id: string) => void;
  reload: () => Promise<void>;
  notify: Notify;
}) {
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [armed, setArmed] = useArmed<string>();

  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      const c = await api.admin.createCollection({ id: id.trim(), name: name.trim(), description: description.trim() });
      setId('');
      setName('');
      setDescription('');
      await reload();
      onSelect(c.id);
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  async function remove(c: Collection) {
    if (armed !== c.id) return setArmed(c.id);
    setArmed(null);
    try {
      await api.admin.deleteCollection(c.id);
      notify(`"${c.name}" ve ${c.documentCount} dokümanı silindi.`);
      await reload();
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  async function reembed(c: Collection) {
    try {
      await api.admin.reembed(c.id);
      notify(`"${c.name}" için vektörler şu anki embedding modeliyle yeniden üretilecek.`);
      await reload();
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2>Doküman koleksiyonları</h2>
          <p>
            Kalıcı, ekibin ortak doküman kütüphanesi: datasheet, başvuru kılavuzu, register haritası ve kurum standartları burada
            koleksiyonlarda toplanır, bir kez yüklenir, parçalara bölünüp aranabilir hâle getirilir. Sohbette "Kaynaklar" ile seçilen
            koleksiyonlardan soruyla ilgili bölümler bulunup yanıta alıntılı ([1], [2]) bağlam olarak verilir; ajan da{' '}
            <span className="mono">search_docs</span> aracıyla arar. Binlerce sayfalık belgeler için uygundur. Anahtar kelime araması GPU
            gerektirmez; embedding sunucusu varsa anlamsal arama da eklenir.
          </p>
          <p className="muted" style={{ marginTop: 6 }}>
            Tek seferlik bir dosya için koleksiyon gerekmez: sohbette ataç düğmesiyle (ya da sürükle-bırak, yapıştır) PDF, Word, Excel, kod
            dosyası veya görsel eklenir; yalnızca o sohbette kullanılır ve yönetici yetkisi gerektirmez.
          </p>
        </div>
      </div>
      <div className="panel">
        <form className="form-row" onSubmit={add}>
          <div className="field">
            <span className="label">Kimlik</span>
            <input className="input mono" style={{ width: 150 }} placeholder="stm32f4" value={id} onChange={(e) => setId(e.target.value.toLowerCase())} />
          </div>
          <div className="field">
            <span className="label">Ad</span>
            <input className="input" style={{ width: 200 }} placeholder="STM32F4 dokümanları" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field grow">
            <span className="label">Açıklama</span>
            <input className="input" placeholder="RM0090, DS8626, errata" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <button className="btn primary" disabled={!id.trim() || !name.trim()}>
            Oluştur
          </button>
        </form>
        <table className="table">
          <thead>
            <tr>
              <th>Koleksiyon</th>
              <th className="num">Doküman</th>
              <th className="num">Parça</th>
              <th className="num">Vektör</th>
              <th>Durum</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {collections.length === 0 && (
              <tr>
                <td colSpan={6} className="table-empty">
                  Henüz koleksiyon yok.
                </td>
              </tr>
            )}
            {collections.map((c) => (
              <tr key={c.id} className={`selectable${c.id === selected ? ' sel' : ''}`} onClick={() => onSelect(c.id)}>
                <td>
                  <div>{c.name}</div>
                  <div className="mono faint" style={{ fontSize: 11.5 }}>
                    {c.id}
                    {c.description ? ` · ${c.description}` : ''}
                  </div>
                </td>
                <td className="num">{c.documentCount}</td>
                <td className="num">{c.chunkCount}</td>
                <td className="num">
                  {c.chunkCount ? `${Math.round((c.embeddedCount / c.chunkCount) * 100)}%` : '—'}
                </td>
                <td>{c.pendingCount > 0 ? <span className="badge accent">{c.pendingCount} işleniyor</span> : <span className="faint">hazır</span>}</td>
                <td className="actions" onClick={(e) => e.stopPropagation()}>
                  <button className="btn ghost sm" title="Tüm vektörleri şu anki embedding modeliyle yeniden üret (model değiştiyse)" onClick={() => void reembed(c)}>
                    Yeniden vektörle
                  </button>
                  <button
                    className={`btn ghost sm${armed === c.id ? ' danger' : ' icon'}`}
                    style={armed === c.id ? { color: 'var(--err)' } : undefined}
                    title="Koleksiyonu ve tüm dokümanlarını sil"
                    onClick={() => void remove(c)}
                  >
                    {armed === c.id ? 'Sil?' : <IconTrash size={14} />}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- dokümanlar

function statusBadge(d: DocumentInfo) {
  if (d.status === 'hata') return <span className="badge err" title={d.error ?? ''}>hata</span>;
  if (d.status === 'hazir') return <span className="faint">hazır</span>;
  return <span className="badge accent">{d.progress ?? (d.status === 'bekliyor' ? 'sırada' : 'işleniyor')}</span>;
}

function DocumentsSection({ collection, onChanged, notify }: { collection: Collection; onChanged: () => Promise<void>; notify: Notify }) {
  const [docs, setDocs] = useState<DocumentInfo[]>([]);
  const [uploading, setUploading] = useState<{ name: string; done: number; total: number } | null>(null);
  const [drag, setDrag] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [armed, setArmed] = useArmed<number>();
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setDocs(await api.admin.documents(collection.id));
    } catch (err) {
      notify((err as Error).message, true);
    }
  }, [collection.id, notify]);

  const busy = docs.some((d) => d.status === 'bekliyor' || d.status === 'isleniyor');
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), busy ? 1500 : 8000);
    return () => clearInterval(t);
  }, [load, busy]);

  async function upload(files: File[]) {
    if (!files.length) return;
    const errors: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i]!;
      setUploading({ name: f.name, done: i, total: files.length });
      try {
        await uploadDocument(collection.id, f);
      } catch (err) {
        errors.push(`${f.name}: ${(err as Error).message}`);
      }
    }
    setUploading(null);
    if (errors.length) notify(errors.join(' · '), true);
    else notify(`${files.length} dosya yüklendi; işleniyor.`);
    await load();
    await onChanged();
  }

  async function remove(d: DocumentInfo) {
    if (armed !== d.id) return setArmed(d.id);
    setArmed(null);
    try {
      await api.admin.deleteDocument(d.id);
      await load();
      await onChanged();
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  async function reindex(d: DocumentInfo) {
    try {
      await api.admin.reindexDocument(d.id);
      await load();
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2>{collection.name}</h2>
          <p>
            PDF, DOCX, XLSX, HTML, Markdown ve metin/kaynak dosyaları (CSV, XML, JSON, C/C++ …). PDF'lerde yer imleri bölüm başlığı olarak kullanılır; tekrar eden üst/alt bilgiler
            atılır. Taranmış (metin katmanı olmayan) PDF'ler için OCR henüz yoktur; bu dosyalar uyarıyla işaretlenir.
          </p>
        </div>
      </div>
      <div
        className={`drop${drag ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void upload([...e.dataTransfer.files]);
        }}
      >
        {uploading ? (
          <span>
            Yükleniyor: <span className="mono">{uploading.name}</span> ({uploading.done + 1}/{uploading.total})
          </span>
        ) : (
          <>
            <span className="muted">Dosyaları buraya sürükleyin ya da</span>
            <button className="btn sm" onClick={() => inputRef.current?.click()}>
              Dosya seç…
            </button>
            <span className="faint mono" style={{ fontSize: 11.5 }}>
              en fazla 512 MB / dosya
            </span>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          accept=".pdf,.docx,.docm,.xlsx,.xlsm,.md,.markdown,.txt,.csv,.json,.c,.h,.cpp,.hpp,.s,.ld,.svd,.rst"
          onChange={(e) => {
            void upload([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>
      <div className="panel">
        <table className="table">
          <thead>
            <tr>
              <th>Doküman</th>
              <th>Tür</th>
              <th className="num">Sayfa</th>
              <th className="num">Boyut</th>
              <th className="num">Parça</th>
              <th className="num">Vektör</th>
              <th>Durum</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {docs.length === 0 && (
              <tr>
                <td colSpan={8} className="table-empty">
                  Bu koleksiyonda doküman yok.
                </td>
              </tr>
            )}
            {docs.map((d) => (
              <DocRow
                key={d.id}
                d={d}
                open={open === d.id}
                armed={armed === d.id}
                onToggle={() => setOpen(open === d.id ? null : d.id)}
                onReindex={() => void reindex(d)}
                onRemove={() => void remove(d)}
                notify={notify}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function DocRow({
  d,
  open,
  armed,
  onToggle,
  onReindex,
  onRemove,
  notify,
}: {
  d: DocumentInfo;
  open: boolean;
  armed: boolean;
  onToggle: () => void;
  onReindex: () => void;
  onRemove: () => void;
  notify: Notify;
}) {
  return (
    <>
      <tr>
        <td className="wrap">
          <div>{d.name}</div>
          {(d.title || d.warnings.length > 0 || d.error) && (
            <div style={{ fontSize: 11.5 }} className={d.error ? 'err-text' : 'faint'}>
              {d.error ?? [d.title, ...d.warnings].filter(Boolean).join(' · ')}
            </div>
          )}
        </td>
        <td className="mono" style={{ fontSize: 12 }}>
          {d.kind}
        </td>
        <td className="num">{d.pages ?? '—'}</td>
        <td className="num">{fmtBytes(d.sizeBytes)}</td>
        <td className="num">{d.chunkCount || '—'}</td>
        <td className="num" title={d.embedModel ?? 'vektör yok'}>
          {d.chunkCount ? `${d.embeddedCount}/${d.chunkCount}` : '—'}
        </td>
        <td>{statusBadge(d)}</td>
        <td className="actions">
          <button className="btn ghost sm" disabled={!d.chunkCount} onClick={onToggle} title="Ayrıştırılan parçaları göster">
            {open ? 'Kapat' : 'Parçalar'}
          </button>
          <button className="btn ghost sm icon" title="Yeniden işle" disabled={d.status === 'isleniyor'} onClick={onReindex}>
            <IconRefresh size={14} />
          </button>
          <button
            className={`btn ghost sm${armed ? ' danger' : ' icon'}`}
            style={armed ? { color: 'var(--err)' } : undefined}
            title={`Sil (yüklenme: ${fmtDateTime(d.createdAt)})`}
            onClick={onRemove}
          >
            {armed ? 'Sil?' : <IconTrash size={14} />}
          </button>
        </td>
      </tr>
      {open && (
        <tr className="chunk-row">
          <td colSpan={8}>
            <ChunkList docId={d.id} notify={notify} />
          </td>
        </tr>
      )}
    </>
  );
}

function ChunkList({ docId, notify }: { docId: number; notify: Notify }) {
  const [chunks, setChunks] = useState<ChunkPreview[]>([]);
  const [total, setTotal] = useState(0);

  const more = useCallback(
    async (offset: number) => {
      try {
        const r = await api.admin.documentChunks(docId, offset, 30);
        setTotal(r.total);
        setChunks((c) => (offset === 0 ? r.chunks : [...c, ...r.chunks]));
      } catch (err) {
        notify((err as Error).message, true);
      }
    },
    [docId, notify],
  );

  useEffect(() => {
    void more(0);
  }, [more]);

  return (
    <div className="chunks">
      {chunks.map((c) => (
        <div key={c.seq} className="chunk">
          <div className="chunk-head">
            <span className="mono faint">#{c.seq}</span>
            {c.pageFrom && <span className="mono faint">{pages(c.pageFrom, c.pageTo)}</span>}
            <span className="chunk-heading">{c.heading || '—'}</span>
            <span className="grow" />
            <span className="mono faint">
              {c.text.length} kr{c.embedModel ? '' : ' · vektör yok'}
            </span>
          </div>
          <pre className="out">{c.text}</pre>
        </div>
      ))}
      {chunks.length < total && (
        <button className="btn sm" onClick={() => void more(chunks.length)}>
          {total - chunks.length} parça daha
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- arama testi

function SearchSection({ collections, preferred, notify }: { collections: Collection[]; preferred: string | null; notify: Notify }) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'secili' | 'tumu'>('secili');
  const [result, setResult] = useState<RagSearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);

  async function run(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    try {
      setResult(await api.ragSearch({ query, collections: scope === 'secili' && preferred ? [preferred] : undefined, k: 8 }));
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  const name = (id: string) => collections.find((c) => c.id === id)?.name ?? id;

  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2>Arama testi</h2>
          <p>Kullanıcıların ve ajanın göreceği sonuçlar. Bir register adı ve bir doğal dil sorusuyla deneyip doğru bölümün geldiğini kontrol edin.</p>
        </div>
      </div>
      <div className="panel">
        <form className="form-row" onSubmit={run}>
          <div className="field grow">
            <span className="label">Sorgu</span>
            <input className="input" placeholder="USART_CR1 UE biti / baud hızı nasıl hesaplanır" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="field">
            <span className="label">Kapsam</span>
            <div className="segmented">
              <button type="button" className={scope === 'secili' ? 'on' : ''} disabled={!preferred} onClick={() => setScope('secili')}>
                Seçili
              </button>
              <button type="button" className={scope === 'tumu' ? 'on' : ''} onClick={() => setScope('tumu')}>
                Tümü
              </button>
            </div>
          </div>
          <button className="btn primary" disabled={busy || !query.trim()}>
            Ara
          </button>
        </form>
        {result && (
          <div className="search-res">
            <div className="search-meta mono">
              {result.hits.length} sonuç · {result.tookMs} ms · anahtar kelime{result.modes.vector ? ' + vektör' : ''}
              {result.modes.rerank ? ' + yeniden sıralama' : ''}
            </div>
            {result.notes.map((n, i) => (
              <div key={i} className="notice" style={{ margin: '0 12px 8px' }}>
                {n}
              </div>
            ))}
            {result.hits.map((h, i) => (
              <div key={h.chunkId} className="hit" onClick={() => setExpanded(expanded === i ? null : i)}>
                <div className="hit-head">
                  <span className="mono faint">{i + 1}</span>
                  <span className="hit-doc">{h.documentName}</span>
                  {h.pageFrom && <span className="mono faint">{pages(h.pageFrom, h.pageTo)}</span>}
                  <span className="faint">{name(h.collectionId)}</span>
                  <span className="grow" />
                  {h.via.map((v) => (
                    <span key={v} className="badge plain">
                      {v}
                    </span>
                  ))}
                  <span className="mono faint">{h.score}</span>
                </div>
                {h.heading && <div className="hit-heading">{h.heading}</div>}
                <pre className="out" style={expanded === i ? undefined : { maxHeight: 92, overflow: 'hidden' }}>
                  {h.text}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- durum ve ayarlar

function StatusSection({ status, onSaved, notify }: { status: RagStatus; onSaved: (s: RagStatus) => void; notify: Notify }) {
  const [instr, setInstr] = useState(status.queryInstruction);
  const dirty = instr !== status.queryInstruction;

  async function save(value: string) {
    try {
      onSaved(await api.admin.setRagSettings(value));
      setInstr(value);
      notify('Sorgu talimatı kaydedildi.');
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2>Vektör ve yeniden sıralama</h2>
          <p>
            Sunucular <b>Modeller</b> sekmesindeki <span className="mono">embedding</span> ve <span className="mono">rerank</span> profillerinden
            gelir. Embedding modelini değiştirdiğinizde (ör. birincil düştüğünde yedeğe geçilirse) eski vektörler yeni modelle karşılaştırılamaz:
            arama anahtar kelimeyle sürer; ilgili koleksiyonu "Yeniden vektörle" ile güncelleyin.
          </p>
        </div>
      </div>
      <div className="panel panel-pad">
        <div className="kv">
          <div className="k">Embedding</div>
          <div>
            <span className={`dot ${status.embedAvailable ? 'up' : 'down'}`} style={{ display: 'inline-block', marginRight: 8 }} />
            {status.embedAvailable ? 'erişilebilir' : 'tanımlı/erişilebilir sunucu yok — yalnızca anahtar kelime araması'}
          </div>
          <div className="k">Yeniden sıralama</div>
          <div>
            <span className={`dot ${status.rerankAvailable ? 'up' : 'unknown'}`} style={{ display: 'inline-block', marginRight: 8 }} />
            {status.rerankAvailable ? 'erişilebilir' : 'yok (isteğe bağlı)'}
          </div>
          <div className="k">İşlem kuyruğu</div>
          <div className="mono">{status.queue}</div>
          {status.lastEmbedError && (
            <>
              <div className="k">Son vektör hatası</div>
              <div className="err-text">{status.lastEmbedError}</div>
            </>
          )}
        </div>
        <div className="field" style={{ marginTop: 16 }}>
          <span className="label">Sorgu talimatı (embedding)</span>
          <textarea className="textarea mono" rows={3} value={instr} onChange={(e) => setInstr(e.target.value)} />
          <span className="faint" style={{ fontSize: 12 }}>
            Qwen3-Embedding sorguları "Instruct: … Query: …" biçiminde bekler. bge-m3 gibi talimatsız modellerde boş bırakın. Değişiklik yalnızca
            sorguları etkiler; yeniden vektörleme gerekmez.
          </span>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn primary sm" disabled={!dirty} onClick={() => void save(instr)}>
            Kaydet
          </button>
          <button className="btn ghost sm" disabled={instr === status.defaultQueryInstruction} onClick={() => setInstr(status.defaultQueryInstruction)}>
            Varsayılana dön
          </button>
          <button className="btn ghost sm" disabled={instr === ''} onClick={() => setInstr('')}>
            <IconX size={12} /> Talimatsız
          </button>
        </div>
      </div>
    </section>
  );
}
