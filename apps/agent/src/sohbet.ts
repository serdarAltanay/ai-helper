// Bu bilgisayarda tutulan sohbetler: model kaynağı harici CLI olan sohbetler Gateway'e hiç gitmez.
//
// Kayıt: <ayar klasörü>\sohbetler\<kimlik>.json; kimlik "y-" ile başlar, arayüz uçları buna göre seçer
// (/api/conversations ↔ /agent/api/sohbet, aynı biçim). Gateway'deki bir sohbette CLI seçilirse konuşma buraya
// kopyalanıp burada sürer; asıl kayıt değişmez. Yerel sohbette sonradan sunucu modeli de seçilebilir (/v1 üzerinden).
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { ChatMessage, ChatStreamEvent, Conversation, ConversationSummary, Efor } from '@yonga/protocol';
import { cliKaynagi, cliMi, effortRoute, streamChat, streamCli, usableContext, type AgentConfig, type StreamPart } from '@yonga/core';

const SISTEM = `Sen deneyimli bir gömülü yazılım ve C/C++ uzmanısın. Mikrodenetleyiciler, RTOS'lar, sürücüler, HAL katmanları, register seviyesinde programlama, yazılım mimarisi ve teknik dokümantasyon üzerinde çalışan bir mühendise yardım ediyorsun.

İlkeler:
- Kullanıcı hangi dilde yazdıysa o dilde yanıt ver. Kodda ve tanımlayıcılarda projenin mevcut dilini ve stilini koru.
- Emin olmadığın register adlarını, adreslerini, bit alanlarını veya HAL/SDK fonksiyonlarını uydurma; doğrulanması gereken noktaları açıkça belirt.
- Gömülü kısıtları gözet: başlatma sonrası dinamik bellek, ISR içinden çağrılabilirlik, volatile ve bellek bariyerleri, yarış durumları, yığın bütçesi, zamanlama.
- Kısa ve net ol. Kod bloklarında dil etiketi kullan. Bu bir sohbettir: dosyalara erişimin yok, kullanıcının yazdıklarıyla çalış.`;

export interface YerelSohbet extends Conversation {
  /** Son kullanılan model (cli:… ya da sunucu adı); null = efora göre. */
  model: string | null;
}

export class SohbetHatasi extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const KIMLIK_RE = /^y-[0-9a-f]{16}$/;
const EFORLAR: Efor[] = ['hizli', 'normal', 'yuksek', 'derin'];
const eforMu = (v: unknown): v is Efor => EFORLAR.includes(v as Efor);
const baslik = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Yeni sohbet';
/** Kabaca token sayısı (kodda ve Türkçe metinde ~3 karakter/token). */
const token = (s: string) => Math.ceil(s.length / 3) + 8;

export class SohbetDeposu {
  private readonly dir: string;
  /** Yanıtı üretilen sohbetler: aynı anda ikinci istek alınmaz. */
  private readonly suren = new Set<string>();

  constructor(evDizini: string) {
    this.dir = path.join(evDizini, 'sohbetler');
  }

  get mesgul(): boolean {
    return this.suren.size > 0;
  }

  private dosya(id: string): string {
    if (!KIMLIK_RE.test(id)) throw new SohbetHatasi(404, 'Sohbet bulunamadı');
    return path.join(this.dir, `${id}.json`);
  }

