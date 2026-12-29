import type { Backend, BackendStatus, Efor, KuyrukSirasi, Profile, ProfileId, ProfilAyarlari, SecilebilirModel } from '@yonga/protocol';
import type { Db } from './db.ts';
import { tx } from './db.ts';
import { Kuyruk, type IstekKimligi, type Oncelik } from './kuyruk.ts';
import { DusunmeBekcisi, guardBody } from './akis.ts';
import { BaglamOnbellegi, detectVision, loadedModels, Onbellek, rootOf } from './baglam.ts';
import { parseAyarlar, prepareRequest, PROFIL_EFORU } from './profil.ts';

export interface BackendRow {
  id: number;
  name: string;
  base_url: string;
  model: string;
  api_key: string;
  enabled: number;
  max_concurrent: number;
  context_length: number | null;
  etiket: string;
}

const COLS = 'b.id, b.name, b.base_url, b.model, b.api_key, b.enabled, b.max_concurrent, b.context_length, b.etiket';

interface Health {
  status: BackendStatus;
  latencyMs: number | null;
  lastCheckedAt: string | null;
  lastError: string | null;
}

export class NoBackendError extends Error {
  readonly attempts: string[];
  /** İstemcinin ayırt edebilmesi için: zincir boş (model tanımlı değil) → yeniden denemek boşuna. */
  get code(): 'model_atanmamis' | 'model_yanit_yok' {
    return this.attempts.length === 0 ? 'model_atanmamis' : 'model_yanit_yok';
  }
  constructor(profileId: string, attempts: string[]) {
    super(
      attempts.length === 0
        ? `"${profileId}" profiline atanmış etkin bir model sunucusu yok. Yönetim panelinden zincire sunucu ekleyin.`
        : `"${profileId}" profilindeki hiçbir model sunucusu yanıt vermedi: ${attempts.join(' | ')}`,
    );
    this.attempts = attempts;
  }
}

export interface Upstream {
  backend: BackendRow;
  /** Gövdesi bekçiden geçer: zaman aşımları, düşünme bütçesi; okunup bitince kuyruk yeri bırakılır. */
  response: Response;
  /** Kuyruk yerini bırakır (birden çok çağrı zararsız). Gövde sonuna kadar okunursa ya da iptal edilirse kendiliğinden çağrılır. */
  release: () => void;
  /** Kuyrukta beklenen süre. */
  waitedMs: number;
}

export interface OpenOptions {
  /** Yalnızca bu model adındaki sunucular (embedding: kayıtlı vektörlerle aynı model). */
  model?: string;
  /** Kullanıcının seçtiği sunucu (x-yonga-model): önce o denenir, sonra profilin zinciri. */
  sunucu?: BackendRow;
  /** `x-yonga-efor: yuksek`: profilin yüksek ayarları uygulanır. */
  yuksek?: boolean;
  /** `x-yonga-oncelik: arka-plan`: kuyrukta etkileşimli isteklerin arkasına girer. */
  oncelik?: Oncelik;
  /** İstek kuyrukta beklemeye girince (ve neden değişince) çağrılır: web sohbeti kullanıcıya gösterir. */
  bekliyor?: (sebep: string, sira: KuyrukSirasi) => void;
  /** Kuyruk görünümleri için: isteği kim, ne için gönderdi. */
  kim?: IstekKimligi;
}

export function joinUrl(base: string, path: string): string {
  return base.replace(/\/+$/, '') + path;
}

export function headersFor(b: { api_key: string }): Record<string, string> {
  const h: Record<string, string> = { 'content-type': 'application/json' };
  if (b.api_key) h.authorization = `Bearer ${b.api_key}`;
  return h;
}

function describeError(err: unknown): string {
  const e = err as Error & { cause?: { code?: string; message?: string } };
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'zaman aşımı';
  return e?.cause?.code ?? e?.cause?.message ?? e?.message ?? String(err);
}

/** llama-server'ın görsel girdisi olmayan modele görsel gönderilince verdiği hata. */
export const GORSEL_DESTEKSIZ = /image input is not supported|mmproj|multimodal (?:is )?not (?:supported|enabled)|does not support (?:image|vision)/i;

const PROFILE_ORDER: ProfileId[] = ['sohbet', 'ajan', 'hizli', 'yuksek', 'derin', 'embedding', 'rerank'];
/** Model seçicide listelenen sunucular bu profillerin zincirinden gelir (embedding/rerank sunucuları seçilmez). */
export const SOHBET_PROFILLERI: ProfileId[] = ['hizli', 'sohbet', 'ajan', 'yuksek', 'derin'];
const EFOR_SIRASI: Efor[] = ['hizli', 'normal', 'yuksek', 'derin'];

