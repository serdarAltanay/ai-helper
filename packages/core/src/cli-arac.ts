// Harici CLI'larla metin üzerinden konuşma: istem metni ve araç çağrılarının ayıklanması.
//
// CLI'lar (Claude Code, Codex, Gemini, Ollama …) dışarıdan araç tanımı almaz; tek girdileri bir istem metnidir. Bu
// yüzden konuşma tek metne dökülür, araçlar istemde JSON şemasıyla anlatılır ve model çağrıyı yanıtına bir blok olarak
// yazar:   <yonga_call>{"name": "read_file", "arguments": {"path": "src/main.c"}}</yonga_call>
// Blok burada ayıklanıp Gateway'den gelen araç çağrısıyla aynı biçime çevrilir; aracı yine Yonga çalıştırır (izin
// kuralları, geri alma ve klasör sınırı değişmez).
import type { ChatMessage, StreamPart, ToolSpec } from './model.ts';

/**
 * Qwen ailesi <tool_call> biçimiyle eğitilmiştir (Ollama'daki küçük modeller başka etiketi tutturamıyor); barındırılan
 * CLI'larda ise sunucu bu etiketi kendi aracı sanabildiği için ayrı etiket kullanılır. İkisi de her zaman tanınır.
 */
export type CagriEtiketi = 'tool_call' | 'yonga_call';

const SONUC_ETIKETI = '[ARAÇ SONUCU';
const SORU_ETIKETI = '[KULLANICI]';
const ROL_ETIKETI = /^\[AS[İI]STAN\]:?\s*/i;

function aracBolumu(tools: ToolSpec[], etiket: CagriEtiketi): string {
  return `# Araçları çağırma
Araçları, yanıtının içine şu biçimde bir blok yazarak çağırırsın:
<${etiket}>
{"name": <araç adı>, "arguments": <argümanların JSON nesnesi>}
</${etiket}>
- Blok içeriği tek bir geçerli JSON nesnesi olmalı: metin değerlerindeki satır sonları \\n, tırnaklar \\" biçiminde yazılır.
- Birden çok araç için blokları art arda yaz. Çağrıları yazdıktan sonra dur; sonuçlar bir sonraki iletide "${SONUC_ETIKETI} …]" başlığıyla gelir. Sonucu kendin uydurma.
- Dosya okuma, yazma ve komut çalıştırma yalnızca bu araçlarla yapılır; çalıştığın programın kendi araçlarını kullanma, onlar bu projeyi görmez.
- İş bittiyse ya da yalnızca yanıt vermen gerekiyorsa blok yazma, düz metinle yanıtla.

Kullanılabilir araçlar:
${tools.map((t) => JSON.stringify(t.function)).join('\n')}`;
}

const govde = (s: string | null | undefined) => (s ?? '').trim();

/** Konuşmayı tek istem metnine döker. */
export function cliIstemi(messages: ChatMessage[], tools: ToolSpec[] = [], etiket: CagriEtiketi = 'yonga_call'): string {
  const sistem = messages.filter((m) => m.role === 'system').map((m) => govde(m.content));
  const adlar = new Map<string, string>();
  const satirlar: string[] = [];
  for (const m of messages) {
    if (m.role === 'user') satirlar.push(`[KULLANICI]\n${govde(m.content)}`);
    else if (m.role === 'assistant') {
      const cagrilar = (m.tool_calls ?? []).map((c) => {
        adlar.set(c.id, c.function.name);
        let args: unknown;
        try {
          args = JSON.parse(c.function.arguments || '{}');
        } catch {
          args = c.function.arguments;
        }
        return `<${etiket}>\n${JSON.stringify({ name: c.function.name, arguments: args })}\n</${etiket}>`;
      });
      satirlar.push(`[ASİSTAN]\n${[govde(m.content), ...cagrilar].filter(Boolean).join('\n')}`);
    } else if (m.role === 'tool') satirlar.push(`${SONUC_ETIKETI} ${adlar.get(m.tool_call_id ?? '') ?? ''}]\n${govde(m.content)}`);
  }
  return [
    ...sistem,
    ...(tools.length ? [aracBolumu(tools, etiket)] : []),
    `# Konuşma\n${satirlar.join('\n\n')}`,
    `# Şimdi\nKonuşmanın sıradaki [ASİSTAN] yanıtını yaz. Yalnızca yanıtın kendisini yaz; başlık etiketi ekleme.`,
  ].join('\n\n');
}