  oku(id: string): YerelSohbet {
    try {
      return JSON.parse(readFileSync(this.dosya(id), 'utf8')) as YerelSohbet;
    } catch (err) {
      if (err instanceof SohbetHatasi) throw err;
      throw new SohbetHatasi(404, (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'Sohbet bulunamadı' : 'Sohbet kaydı okunamadı');
    }
  }

  private yaz(s: YerelSohbet): void {
    mkdirSync(this.dir, { recursive: true });
    const f = this.dosya(s.id);
    writeFileSync(`${f}.tmp`, JSON.stringify(s));
    renameSync(`${f}.tmp`, f);
  }

  private dosyalar(): string[] {
    try {
      return readdirSync(this.dir).filter((f) => f.endsWith('.json') && KIMLIK_RE.test(f.slice(0, -5)));
    } catch {
      return [];
    }
  }

  get sayi(): number {
    return this.dosyalar().length;
  }

  liste(): ConversationSummary[] {
    const out: ConversationSummary[] = [];
    for (const f of this.dosyalar()) {
      try {
        const { id, title, profileId, efor, createdAt, updatedAt } = this.oku(f.slice(0, -5));
        out.push({ id, title, profileId, efor, createdAt, updatedAt });
      } catch {
        /* bozuk kayıt listeyi düşürmez */
      }
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** Yeni sohbet; `kopya` verilirse Gateway'deki sohbetin (`once` kimlikli mesajdan önceki) metinleriyle başlar. */
  olustur(model: string | null, kopya: Conversation | null = null, once: number | null = null): YerelSohbet {
    const simdi = new Date().toISOString();
    const mesajlar: ChatMessage[] = [];
    for (const m of kopya?.messages ?? []) {
      if (once !== null && m.id === once) break;
      const ek = m.ekler?.length ? `\n\n[Ekler bu kopyaya alınmadı: ${m.ekler.map((e) => e.ad).join(', ')}]` : '';
      mesajlar.push({ ...m, id: mesajlar.length + 1, content: m.content + ek, sources: null, ekler: [], gorselIstegi: null });
    }
    const s: YerelSohbet = {
      id: `y-${randomBytes(8).toString('hex')}`,
      title: kopya?.title ?? 'Yeni sohbet',
      profileId: 'sohbet',
      efor: kopya?.efor ?? null,
      createdAt: simdi,
      updatedAt: simdi,
      messages: mesajlar,
      collections: [],
      model,
    } as YerelSohbet;
    this.yaz(s);
    return s;
  }

  adlandir(id: string, ad: string): ConversationSummary {
    const s = this.oku(id);
    s.title = baslik(ad);
    this.yaz(s);
    return s;
  }

  sil(id: string): void {
    if (this.suren.has(id)) throw new SohbetHatasi(409, 'Yanıt üretilirken sohbet silinemez.');
    rmSync(this.dosya(id), { force: true });
  }

  /** Mesajı siler; soruysa yanıtlarıyla birlikte. */
  mesajSil(id: string, mesaj: number): number[] {
    if (this.suren.has(id)) throw new SohbetHatasi(409, 'Yanıt üretilirken mesaj silinemez.');
    const s = this.oku(id);
    const i = s.messages.findIndex((m) => m.id === mesaj);
    if (i < 0) throw new SohbetHatasi(404, 'Mesaj bulunamadı');
    let son = i + 1;
    if (s.messages[i]!.role === 'user') while (son < s.messages.length && s.messages[son]!.role !== 'user') son++;
    const silinen = s.messages.splice(i, son - i).map((m) => m.id);
    this.yaz(s);
    return silinen;
  }

  /** Mesaj gönderir; olayları SSE olarak yazar. İstemci bağlantıyı kapatırsa CLI durdurulur, yarım yanıt saklanır. */
  async gonder(req: IncomingMessage, res: ServerResponse, id: string, govde: Record<string, unknown>, cfg: AgentConfig): Promise<void> {
    const metin = String(govde.content ?? '').trim();
    const model = typeof govde.model === 'string' && govde.model ? govde.model : null;
    if (!metin) throw new SohbetHatasi(400, 'Mesaj boş.');
    if (this.suren.has(id)) throw new SohbetHatasi(409, 'Bu sohbette bir yanıt zaten üretiliyor.');
    const s = this.oku(id);
    // Kaynak kapalıysa mesaj kaydedilmeden söylenir.
    const cli = cliMi(model) ? cliKaynagi(cfg.cliDir!, model) : null;
    if (typeof govde.yerineGec === 'number') {
      const i = s.messages.findIndex((m) => m.id === govde.yerineGec);
      if (i < 0) throw new SohbetHatasi(404, 'Mesaj bulunamadı');
      s.messages.splice(i);
    }
    const efor: Efor = eforMu(govde.efor) ? govde.efor : 'normal';
    const simdi = new Date().toISOString();
    const yeniKimlik = () => (s.messages.at(-1)?.id ?? 0) + 1;
    const mesaj = (role: 'user' | 'assistant', content: string): ChatMessage => ({
      id: yeniKimlik(),
      role,
      content,
      reasoning: null,
      backend: null,
      createdAt: new Date().toISOString(),
      incomplete: false,
      sources: null,
      ekler: [],
      gorselIstegi: null,
    });
    const soru = mesaj('user', metin);
    if (!s.messages.length && s.title === 'Yeni sohbet') s.title = baslik(metin);
    s.messages.push(soru);
    Object.assign(s, { model, efor, updatedAt: simdi });
    this.yaz(s);

    this.suren.add(id);
    const ac = new AbortController();
    const kapandi = () => ac.abort(new Error('İstemci bağlantıyı kapattı'));
    res.on('close', kapandi);
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    const yolla = (ev: ChatStreamEvent) => {
      if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(ev)}\n\n`);
    };
    // CLI ilk yanıtı uzun sürede verebilir: aradaki vekiller ve tarayıcı bağlantıyı canlı görsün.
    const nabiz = setInterval(() => !res.destroyed && res.write(': \n\n'), 15_000);

    let icerik = '';
    let dusunce = '';
    let kaynak: string | null = null;
    let yarim = false;
    try {
      const sinir = usableContext(cli?.kaynak.baglam ?? 32_768);
      let kalan = sinir * 0.8 - token(SISTEM);
      const gecmis: ChatMessage[] = [];
      for (const m of [...s.messages].reverse()) {
        kalan -= token(m.content);
        if (kalan < 0 && gecmis.length) break;
        if (m.content) gecmis.unshift(m);
      }
      if (gecmis.length < s.messages.filter((m) => m.content).length) yolla({ type: 'not', message: 'Sohbet uzun: modele yalnızca son mesajlar verildi.' });
      const messages = [{ role: 'system' as const, content: SISTEM }, ...gecmis.map((m) => ({ role: m.role, content: m.content }))];

      const route = effortRoute(efor, { normal: 'sohbet', hizli: 'hizli', yuksek: 'yuksek', derin: 'derin' });
      const akis: AsyncIterable<StreamPart> = cli
        ? streamCli({ ...cli, messages, dir: cfg.cliDir! }, ac.signal)
        : streamChat({ server: cfg.server, profile: route.profile, headers: { ...route.headers, ...cfg.extraHeaders, ...(model ? { 'x-yonga-model': model } : {}) } }, { messages }, ac.signal, { windowMs: 0 });
      for await (const p of akis) {
        if (p.type === 'backend') {
          kaynak = p.name ?? 'sunucu';
          yolla({ type: 'start', userMessageId: soru.id, backend: kaynak });
        } else if (p.type === 'delta') {
          icerik += p.text;
          yolla({ type: 'delta', text: p.text });
        } else if (p.type === 'reasoning') {
          dusunce += p.text;
          yolla({ type: 'reasoning', text: p.text });
        } else if (p.type === 'loop') {
          icerik = icerik.slice(0, p.keep);
          yarim = true;
          yolla({ type: 'error', message: 'Model aynı ifadeyi yinelemeye başladı; yanıt kesildi.' });
        } else if (p.type === 'finish' && p.reason === 'length') yarim = true;
      }
    } catch (err) {
      yarim = true;
      if (!ac.signal.aborted) yolla({ type: 'error', message: (err as Error).message });
    } finally {
      clearInterval(nabiz);
      this.suren.delete(id);
      res.off('close', kapandi);
    }
    const yanit = { ...mesaj('assistant', icerik), reasoning: dusunce || null, backend: kaynak, incomplete: yarim };
    if (icerik || dusunce) {
      try {
        // Yanıt sürerken sohbetin adı değişmiş olabilir.
        const guncel = this.oku(id);
        guncel.messages.push(yanit);
        guncel.updatedAt = new Date().toISOString();
        this.yaz(guncel);
        yolla({ type: 'done', messageId: yanit.id, title: guncel.title });
      } catch (err) {
        yolla({ type: 'error', message: `Yanıt kaydedilemedi: ${(err as Error).message}` });
      }
    }
    if (!res.destroyed) res.end();
  }
}