/**
 * Model sunucularının kaydı, sağlık takibi ve yedekli (failover) yönlendirme.
 *
 * Yedeklilik modeli: her profil sıralı bir zincirdir [birincil, yedek, acil durum, ...].
 * İstek, sağlıklı görünen ilk sunucuya gider; bağlantı hatası, zaman aşımı veya 5xx alınırsa
 * aynı istek zincirdeki bir sonraki sunucuya aktarılır. Akış (stream) başladıktan sonra aktarım yapılmaz.
 * Aynı köke (ör. tek llama.cpp router'ı) giden sunucular tek kuyruktadır: sınır doluysa ya da başka bir model
 * çalışırken istenen model bellekte değilse istek bekler (kuyruk.ts).
 */
export class BackendRegistry {
  private readonly db: Db;
  private readonly upstreamTimeoutSec: number;
  private readonly idleTimeoutSec: number;
  private readonly health = new Map<number, Health>();
  private timer: NodeJS.Timeout | null = null;
  readonly kuyruk = new Kuyruk((hat) => this.yukluModeller(hat));
  readonly baglam = new BaglamOnbellegi();
  /** Görsel girdi desteği (mmproj); bilinmiyorsa null. */
  readonly gorsel = new Onbellek<boolean>((t) => detectVision(t));
  /** Düşünme bütçesi nedeniyle kesilen akış sayısı (yönetim/test için). */
  dusunmeKesilen = 0;

  constructor(db: Db, upstreamTimeoutSec: number, idleTimeoutSec = 300) {
    this.db = db;
    this.upstreamTimeoutSec = upstreamTimeoutSec;
    this.idleTimeoutSec = idleTimeoutSec;
  }

  // ------------------------------------------------------------ kayıt

  rows(): BackendRow[] {
    return this.db.prepare(`SELECT ${COLS} FROM backends b ORDER BY b.name`).all() as unknown as BackendRow[];
  }

  row(id: number): BackendRow | undefined {
    return this.db.prepare(`SELECT ${COLS} FROM backends b WHERE b.id = ?`).get(id) as unknown as BackendRow | undefined;
  }

  toDto(r: BackendRow): Backend {
    const h = this.health.get(r.id);
    const q = this.kuyruk.durum(r.id);
    return {
      id: r.id,
      name: r.name,
      baseUrl: r.base_url,
      model: r.model,
      hasApiKey: r.api_key !== '',
      enabled: r.enabled === 1,
      status: r.enabled ? (h?.status ?? 'unknown') : 'unknown',
      latencyMs: h?.latencyMs ?? null,
      lastCheckedAt: h?.lastCheckedAt ?? null,
      lastError: h?.lastError ?? null,
      maxConcurrent: r.max_concurrent,
      contextLength: r.context_length,
      detectedContextLength: this.baglam.cached(r),
      etiket: r.etiket,
      active: q.aktif,
      queued: q.bekleyen,
      queuedBackground: q.bekleyenArkaPlan,
      queueNote: q.not,
    };
  }

  list(): Backend[] {
    return this.rows().map((r) => this.toDto(r));
  }

  profiles(): Profile[] {
    const profiles = this.db.prepare('SELECT id, label, description, ayarlar FROM profiles').all() as unknown as (Omit<Profile, 'chain' | 'ayarlar'> & {
      ayarlar: string;
    })[];
    const chainRows = this.db.prepare('SELECT profile_id, backend_id FROM profile_chain ORDER BY profile_id, position').all() as {
      profile_id: string;
      backend_id: number;
    }[];
    const rank = (id: string) => {
      const i = PROFILE_ORDER.indexOf(id as ProfileId);
      return i < 0 ? PROFILE_ORDER.length : i;
    };
    return profiles
      .map((p) => ({ ...p, ayarlar: parseAyarlar(p.ayarlar), chain: chainRows.filter((c) => c.profile_id === p.id).map((c) => c.backend_id) }))
      .sort((a, b) => rank(a.id) - rank(b.id));
  }

  profileExists(id: string): id is ProfileId {
    return this.db.prepare('SELECT 1 FROM profiles WHERE id = ?').get(id) !== undefined;
  }

  settings(profileId: ProfileId): ProfilAyarlari {
    const row = this.db.prepare('SELECT ayarlar FROM profiles WHERE id = ?').get(profileId) as { ayarlar: string } | undefined;
    return parseAyarlar(row?.ayarlar);
  }

