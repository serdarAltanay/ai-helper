import type {
  AgentEkYukleme,
  AgentEnvelope,
  AgentInfo,
  AgentMode,
  AgentSessionInfo,
  AgentSessionState,
  AllowedIp,
  AllowedIpInput,
  AuditEntry,
  Backend,
  BackendInput,
  BackupItem,
  CanliOlcum,
  ChatStreamEvent,
  Collection,
  CollectionInput,
  Conversation,
  DocumentInfo,
  DosyaOnerisi,
  EkBilgisi,
  GorselIstegi,
  GorselUretimDurumu,
  RagSearchRequest,
  RagSearchResult,
  ConversationSummary,
  FolderInspection,
  CliAyarDosyasi,
  CliDenemesi,
  CliDurumu,
  CliListesi,
  CliOnizleme,
  FolderListing,
  IstemciBilgisi,
  KuyrukAyrintisi,
  KuyrukGorunumu,
  Me,
  PermissionDecision,
  Profile,
  ProfileId,
  RecentFolder,
  SystemInfo,
  UndoResult,
  Efor,
  ProfilAyarlari,
  RouterBilgisi,
  SecilebilirModel,
  SunucuDurumu,
} from '@yonga/protocol';

export class ApiError extends Error {
  readonly status: number;
  /** Hata gövdesinin JSON'u (ör. sohbet hatasında kaydedilen kullanıcı mesajının kimliği). */
  readonly veri: Record<string, unknown> | null;
  constructor(status: number, message: string, veri: Record<string, unknown> | null = null) {
    super(message);
    this.status = status;
    this.veri = veri;
  }
}

// ---------------------------------------------------------------- yerel ajan anahtarı
// `yonga ui` tarayıcıyı ?anahtar=… ile açar. Anahtar bu kökene (127.0.0.1:8781) özel olarak saklanır ve
// her istekte başlıkla gönderilir. Gateway'den sunulan arayüzde anahtar yoktur; Ajan modu orada kullanılamaz.
const KEY_STORE = 'ajan.yerelAnahtar';

export function captureLocalKey(): void {
  const url = new URL(location.href);
  const k = url.searchParams.get('anahtar');
  if (!k) return;
  try {
    localStorage.setItem(KEY_STORE, k);
  } catch {
    /* depolama kapalı */
  }
  url.searchParams.delete('anahtar');
  history.replaceState(null, '', url.pathname + url.search + url.hash);
}

function localKey(): string | null {
  try {
    return localStorage.getItem(KEY_STORE);
  } catch {
    return null;
  }
}

/** Sayfa bu bilgisayardan mı sunuluyor (yerel ajan ya da sunucu bilgisayarın kendisi)? */
export const YEREL_ADRES = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);

/**
 * Yerel arayüz anahtarsız açıldıysa (yer imi, Gateway'den yönlendirme, başka tarayıcı) anahtarı yerel ajandan ister;
 * ajan yalnızca aynı Windows kullanıcısının tarayıcısına verir. Sayfa Gateway'dense 404 gelir, bir şey değişmez.
 */
export async function yerelAnahtarAl(yenile = false): Promise<boolean> {
  if (!YEREL_ADRES || (localKey() && !yenile)) return false;
  try {
    const r = await fetch('/agent/anahtar', { method: 'POST', headers: { 'x-yonga-arayuz': '1' } });
    if (!r.ok) return false;
    const { anahtar } = (await r.json()) as { anahtar?: string };
    if (!anahtar) return false;
    localStorage.setItem(KEY_STORE, anahtar);
    return true;
  } catch {
    return false;
  }
}

function headers(json: boolean): Record<string, string> {
  const h: Record<string, string> = {};
  if (json) h['content-type'] = 'application/json';
  const k = localKey();
  if (k) h['x-yonga-anahtar'] = k;
  return h;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: headers(body !== undefined),
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg =
      (data as { error?: string | { message?: string } } | null)?.error ?? `İstek başarısız (HTTP ${res.status})`;
    throw new ApiError(res.status, typeof msg === 'string' ? msg : (msg.message ?? `HTTP ${res.status}`));
  }
  return data as T;
}

