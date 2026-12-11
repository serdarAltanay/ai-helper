// Ajanın "--json" çıktısının ayrıştırılması (P3 sözleşmesi): satır başına bir JSON olay; son satır özet:
//   {"tur":"ozet","basari","adim","token":{"istem","uretim"},"sureMs","degisenDosyalar","oturum","hata"?}
// Olay adları tam bilinmediği için araç hatası sayımı hoşgörülüdür: AgentEvent biçimi ({t:"tool_result", ok:false})
// ve "tur" alanlı biçimler ({tur:"arac_sonuc", hata:...}) birlikte desteklenir.

export interface AjanOzeti {
  basari: boolean;
  adim: number;
  token: { istem: number; uretim: number };
  sureMs: number;
  degisenDosyalar: string[];
  oturum: string;
  hata?: string;
}

export interface AjanCiktisi {
  olay: number;
  jsonOlmayan: number;
  aracCagrisi: number;
  aracHatasi: number;
  izinReddi: number;
  ozet: AjanOzeti | null;
  /** Ajanın bildirdiği hata mesajları (en fazla 10). */
  hatalar: string[];
}

export class AjanCiktiOkuyucu {
  readonly sonuc: AjanCiktisi = { olay: 0, jsonOlmayan: 0, aracCagrisi: 0, aracHatasi: 0, izinReddi: 0, ozet: null, hatalar: [] };

  satir(s: string): void {
    const t = s.trim();
    if (!t) return;
    if (!t.startsWith('{')) {
      this.sonuc.jsonOlmayan++;
      return;
    }
    let e: Record<string, unknown>;
    try {
      e = JSON.parse(t) as Record<string, unknown>;
    } catch {
      this.sonuc.jsonOlmayan++;
      return;
    }
    this.sonuc.olay++;
    const tur = String(e.tur ?? e.t ?? e.type ?? '');
    if (tur === 'ozet') {
      this.sonuc.ozet = ozetiDuzenle(e);
      return;
    }
    if (tur === 'tool_result' || /^arac[_-]?(sonuc|sonucu|bitti|bitis)$/.test(tur)) {
      this.sonuc.aracCagrisi++;
      const reddedildi = e.denied === true || e.reddedildi === true || e.izinReddi === true;
      if (reddedildi) this.sonuc.izinReddi++;
      else if (e.ok === false || e.basarili === false || (e.hata !== undefined && e.hata !== false && e.hata !== null)) this.sonuc.aracHatasi++;
      return;
    }
    if (tur === 'error' || tur === 'hata') {
      const m = String(e.message ?? e.mesaj ?? e.hata ?? '');
      if (m && this.sonuc.hatalar.length < 10) this.sonuc.hatalar.push(m.slice(0, 400));
    }
  }
}

function ozetiDuzenle(e: Record<string, unknown>): AjanOzeti {
  const tok = (e.token ?? {}) as Record<string, unknown>;
  return {
    basari: e.basari === true,
    adim: Number(e.adim ?? 0) || 0,
    token: { istem: Number(tok.istem ?? 0) || 0, uretim: Number(tok.uretim ?? 0) || 0 },
    sureMs: Number(e.sureMs ?? 0) || 0,
    degisenDosyalar: Array.isArray(e.degisenDosyalar) ? e.degisenDosyalar.map(String) : [],
    oturum: String(e.oturum ?? ''),
    ...(e.hata ? { hata: String(e.hata) } : {}),
  };
}

export function ajanCiktisiniAyristir(metin: string): AjanCiktisi {
  const o = new AjanCiktiOkuyucu();
  for (const s of metin.split(/\r?\n/)) o.satir(s);
  return o.sonuc;
}