  setSettings(profileId: ProfileId, ayar: ProfilAyarlari): void {
    this.db.prepare('UPDATE profiles SET ayarlar = ? WHERE id = ?').run(JSON.stringify(ayar), profileId);
  }

  setChain(profileId: ProfileId, chain: number[]): void {
    tx(this.db, () => {
      this.db.prepare('DELETE FROM profile_chain WHERE profile_id = ?').run(profileId);
      const ins = this.db.prepare('INSERT INTO profile_chain (profile_id, backend_id, position) VALUES (?, ?, ?)');
      chain.forEach((id, i) => ins.run(profileId, id, i));
    });
  }

  /** Profil kullanılabilir mi (zincirde en az bir etkin ve düşmemiş sunucu var mı)? */
  isProfileAvailable(profileId: ProfileId): boolean {
    return this.candidates(profileId).some((b) => this.health.get(b.id)?.status !== 'down');
  }

  /** Zincir sırasına göre etkin sunucular; düşmüş görünenler en sona (son çare) alınır. */
  candidates(profileId: ProfileId): BackendRow[] {
    const rows = this.candidatesAll(profileId);
    const healthy = rows.filter((r) => this.health.get(r.id)?.status !== 'down');
    const down = rows.filter((r) => this.health.get(r.id)?.status === 'down');
    return [...healthy, ...down];
  }

  /**
   * Profilin bağlam uzunluğu: zincirdeki ilk erişilebilir sunucunun elle girilmiş değeri, yoksa llama-server'dan
   * okunan (önbellekli); alınamazsa null.
   */
  async contextLength(profileId: ProfileId): Promise<number | null> {
    const first = this.candidates(profileId).find((b) => this.health.get(b.id)?.status !== 'down');
    if (!first) return null;
    if (first.context_length && first.context_length > 0) return first.context_length;
    return this.baglam.get(first);
  }

  /**
   * Elle seçilebilen modeller: bir sohbet profilinin zincirindeki etkin sunucular. Bir sunucu bir efor profilinin
   * zincirinde ilk sıradaysa o eforun varsayılan modelidir (eforlar alanı).
   */
  secilebilirModeller(): SecilebilirModel[] {
    const profiles = this.profiles().filter((p) => SOHBET_PROFILLERI.includes(p.id));
    const out = new Map<number, SecilebilirModel>();
    for (const r of this.rows()) {
      if (!r.enabled || !profiles.some((p) => p.chain.includes(r.id))) continue;
      const eforlar = new Set<Efor>();
      for (const p of profiles) {
        const first = this.candidatesAll(p.id)[0];
        const e = PROFIL_EFORU[p.id];
        if (first?.id === r.id && e) eforlar.add(e);
      }
      out.set(r.id, {
        ad: r.name,
        etiket: r.etiket || r.name,
        eforlar: EFOR_SIRASI.filter((e) => eforlar.has(e)),
        durum: this.health.get(r.id)?.status ?? 'unknown',
        baglam: r.context_length && r.context_length > 0 ? r.context_length : this.baglam.cached(r),
        gorsel: this.gorsel.cached(r),
      });
      // Bir sonraki listede görsel bilgisi hazır olsun (istek atmayan önbellek okuması yukarıda).
      if (this.gorsel.cached(r) === null) void this.gorsel.get(r);
    }
    // Varsayılanı olan modeller efor sırasıyla, kalanlar adla
    const rank = (m: SecilebilirModel) => (m.eforlar.length ? EFOR_SIRASI.indexOf(m.eforlar[0]!) : EFOR_SIRASI.length);
    return [...out.values()].sort((a, b) => rank(a) - rank(b) || a.etiket.localeCompare(b.etiket, 'tr'));
  }

  /** Seçilen model: ada göre etkin ve bir sohbet profilinin zincirinde olan sunucu; yoksa null. */
  secilenSunucu(ad: string): BackendRow | null {
    if (!this.secilebilirModeller().some((m) => m.ad === ad)) return null;
    return this.rows().find((r) => r.name === ad) ?? null;
  }

  /** Zincir sırasıyla etkin sunucular (sağlığa bakmadan). */
  private candidatesAll(profileId: ProfileId): BackendRow[] {
    return this.db
      .prepare(
        `SELECT ${COLS}
           FROM profile_chain c JOIN backends b ON b.id = c.backend_id
          WHERE c.profile_id = ? AND b.enabled = 1
          ORDER BY c.position`,
      )
      .all(profileId) as unknown as BackendRow[];
  }