const get = <T>(url: string) => request<T>('GET', url);
const post = <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {});
const patch = <T>(url: string, body: unknown) => request<T>('PATCH', url, body);
const put = <T>(url: string, body: unknown) => request<T>('PUT', url, body);
const del = <T>(url: string) => request<T>('DELETE', url);

/** Bu bilgisayarda tutulan sohbet mi (CLI modelleri; uçları yerel ajanda, biçim Gateway'inkiyle aynı)? */
export const yerelSohbetMi = (id: string | null) => id !== null && id.startsWith('y-');
const sohbetYolu = (id: string) => (yerelSohbetMi(id) ? `/agent/api/sohbet/${id}` : `/api/conversations/${id}`);
export const cliModeliMi = (model: string | null | undefined) => typeof model === 'string' && model.startsWith('cli:');

export interface ChatProfile {
  id: ProfileId;
  label: string;
  description: string;
  available: boolean;
}

export const api = {
  me: () => get<Me>('/api/me'),
  /** Bu bilgisayarda çalışan yerel ajan (Gateway'den açılan sayfa için). */
  istemci: () => get<IstemciBilgisi>('/api/istemci'),
  kuyruk: () => get<KuyrukGorunumu>('/api/kuyruk'),
  profiles: () => get<ChatProfile[]>('/api/profiles'),
  /** Elle seçilebilen modeller (sohbet ve ajan model seçicisi). */
  modeller: () => get<SecilebilirModel[]>('/api/modeller'),

  conversations: () => get<ConversationSummary[]>('/api/conversations'),
  createConversation: (profileId: ProfileId) => post<ConversationSummary>('/api/conversations', { profileId }),
  conversation: (id: string) => get<Conversation & { model?: string | null }>(sohbetYolu(id)),
  renameConversation: (id: string, title: string) => patch<ConversationSummary>(sohbetYolu(id), { title }),
  setConversationCollections: (id: string, collections: string[]) => patch<ConversationSummary>(`/api/conversations/${id}`, { collections }),
  deleteConversation: (id: string) => del<{ ok: true }>(sohbetYolu(id)),
  /** Kullanıcı mesajı silinirse yanıtlarıyla birlikte silinir; silinen mesaj kimlikleri döner. */
  deleteMessage: (conversationId: string, messageId: number) =>
    del<{ ok: true; silinen: number[] }>(`${sohbetYolu(conversationId)}/messages/${messageId}`),
  /** Gönderilmemiş eki siler. */
  deleteEk: (id: string) => del<{ ok: true }>(`/api/ekler/${id}`),
  gorselDurum: () => get<GorselUretimDurumu>('/api/gorsel-uretim'),

  collections: () => get<Collection[]>('/api/collections'),
  ragSearch: (req: RagSearchRequest) => post<RagSearchResult>('/api/rag/search', req),

  admin: {
    setup: (password: string) => post<{ ok: true }>('/api/admin/setup', { password }),
    login: (password: string) => post<{ ok: true }>('/api/admin/login', { password }),
    logout: () => post<{ ok: true }>('/api/admin/logout'),
    changePassword: (current: string, next: string) => post<{ ok: true }>('/api/admin/password', { current, next }),

    ips: () => get<AllowedIp[]>('/api/admin/ips'),
    addIp: (input: AllowedIpInput) => post<{ ok: true }>('/api/admin/ips', input),
    updateIp: (id: number, input: Partial<AllowedIpInput>) => patch<{ ok: true }>(`/api/admin/ips/${id}`, input),
    deleteIp: (id: number) => del<{ ok: true }>(`/api/admin/ips/${id}`),

    backends: () => get<Backend[]>('/api/admin/backends'),
    addBackend: (input: BackendInput) => post<Backend>('/api/admin/backends', input),
    updateBackend: (id: number, input: Partial<BackendInput>) => patch<Backend>(`/api/admin/backends/${id}`, input),
    deleteBackend: (id: number) => del<{ ok: true }>(`/api/admin/backends/${id}`),
    checkBackend: (id: number) => post<Backend>(`/api/admin/backends/${id}/check`),

    profiles: () => get<Profile[]>('/api/admin/profiles'),
    setChain: (id: ProfileId, chain: number[]) => put<{ ok: true }>(`/api/admin/profiles/${id}/chain`, { chain }),
    setProfileSettings: (id: ProfileId, ayarlar: Partial<ProfilAyarlari>) =>
      put<{ ok: true; ayarlar: ProfilAyarlari }>(`/api/admin/profiles/${id}/ayarlar`, ayarlar),

    sunucu: () => get<SunucuDurumu>('/api/admin/sunucu'),
    sunucuOlcum: () => get<CanliOlcum>('/api/admin/sunucu/olcum'),
    /** `deger` null: sınırı kaldır. */
    sunucuGuc: (istek: { hedef: 'cpu' | 'gpu'; uuid?: string; deger: number | null }) => put<CanliOlcum>('/api/admin/sunucu/guc', istek),
    kuyruk: () => get<KuyrukAyrintisi>('/api/admin/kuyruk'),
    sunucuModeller: () => get<RouterBilgisi[]>('/api/admin/sunucu/modeller'),
    sunucuModel: (kok: string, model: string, islem: 'yukle' | 'bosalt') =>
      post<{ ok: true; not?: string }>('/api/admin/sunucu/model', { kok, model, islem }),
    sunucuYenidenBaslat: (hedef: 'gateway' | 'motor', ad?: string) => post<{ ok: true }>('/api/admin/sunucu/yeniden-baslat', { hedef, ad }),
    sunucuGunluk: (dosya: string, satir = 200) =>
      get<{ dosya: string; satirlar: string[] }>(`/api/admin/sunucu/gunluk?dosya=${encodeURIComponent(dosya)}&satir=${satir}`),

    prompt: () => get<{ value: string; defaultValue: string }>('/api/admin/prompt'),
    setPrompt: (value: string) => put<{ ok: true }>('/api/admin/prompt', { value }),

    audit: (q: string) => get<AuditEntry[]>(`/api/admin/audit?limit=500&q=${encodeURIComponent(q)}`),
    system: () => get<SystemInfo>('/api/admin/system'),
    backupNow: () => post<BackupItem>('/api/admin/backup', {}),

    ragStatus: () => get<RagStatus>('/api/admin/rag/status'),
    setRagSettings: (queryInstruction: string) => put<RagStatus>('/api/admin/rag/settings', { queryInstruction }),
    createCollection: (input: CollectionInput) => post<Collection>('/api/admin/collections', input),
    updateCollection: (id: string, input: Partial<CollectionInput>) => patch<Collection>(`/api/admin/collections/${id}`, input),
    deleteCollection: (id: string) => del<{ ok: true }>(`/api/admin/collections/${id}`),
    reembed: (id: string) => post<{ ok: true }>(`/api/admin/collections/${id}/reembed`),
    documents: (collectionId: string) => get<DocumentInfo[]>(`/api/admin/collections/${collectionId}/documents`),
    deleteDocument: (id: number) => del<{ ok: true }>(`/api/admin/documents/${id}`),
    reindexDocument: (id: number) => post<DocumentInfo>(`/api/admin/documents/${id}/reindex`),
    documentChunks: (id: number, offset: number, limit: number) =>
      get<{ total: number; chunks: ChunkPreview[] }>(`/api/admin/documents/${id}/chunks?offset=${offset}&limit=${limit}`),
  },
};

