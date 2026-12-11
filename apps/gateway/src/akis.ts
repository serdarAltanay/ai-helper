// Model sunucusundan gelen yanıt gövdesinin bekçisi:
//   - ilk parça zaman aşımı (başlık gelmiş ama llama-server istemi hâlâ işliyor olabilir),
//   - durma (idle) zaman aşımı: iki parça arası en uzun sessizlik,
//   - düşünme bütçesi: reasoning parçalarını sayar, sınır aşılınca sunucuya "reasoning_end" gönderir,
//   - gövde bitince / kesilince / iptal edilince kuyruk yerini bırakır.
// Gövde baytları olduğu gibi iletilir (OpenAI uyumlu uçta istemci aynı akışı görür).

export class UpstreamTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UpstreamTimeoutError';
  }
}

export interface BekciSecenekleri {
  /** Yanıt akış (text/event-stream) mı: zaman aşımları ve bütçe yalnızca akışta uygulanır. */
  akis: boolean;
  /** İlk parçaya kadar en uzun bekleme (ms); başlık zamanlayıcısının kalanı. 0 = yok. */
  ilkParcaMs: number;
  /** İki parça arası en uzun sessizlik (ms); 0 = sınırsız. */
  durmaMs: number;
  /** Zaman aşımında model isteğini iptal eder (fetch sinyali). */
  iptal: (reason: Error) => void;
  /** Akıştaki her bayt öbeği (düşünme bekçisi için). */
  izle?: (chunk: Uint8Array) => void;
  /** Gövde bitti, hata verdi ya da iptal edildi (bir kez çağrılır). */
  bitti: () => void;
}

export function guardBody(src: ReadableStream<Uint8Array>, o: BekciSecenekleri): ReadableStream<Uint8Array> {
  const reader = src.getReader();
  let ilk = true;
  let sebep: Error | null = null;
  let zamanlayici: NodeJS.Timeout | null = null;
  let tamam = false;
  const temizle = () => {
    if (zamanlayici) clearTimeout(zamanlayici);
    zamanlayici = null;
  };
  const bitir = () => {
    temizle();
    if (tamam) return;
    tamam = true;
    o.bitti();
  };
  const kur = (ms: number, mesaj: string) => {
    temizle();
    if (!o.akis || ms <= 0) return;
    zamanlayici = setTimeout(() => {
      sebep = new UpstreamTimeoutError(mesaj);
      o.iptal(sebep);
    }, ms);
  };
  const sn = (ms: number) => Math.round(ms / 1000);

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (ilk) kur(o.ilkParcaMs, `Model sunucusu ${sn(o.ilkParcaMs)} sn içinde ilk yanıtı göndermedi (başlık zaman aşımı).`);
      else kur(o.durmaMs, `Model sunucusu ${sn(o.durmaMs)} sn boyunca veri göndermedi (durma zaman aşımı); akış kesildi.`);
      try {
        const { value, done } = await reader.read();
        temizle();
        if (done) {
          bitir();
          controller.close();
          return;
        }
        ilk = false;
        if (o.izle) {
          try {
            o.izle(value);
          } catch {
            /* bekçi hatası akışı bozmasın */
          }
        }
        controller.enqueue(value);
      } catch (err) {
        bitir();
        controller.error(sebep ?? err);
      }
    },
    async cancel(reason) {
      bitir();
      await reader.cancel(reason).catch(() => {});
    },
  });
}

/**
 * Düşünme bütçesi bekçisi: OpenAI uyumlu SSE akışında `reasoning_content` / `reasoning` parçalarını sayar.
 * Token sayısı = max(parça sayısı, karakter / 4) (llama.cpp her parçada genelde bir token gönderir).
 * Sınır aşılınca `kes(id)` bir kez çağrılır; yanıt metni başladıysa sayım durur.
 */
export class DusunmeBekcisi {
  private readonly decoder = new TextDecoder();
  private tampon = '';
  private parca = 0;
  private karakter = 0;
  private id: string | null = null;
  private bitti = false;
  readonly butce: number;
  private readonly kes: (id: string, tahmin: number) => void;

  constructor(butce: number, kes: (id: string, tahmin: number) => void) {
    this.butce = butce;
    this.kes = kes;
  }

  /** Şimdiye kadarki düşünme token tahmini. */
  get tahmin(): number {
    return Math.max(this.parca, Math.ceil(this.karakter / 4));
  }

  feed(chunk: Uint8Array): void {
    if (this.bitti) return;
    this.tampon += this.decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = this.tampon.indexOf('\n')) >= 0) {
      const line = this.tampon.slice(0, nl).replace(/\r$/, '');
      this.tampon = this.tampon.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      let j: { id?: unknown; choices?: { delta?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown } }[] };
      try {
        j = JSON.parse(payload);
      } catch {
        continue;
      }
      if (typeof j.id === 'string' && j.id) this.id = j.id;
      const d = j.choices?.[0]?.delta;
      if (!d) continue;
      const r = typeof d.reasoning_content === 'string' ? d.reasoning_content : typeof d.reasoning === 'string' ? d.reasoning : '';
      if (r) {
        this.parca++;
        this.karakter += r.length;
        if (this.tahmin >= this.butce && this.id) {
          this.bitti = true;
          this.kes(this.id, this.tahmin);
          return;
        }
      }
      // Yanıt ya da araç çağrısı başladı: düşünme bitmiş.
      if ((typeof d.content === 'string' && d.content) || (d as { tool_calls?: unknown }).tool_calls) {
        this.bitti = true;
        return;
      }
    }
  }
}