  /** Kuyruk için: kökteki router'ın bellekte tuttuğu modeller (router değilse null). */
  private yukluModeller(hat: string): Promise<Set<string> | null> {
    const r = this.rows().find((x) => x.enabled && rootOf(x.base_url) === hat);
    return loadedModels(hat, r?.api_key ?? '');
  }

  // ------------------------------------------------------------ sağlık

  private mark(id: number, status: BackendStatus, latencyMs: number | null, error: string | null): void {
    this.health.set(id, { status, latencyMs, lastCheckedAt: new Date().toISOString(), lastError: error });
  }

  forget(id: number): void {
    this.health.delete(id);
    this.baglam.forget(id);
    this.gorsel.forget(id);
  }

  /** Sunucunun bağlam uzunluğu: elle girilen, yoksa llama-server'dan okunan; bilinmiyorsa null. */
  async sunucuBaglami(b: BackendRow): Promise<number | null> {
    if (b.context_length && b.context_length > 0) return b.context_length;
    return this.baglam.get(b);
  }

  /**
   * Görsel içeren istek için sunucu seçimi: önce seçilen sunucu, sonra profilin zinciri, sonra elle seçilebilen
   * diğer sohbet modelleri. Görsel desteği kesin olan ilk sağlıklı sunucu; yoksa desteği bilinmeyen ilk sunucu
   * (denenir); hiçbiri yoksa null.
   */
  async gorselSunucusu(profileId: ProfileId, secilen: BackendRow | null): Promise<{ sunucu: BackendRow; kesin: boolean } | null> {
    const sira: BackendRow[] = [];
    const ekle = (r: BackendRow | null | undefined) => {
      if (r && r.enabled && !sira.some((x) => x.id === r.id)) sira.push(r);
    };
    ekle(secilen);
    for (const r of this.candidates(profileId)) ekle(r);
    const adlar = new Set(this.secilebilirModeller().map((m) => m.ad));
    for (const r of this.rows()) if (adlar.has(r.name)) ekle(r);
    const durumlar = await Promise.all(sira.map((r) => this.gorsel.get(r)));
    const saglikli = (r: BackendRow) => this.health.get(r.id)?.status !== 'down';
    const kesin = sira.find((r, i) => durumlar[i] === true && saglikli(r)) ?? sira.find((r, i) => durumlar[i] === true);
    if (kesin) return { sunucu: kesin, kesin: true };
    const belirsiz = sira.find((r, i) => durumlar[i] === null && saglikli(r));
    return belirsiz ? { sunucu: belirsiz, kesin: false } : null;
  }

  async check(b: BackendRow): Promise<Backend> {
    const t0 = performance.now();
    try {
      const res = await fetch(joinUrl(b.base_url, '/models'), { headers: headersFor(b), signal: AbortSignal.timeout(5000) });
      await res.body?.cancel();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.mark(b.id, 'up', Math.round(performance.now() - t0), null);
      if (!b.context_length) void this.baglam.get(b);
      if (this.gorsel.cached(b) === null) void this.gorsel.get(b);
    } catch (err) {
      this.mark(b.id, 'down', null, describeError(err));
    }
    return this.toDto(b);
  }

  async checkAll(): Promise<void> {
    await Promise.all(this.rows().filter((r) => r.enabled).map((r) => this.check(r)));
  }