// ---------------------------------------------------------------- ayıklama

type Parca = Extract<StreamPart, { type: 'delta' | 'reasoning' | 'tool' }>;

const ACILIS = ['<tool_call>', '<yonga_call>'];
/** Metnin sonunda, bir etiketin başı olabilecek kısım bir sonraki parçaya kadar tutulur. */
function tutulacak(s: string, etiketler: string[]): number {
  const enUzun = Math.max(...etiketler.map((e) => e.length)) - 1;
  for (let n = Math.min(enUzun, s.length); n > 0; n--) {
    const son = s.slice(-n);
    if (etiketler.some((e) => e.startsWith(son))) return n;
  }
  return 0;
}

interface Cagri {
  name: string;
  args: string;
}

function nesne(v: unknown): Cagri | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const name = o.name ?? o.ad ?? o.tool;
  if (typeof name !== 'string' || !name) return null;
  const a = o.arguments ?? o.argumanlar ?? o.args ?? o.parameters ?? o.input ?? {};
  return { name, args: typeof a === 'string' ? a : JSON.stringify(a) };
}

/** Blok içeriğini çağrıya çevirir. JSON bozuksa ad kurtarılır, ham argüman olduğu gibi verilir (ajan modele hatayı bildirir). */
export function cagriCoz(ham: string): Cagri & { bozuk: boolean } {
  const t = ham.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    const c = nesne(JSON.parse(t));
    if (c) return { ...c, bozuk: false };
  } catch {
    /* aşağıda kurtarılır */
  }
  const ad = /"(?:name|ad|tool)"\s*:\s*"([^"]+)"/.exec(t)?.[1] ?? 'bilinmeyen';
  const m = /"(?:arguments|argumanlar|args|parameters|input)"\s*:\s*/.exec(t);
  const args = m ? t.slice(m.index + m[0].length).replace(/\}\s*$/, '') : t;
  return { name: ad, args: args || '{', bozuk: true };
}

/**
 * Akan metni içerik, düşünme (<think>) ve araç çağrısı parçalarına ayırır. `araclar` boşsa (sohbet) çağrı aranmaz.
 * Küçük modeller etiketi atlayıp yalnızca JSON yazabildiği için, yanıt JSON'la başlıyorsa sonuna kadar tutulur ve
 * bilinen bir aracın çağrısıysa çağrı sayılır.
 */
export class AracAyiklayici {
  private readonly araclar: Set<string>;
  private buf = '';
  private kip: 'metin' | 'cagri' | 'dusunce' | 'tut' = 'metin';
  private kapanis = '';
  private basladi = false;
  private sayac = 0;
  /** Yayınlanan ya da ayıklanan son karakter: rol etiketi yalnızca satır başındaysa etikettir. */
  private son = '\n';
  /** Model konuşmanın devamını (araç sonucu, kullanıcı iletisi) uydurmaya başladı: gerisi atılır, CLI durdurulur. */
  kesildi = false;
  /** Akış bir çağrının ortasında bitti (JSON yarım). */
  yarim = false;

  constructor(araclar: string[] = []) {
    this.araclar = new Set(araclar);
  }

  get cagriSayisi(): number {
    return this.sayac;
  }

  private cagri(ham: string): Parca {
    const c = cagriCoz(ham);
    return { type: 'tool', index: this.sayac++, name: c.name, args: c.args };
  }

  private satirBasinda(e: string): number {
    for (let i = this.buf.indexOf(e); i >= 0; i = this.buf.indexOf(e, i + 1)) if ((i ? this.buf[i - 1] : this.son) === '\n') return i;
    return -1;
  }

  private metin(s: string): Parca[] {
    // Çağrıların arasındaki ve ardındaki boş satırlar yanıt metni değildir.
    if (!s || (this.sayac > 0 && !s.trim())) return [];
    return [{ type: 'delta', text: s }];
  }