export interface RagStatus {
  embedAvailable: boolean;
  rerankAvailable: boolean;
  lastEmbedError: string | null;
  queue: number;
  queryInstruction: string;
  defaultQueryInstruction: string;
}

export interface ChunkPreview {
  seq: number;
  heading: string;
  pageFrom: number | null;
  pageTo: number | null;
  text: string;
  embedModel: string | null;
}

/** Dokümanı ham gövde olarak yükler (sunucu türü dosya adından anlar). */
export async function uploadDocument(collectionId: string, file: File): Promise<DocumentInfo> {
  const h = headers(false);
  h['content-type'] = 'application/octet-stream';
  const res = await fetch(`/api/admin/collections/${encodeURIComponent(collectionId)}/documents?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: h,
    body: file,
    credentials: 'same-origin',
  });
  const data = (await res.json().catch(() => null)) as (DocumentInfo & { error?: string }) | null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Yükleme başarısız (HTTP ${res.status})`);
  return data!;
}

/**
 * Mesaj gönderir ve sunucunun SSE olaylarını sırayla `onEvent`'e iletir.
 * `signal` iptal edilirse bağlantı kapanır; sunucu yarım yanıtı "yarım kaldı" olarak kaydeder.
 */
export async function streamMessage(
  conversationId: string,
  content: string,
  profileId: ProfileId,
  collections: string[],
  onEvent: (ev: ChatStreamEvent) => void,
  signal: AbortSignal,
  /** Efor; `yuksek` ise Gateway profilin yüksek ayarlarını uygular (x-yonga-efor başlığı). */
  efor?: Efor,
  /** Elle seçilen model (sunucu adı); verilmezse efora göre. */
  model?: string | null,
  /** Ek kimlikleri; `yerineGec` verilirse o kullanıcı mesajı ve sonrası silinip yerine bu mesaj yazılır (düzenleme/yeniden üretme). */
  secenek: { ekler?: string[]; yerineGec?: number } = {},
): Promise<void> {
  const h = headers(true);
  if (efor) h['x-yonga-efor'] = efor;
  const res = await fetch(`${sohbetYolu(conversationId)}/messages`, {
    method: 'POST',
    headers: h,
    body: JSON.stringify({
      content,
      profileId,
      collections,
      ...(yerelSohbetMi(conversationId) ? { efor } : {}),
      ...(model ? { model } : {}),
      ...(secenek.ekler?.length ? { ekler: secenek.ekler } : {}),
      ...(secenek.yerineGec !== undefined ? { yerineGec: secenek.yerineGec } : {}),
    }),
    signal,
  });
  await readSse<ChatStreamEvent>(res, onEvent);
}