  start(intervalSec: number): void {
    void this.checkAll();
    this.timer = setInterval(() => void this.checkAll(), intervalSec * 1000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // ------------------------------------------------------------ yönlendirme

  /**
   * İsteği profil zincirindeki ilk çalışan sunucuya iletir. Gövdeye profil ayarları (varsayılanlar, efor,
   * düşünme bütçesi) uygulanır. Dönen yanıtın gövdesi henüz okunmamıştır; çağıran taraf akıtır ve sonunda
   * `release()` çağırır (gövde sonuna kadar okunduysa gerek yok).
   */
  async open(
    profileId: ProfileId,
    path: '/chat/completions' | '/embeddings' | '/rerank',
    body: Record<string, unknown>,
    clientSignal: AbortSignal,
    opts: OpenOptions = {},
  ): Promise<Upstream> {
    const attempts: string[] = [];
    const prep = prepareRequest(this.settings(profileId), body, {
      yuksek: opts.yuksek === true,
      chat: path === '/chat/completions',
      varsayilanBaslikSn: this.upstreamTimeoutSec,
      varsayilanDurmaSn: this.idleTimeoutSec,
    });
    // Vektörler model başınadır: kayıtlı vektörlerle karşılaştırılacak sorgu vektörü AYNI modelden gelmelidir.
    let list = this.candidates(profileId).filter((b) => opts.model === undefined || b.model === opts.model);
    if (opts.sunucu) list = [opts.sunucu, ...list.filter((b) => b.id !== opts.sunucu!.id)];
    for (const b of list) {
      if (clientSignal.aborted) throw clientSignal.reason ?? new Error('istemci ayrıldı');
      const t0 = Date.now();
      const release = await this.kuyruk.acquire({
        hat: rootOf(b.base_url),
        sunucu: b.id,
        model: b.model,
        limit: b.max_concurrent,
        oncelik: opts.oncelik ?? 'etkilesimli',
        signal: clientSignal,
        bekliyor: opts.bekliyor,
        kim: opts.kim ?? { tur: path === '/chat/completions' ? 'api' : 'dokuman', istemciId: null, ip: null, ad: null },
        profil: profileId,
      });
      const waitedMs = Date.now() - t0;
      const ctrl = new AbortController();
      const headerTimer = setTimeout(() => ctrl.abort(new DOMException('zaman aşımı', 'TimeoutError')), prep.baslikMs);
      const started = Date.now();
      try {
        const response = await fetch(joinUrl(b.base_url, path), {
          method: 'POST',
          headers: headersFor(b),
          body: JSON.stringify({ ...prep.body, model: b.model }),
          signal: AbortSignal.any([clientSignal, ctrl.signal]),
        });
        // 5xx: sunucu sorunu. 404: model adı yanlış/yüklenmemiş. 429: aşırı yük. Hepsinde sıradakine geç.
        if (response.status >= 500 || response.status === 404 || response.status === 429) {
          clearTimeout(headerTimer);
          const text = (await response.text().catch(() => '')).slice(0, 200);
          release();
          attempts.push(`${b.name}: HTTP ${response.status} ${text}`.trim());
          // Görsel desteği olmayan modele görsel gitti: sunucu sağlam, yalnızca bu istek için uygun değil.
          const yetenek = GORSEL_DESTEKSIZ.test(text);
          if (yetenek) this.gorsel.set(b, false);
          if (response.status !== 429 && !yetenek) this.mark(b.id, 'down', null, `HTTP ${response.status}`);
          continue;
        }
        const akis = (response.headers.get('content-type') ?? '').includes('text/event-stream');
        // Akışta başlık hemen gelip istem sonra işlenebilir: başlık süresi ilk parçaya kadar geçerli kalır.
        clearTimeout(headerTimer);
        const kalan = Math.max(1, prep.baslikMs - (Date.now() - started));
        const bekci =
          akis && prep.butce !== null
            ? new DusunmeBekcisi(prep.butce, (id) => {
                this.dusunmeKesilen++;
                void this.endReasoning(b, id);
              })
            : null;
        if (!response.body) return { backend: b, response, release, waitedMs };
        const guarded = guardBody(response.body, {
          akis,
          ilkParcaMs: kalan,
          durmaMs: prep.durmaMs,
          iptal: (reason) => ctrl.abort(reason),
          izle: bekci ? (c) => bekci.feed(c) : undefined,
          bitti: release,
        });
        return {
          backend: b,
          response: new Response(guarded, { status: response.status, statusText: response.statusText, headers: response.headers }),
          release,
          waitedMs,
        };
      } catch (err) {
        clearTimeout(headerTimer);
        release();
        if (clientSignal.aborted) throw err;
        const msg = describeError(err);
        attempts.push(`${b.name}: ${msg}`);
        this.mark(b.id, 'down', null, msg);
      }
    }
    throw new NoBackendError(profileId, attempts);
  }

  /** llama.cpp: süren düşünmeyi bitirip yanıta geçirir. Desteklenmiyorsa (404/hata) sessizce vazgeçilir. */
  private async endReasoning(b: BackendRow, id: string): Promise<void> {
    try {
      const res = await fetch(joinUrl(b.base_url, '/chat/completions/control'), {
        method: 'POST',
        headers: headersFor(b),
        body: JSON.stringify({ id, action: 'reasoning_end', model: b.model }),
        signal: AbortSignal.timeout(5000),
      });
      await res.body?.cancel();
    } catch {
      /* desteklenmiyor ya da erişilemedi: düşünme kendi bitene kadar sürer */
    }
  }
}