  push(s: string): Parca[] {
    if (this.kesildi) return [];
    this.buf += s;
    const out: Parca[] = [];
    for (;;) {
      if (this.kip === 'metin') {
        if (!this.basladi) {
          const bas = this.buf.trimStart();
          if (!bas) return out;
          if ('<think>'.startsWith(bas.slice(0, 7)) && bas.length < 7) return out;
          // Küçük modeller istemdeki rol etiketini yanıta kopyalayabiliyor.
          if (bas[0] === '[') {
            if (bas.length < 12 && !bas.includes(']')) return out;
            const ayiklanmis = bas.replace(ROL_ETIKETI, '');
            if (ayiklanmis !== bas) {
              this.buf = ayiklanmis;
              continue;
            }
          }
          if (this.araclar.size && (bas[0] === '{' || bas.startsWith('```json') || '```json'.startsWith(bas))) {
            if (bas[0] !== '{' && bas.length < 7) return out;
            this.kip = 'tut';
            continue;
          }
          this.basladi = true;
          this.buf = bas;
          if (bas.startsWith('<think>')) {
            this.buf = bas.slice(7);
            this.kip = 'dusunce';
            continue;
          }
        }
        const etiketler = [SORU_ETIKETI, SONUC_ETIKETI, ...(this.araclar.size ? ACILIS : [])];
        const yerler = etiketler
          .map((e) => ({ e, i: e[0] === '[' ? this.satirBasinda(e) : this.buf.indexOf(e) }))
          .filter((x) => x.i >= 0);
        const ilk = yerler.sort((a, b) => a.i - b.i)[0];
        if (ilk) {
          out.push(...this.metin(this.buf.slice(0, ilk.i)));
          if (ilk.e[0] === '[') {
            this.kesildi = true;
            this.buf = '';
            return out;
          }
          this.son = '>';
          this.buf = this.buf.slice(ilk.i + ilk.e.length);
          this.kapanis = ilk.e.replace('<', '</');
          this.kip = 'cagri';
          continue;
        }
        const n = tutulacak(this.buf, etiketler);
        const v = this.buf.slice(0, this.buf.length - n);
        out.push(...this.metin(v));
        if (v) this.son = v.at(-1)!;
        this.buf = n ? this.buf.slice(-n) : '';
        return out;
      }
      if (this.kip === 'cagri') {
        const i = this.buf.indexOf(this.kapanis);
        if (i < 0) return out;
        out.push(this.cagri(this.buf.slice(0, i)));
        this.buf = this.buf.slice(i + this.kapanis.length);
        this.kip = 'metin';
        continue;
      }
      if (this.kip === 'dusunce') {
        const i = this.buf.indexOf('</think>');
        if (i >= 0) {
          if (i > 0) out.push({ type: 'reasoning', text: this.buf.slice(0, i) });
          this.buf = this.buf.slice(i + 8);
          this.kip = 'metin';
          this.basladi = false;
          continue;
        }
        const n = tutulacak(this.buf, ['</think>']);
        const v = this.buf.slice(0, this.buf.length - n);
        if (v) out.push({ type: 'reasoning', text: v });
        this.buf = n ? this.buf.slice(-n) : '';
        return out;
      }
      return out; // tut: akış sonuna kadar
    }
  }

  /** Akış bitti: tutulan metin yayınlanır, yarım çağrı değerlendirilir. */
  bitir(): Parca[] {
    if (this.kesildi) return [];
    const kalan = this.buf;
    this.buf = '';
    if (this.kip === 'cagri') {
      if (!kalan.trim()) return [];
      this.yarim = cagriCoz(kalan).bozuk;
      return [this.cagri(kalan)];
    }
    if (this.kip === 'dusunce') return kalan ? [{ type: 'reasoning', text: kalan }] : [];
    if (this.kip === 'tut') {
      const c = this.ciplakCagri(kalan);
      return c ? [{ type: 'tool', index: this.sayac++, name: c.name, args: c.args }] : this.metin(kalan);
    }
    return this.metin(this.basladi ? kalan : kalan.trimStart().replace(ROL_ETIKETI, ''));
  }

  /** Etiketsiz JSON: yalnızca bilinen bir araca aitse çağrıdır. */
  private ciplakCagri(s: string): Cagri | null {
    const t = s.trim();
    const adaylar = [/^```(?:json)?\s*([\s\S]*?)```/i.exec(t)?.[1], t].filter((x): x is string => !!x);
    for (const a of adaylar) {
      try {
        const c = nesne(JSON.parse(a.trim()));
        if (c && this.araclar.has(c.name)) return c;
      } catch {
        /* çağrı değil */
      }
    }
    return null;
  }
}