/** Görsel üretir (SSE: start, gorsel-ilerleme, gorsel, error, done). */
export async function streamGorsel(
  conversationId: string,
  istek: Partial<GorselIstegi> & { yerineGec?: number },
  onEvent: (ev: ChatStreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const res = await fetch(`/api/conversations/${conversationId}/gorsel`, {
    method: 'POST',
    headers: headers(true),
    body: JSON.stringify(istek),
    signal,
  });
  await readSse<ChatStreamEvent>(res, onEvent);
}

/** Sohbete eklenecek dosyayı yükler (görsel ya da belge; tür dosya adından ve içerikten anlaşılır). */
export function uploadEk(veri: Blob, ad: string, conversationId: string | null, signal?: AbortSignal): Promise<EkBilgisi> {
  return yukle(`/api/ekler?ad=${encodeURIComponent(ad)}${conversationId ? `&sohbet=${encodeURIComponent(conversationId)}` : ''}`, veri, signal);
}

async function yukle<T>(url: string, veri: Blob, signal?: AbortSignal): Promise<T> {
  const h = headers(false);
  h['content-type'] = 'application/octet-stream';
  const res = await fetch(url, {
    method: 'POST',
    headers: h,
    body: veri,
    credentials: 'same-origin',
    signal,
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Yükleme başarısız (HTTP ${res.status})`);
  return data!;
}

/** Sohbet ekinin ya da üretilen görselin kendisi. */
export async function ekIcerigi(id: string): Promise<Blob> {
  const res = await fetch(`/api/ekler/${id}`, { headers: headers(false), credentials: 'same-origin' });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(res.status, data?.error ?? `Dosya alınamadı (HTTP ${res.status})`);
  }
  return res.blob();
}

/** Metni Word (Markdown'dan) ya da Excel (CSV/Markdown tablosundan) dosyasına çevirip indirir. */
export async function donusturIndir(bicim: 'docx' | 'xlsx', icerik: string, ad: string, kaynak?: 'csv' | 'tsv' | 'markdown'): Promise<void> {
  const res = await fetch('/api/donustur', {
    method: 'POST',
    headers: headers(true),
    body: JSON.stringify({ bicim, icerik, ad, ...(kaynak ? { kaynak } : {}) }),
    credentials: 'same-origin',
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(res.status, data?.error ?? `Dönüştürülemedi (HTTP ${res.status})`);
  }
  dosyaIndir(await res.blob(), `${ad}.${bicim}`);
}

/** Tarayıcıda dosya indirir. */
export function dosyaIndir(veri: Blob, ad: string): void {
  const url = URL.createObjectURL(veri);
  const a = document.createElement('a');
  a.href = url;
  a.download = ad;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function readSse<T>(res: Response, onEvent: (ev: T) => void): Promise<void> {
  if (!res.ok || !res.body) {
    let msg = `İstek başarısız (HTTP ${res.status})`;
    let veri: Record<string, unknown> | null = null;
    try {
      veri = (await res.json()) as Record<string, unknown>;
      if (typeof veri.error === 'string') msg = veri.error;
    } catch {
      /* gövde JSON değil */
    }
    throw new ApiError(res.status, msg, veri);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let sep: number;
    while ((sep = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      for (const line of block.split('\n')) {
        if (!line.startsWith('data:')) continue;
        try {
          onEvent(JSON.parse(line.slice(5).trim()) as T);
        } catch {
          /* bozuk olay: atla */
        }
      }
    }
  }
}

// ---------------------------------------------------------------- yerel ajan (yonga ui)

const A = '/agent/api';

export const agentApi = {
  /** Bu bilgisayarda tutulan sohbetler. */
  sohbetler: () => get<ConversationSummary[]>(`${A}/sohbet`),
  /** Yeni yerel sohbet; `kopya` Gateway'deki sohbetin `once` kimlikli mesajdan önceki kısmıyla başlatır. */
  sohbetOlustur: (model: string | null, kopya?: string, once?: number) => post<Conversation>(`${A}/sohbet`, { model, kopya, once }),
  cliModelleri: () => get<{ ad: string; etiket: string }[]>(`${A}/cli/modeller`),
  cliListesi: () => get<CliListesi>(`${A}/cli`),
  cliKaydet: (ad: string, v: Record<string, unknown>) => put<CliListesi>(`${A}/cli/${encodeURIComponent(ad)}`, v),
  cliSil: (ad: string) => del<CliListesi>(`${A}/cli/${encodeURIComponent(ad)}`),
  cliYerelModeller: (ad: string) => get<string[]>(`${A}/cli/${encodeURIComponent(ad)}/modeller`),
  /** Açık kaynakların durumu; `taze` önbelleği atlar. */
  cliDurumlari: (ad?: string | null, taze = false) => get<CliDurumu[]>(`${A}/cli/durum?${new URLSearchParams({ ...(ad ? { ad } : {}), ...(taze ? { taze: '1' } : {}) })}`),
  /** Bırakılan ayar dosyasında bulunanlar; hiçbir şey kaydedilmez. */
  cliAyarOnizle: (dosyalar: CliAyarDosyasi[]) => post<CliOnizleme>(`${A}/cli/ice-aktar/onizle`, { dosyalar }),
  cliAyarEkle: (v: { dosyalar: CliAyarDosyasi[]; bicim: 'uyarla' | 'dosya'; secilen: string[]; anahtarlar: Record<string, string> }) =>
    post<CliListesi & { eklenen: string[]; notlar: string[] }>(`${A}/cli/ice-aktar`, v),
  cliDene: (ad: string, model: string | null) => post<CliDenemesi>(`${A}/cli/${encodeURIComponent(ad)}/dene`, { model }),
  /** Windows oturumuyla arka planda başlama (yalnızca kurulu kopyada). */
  baslangic: () => get<{ kurulu: boolean; acilista: boolean }>(`${A}/baslangic`),
  baslangicAyarla: (acilista: boolean) => put<{ kurulu: boolean; acilista: boolean }>(`${A}/baslangic`, { acilista }),
  /** Yerel ajan yoksa (arayüz Gateway'den açılmışsa) hata fırlatır. */
  async info(): Promise<AgentInfo> {
    const i = await get<AgentInfo | null>(`${A}/info`);
    if (!i || typeof i.version !== 'string') throw new ApiError(404, 'Yerel ajan yok');
    return i;
  },
  recent: () => get<RecentFolder[]>(`${A}/folders/recent`),
  forget: (path: string) => request<{ ok: true }>('DELETE', `${A}/folders/recent`, { path }),
  list: (path: string | null) => get<FolderListing>(`${A}/folders/list${path ? `?path=${encodeURIComponent(path)}` : ''}`),
  pick: (start: string | null) => post<{ path: string | null; problem?: string | null }>(`${A}/folders/pick`, { start }),
  check: (path: string) => post<{ ok: boolean; problem: string | null; path: string | null }>(`${A}/folders/check`, { path }),
  inspect: (path: string) => get<FolderInspection>(`${A}/folders/inspect?path=${encodeURIComponent(path)}`),
  initYongaMd: (path: string) => post<{ file: string; content: string }>(`${A}/folders/init`, { path }),

  sessions: () => get<AgentSessionInfo[]>(`${A}/sessions`),
  create: (root: string, mode: AgentMode) => post<AgentSessionInfo>(`${A}/sessions`, { root, mode }),
  state: (id: string) => get<AgentSessionState>(`${A}/sessions/${id}`),
  send: (id: string, text: string, ekler: string[] = []) => post<{ ok: true }>(`${A}/sessions/${id}/messages`, { text, ...(ekler.length ? { ekler } : {}) }),
  /** Mesaj eki: dosya bu bilgisayardaki yerel ajana yüklenir, mesajla birlikte proje klasörüne geçer. */
  ekYukle: (veri: Blob, ad: string, signal?: AbortSignal) => yukle<AgentEkYukleme>(`${A}/ekler?ad=${encodeURIComponent(ad)}`, veri, signal),
  ekSil: (id: string) => del<{ ok: true }>(`${A}/ekler/${id}`),
  async ekGorseli(id: string, yol: string): Promise<Blob> {
    const res = await fetch(`${A}/sessions/${id}/ek?yol=${encodeURIComponent(yol)}`, { headers: headers(false) });
    if (!res.ok) throw new ApiError(res.status, 'Görsel alınamadı');
    return res.blob();
  },
  /** @ önerileri: klasördeki dosya ve alt klasörler. */
  dosyaAra: (klasor: string, q: string) => get<DosyaOnerisi[]>(`${A}/dosyalar?klasor=${encodeURIComponent(klasor)}&q=${encodeURIComponent(q)}`),
  stop: (id: string) => post<{ ok: true }>(`${A}/sessions/${id}/stop`),
  setMode: (id: string, mode: AgentMode) => put<AgentSessionInfo>(`${A}/sessions/${id}/mode`, { mode }),
  answer: (id: string, reqId: string, decision: PermissionDecision, note?: string) =>
    post<{ ok: true }>(`${A}/sessions/${id}/permission`, { reqId, decision, note }),
  undo: (id: string, turn: number, force = false) => post<UndoResult>(`${A}/sessions/${id}/undo`, { turn, force }),
  remove: (id: string) => del<{ ok: true }>(`${A}/sessions/${id}`),
};

/** Oturum olay akışı. `since` sonrasındaki kalıcı olaylar, ardından canlı olaylar gelir. */
export async function streamAgentEvents(
  id: string,
  since: number,
  onEnvelope: (env: AgentEnvelope) => void,
  signal: AbortSignal,
  onOpen?: () => void,
): Promise<void> {
  const res = await fetch(`${A}/sessions/${id}/events?since=${since}`, { headers: headers(false), signal });
  if (res.ok) onOpen?.();
  await readSse<AgentEnvelope>(res, onEnvelope);
}
