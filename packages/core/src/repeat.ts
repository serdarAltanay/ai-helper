// Tekrar döngüsü algılayıcı. Küçük modeller (ör. 9B) bazen aynı ifadeyi durmadan yinelemeye başlar
// ("`tests[i]` yerine `tests[i]` yerine …"); akış üretim sınırına (max_tokens) kadar dakikalarca sürer ve hiçbir
// işe yaramaz. Bu sınıf akan metnin sonunun periyodik olup olmadığına bakar: son birkaç bin karakter aynı parçanın
// art arda tekrarından oluşuyorsa döngü sayılır.
//
// Yöntem: her `every` karakterde bir, metnin son `needle` karakteri bir önceki geçtiği yerde aranır; aradaki uzaklık
// aday periyottur (p). Sondan geriye doğru s[i] === s[i - p] sürdükçe periyodik bölge uzar. Bölge en az `minRegion`
// karakter ve en az `minRepeats` tekrar ise döngüdür. Kısa ayraçlar ("-----"), birkaç satırlık benzer kod ya da küçük
// tablolar bu eşiğe ulaşmaz. Araç çağrısı argümanları (sıfırla dolu tablolar vb. meşru olabilir) burada denetlenmez.

export interface RepeatOptions {
  /** Kaç yeni karakterde bir denetlenir. */
  every: number;
  /** Bellekte tutulan son metin (karakter); bölge en çok bu kadar olabilir. */
  window: number;
  /** Döngü sayılması için periyodik bölgenin en kısa uzunluğu (karakter). */
  minRegion: number;
  /** Döngü sayılması için en az tekrar sayısı (uzun periyotlu paragraf döngüleri için). */
  minRepeats: number;
  /** Aranan son parçanın uzunluğu. */
  needle: number;
}

export const DEFAULT_REPEAT: RepeatOptions = { every: 200, window: 8000, minRegion: 1500, minRepeats: 4, needle: 64 };

export interface RepeatHit {
  /** Tekrar eden parçanın uzunluğu (karakter). */
  period: number;
  /** Periyodik bölgenin uzunluğu (karakter). */
  length: number;
  /** Yaklaşık tekrar sayısı. */
  repeats: number;
  /** Metnin başından itibaren döngüden önceki kısım + bir tekrar: buradan sonrası atılabilir. */
  keep: number;
  /** Tekrar eden parça (kayıt ve mesaj için, kısaltılmış). */
  sample: string;
}

export class RepeatDetector {
  private readonly o: RepeatOptions;
  private text = '';
  /** `text`'in ilk karakterinin tüm akıştaki konumu. */
  private offset = 0;
  private since = 0;

  constructor(opts: Partial<RepeatOptions> = {}) {
    this.o = { ...DEFAULT_REPEAT, ...opts };
  }

  /** Akıştan gelen parçayı ekler; döngü bulunduysa ayrıntısını döndürür. */
  push(chunk: string): RepeatHit | null {
    if (!chunk) return null;
    this.text += chunk;
    this.since += chunk.length;
    if (this.text.length > this.o.window * 2) {
      const drop = this.text.length - this.o.window;
      this.text = this.text.slice(drop);
      this.offset += drop;
    }
    if (this.since < this.o.every) return null;
    this.since = 0;
    return this.check();
  }

  private check(): RepeatHit | null {
    const s = this.text;
    const n = s.length;
    const k = this.o.needle;
    if (n < this.o.minRegion || n <= k) return null;
    const needle = s.slice(n - k);
    const j = s.lastIndexOf(needle, n - k - 1);
    if (j < 0) return null;
    const p = n - k - j;
    // Sondan geriye: s[i] === s[i - p] sürdükçe son (run + p) karakterin periyodu p'dir.
    const floor = Math.max(0, n - this.o.window);
    let i = n - 1;
    while (i - p >= floor && s.charCodeAt(i) === s.charCodeAt(i - p)) i--;
    const length = n - 1 - i + p;
    const repeats = length / p;
    if (length < this.o.minRegion || repeats < this.o.minRepeats) return null;
    const start = n - length;
    const unit = s.slice(n - p);
    return {
      period: p,
      length,
      repeats: Math.floor(repeats),
      keep: this.offset + start + p,
      sample: unit.length > 80 ? `${unit.slice(0, 77)}…` : unit,
    };
  }
}
