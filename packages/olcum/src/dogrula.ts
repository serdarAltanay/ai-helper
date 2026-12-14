// "dogrula-set": görevin kendisini sınar — başlangıç hali kontrollerden KALMALI, başvuru çözümü GEÇMELİ.
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { kullanilanAraclar, type AracSeti } from './araclar.ts';
import { icerigiKopyala } from './anlik.ts';
import { korunanMi, setYukle, type Gorev } from './gorevSet.ts';
import { kaliteOlc, type KaliteSonucu } from './kalite.ts';
import { calismayiPuanla, type CalismaPuani } from './puanla.ts';

export interface DogrulamaSonucu {
  id: string;
  durum: 'tamam' | 'bozuk' | 'atlandi' | 'gecersiz';
  baslangic?: { puan: number; basari: boolean; neden?: string };
  cozum?: { puan: number; basari: boolean; neden?: string; gecen: number; toplam: number };
  sorunlar: string[];
  /** Görevi bozmayan gözlemler (ör. başvuru çözümü derleyici uyarısı veriyor). */
  notlar: string[];
  sureMs: number;
}

function dosyalar(kok: string, rel = ''): string[] {
  const out: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(path.join(kok, rel));
  } catch {
    return out;
  }
  for (const n of names) {
    const r = rel ? `${rel}/${n}` : n;
    if (statSync(path.join(kok, r)).isDirectory()) out.push(...dosyalar(kok, r));
    else out.push(r);
  }
  return out;
}

/** Görevin istediği ama bulunamayan araçlar. */
export function eksikAraclar(g: Gorev, arac: AracSeti): string[] {
  const iste = new Set<string>(g.tanim.araclar);
  for (const a of g.tanim.adimlar) for (const x of kullanilanAraclar(a.komut)) iste.add(x);
  return [...iste].filter((x) => !arac.yollar[x]);
}

async function calistir(g: Gorev, arac: AracSeti, cozumlu: boolean, sakla: boolean, log?: (s: string) => void): Promise<CalismaPuani & { kalite?: KaliteSonucu }> {
  const tmp = mkdtempSync(path.join(os.tmpdir(), `yonga-olcum-dogrula-${cozumlu ? 'c' : 'b'}-`));
  try {
    icerigiKopyala(path.join(g.klasor, 'baslangic'), tmp);
    if (cozumlu) icerigiKopyala(path.join(g.klasor, 'cozum'), tmp);
    // Kalite ölçümü gizli testler kopyalanmadan önce (ajanın koşusundaki gibi).
    const kalite = cozumlu && g.tanim.kalite && g.tanim.tur !== 'incele' ? await kaliteOlc(tmp, g.tanim.dil, arac, g.tanim.kalite, g.tanim.korunan) : undefined;
    return { ...(await calismayiPuanla(g, tmp, arac)), ...(kalite ? { kalite } : {}) };
  } finally {
    if (sakla) log?.(`  çalışma klasörü: ${tmp}`);
    else rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
}

function adimOzeti(p: CalismaPuani): string {
  return p.adimlar.map((a) => `    - ${a.ad}: ${a.atlandi ?? (a.tamam ? 'tamam' : `çıkış ${a.cikis}${a.zamanAsimi ? ' (zaman aşımı)' : ''}`)}${a.gecen !== null ? ` · SONUC ${a.gecen}/${a.toplam}` : ''}\n${a.tamam ? '' : a.ciktiSonu.split('\n').slice(-15).map((l) => `        ${l}`).join('\n') + '\n'}`).join('');
}

export async function setiDogrula(
  set: string,
  filtre: string[],
  arac: AracSeti,
  o: { paralel?: number; ayrinti?: boolean; sakla?: boolean; log: (s: string) => void },
): Promise<DogrulamaSonucu[]> {
  const { gorevler, hatali } = setYukle(set, filtre);
  const sonuclar: DogrulamaSonucu[] = hatali.map((h) => ({ id: path.basename(h.klasor), durum: 'gecersiz' as const, sorunlar: h.hatalar, notlar: [], sureMs: 0 }));
  for (const s of sonuclar) o.log(`✗ ${s.id}: GEÇERSİZ — ${s.sorunlar.join('; ')}`);
  const isler = gorevler.map((g) => async (): Promise<DogrulamaSonucu> => {
    const t0 = Date.now();
    const sorunlar: string[] = [];
    const notlar: string[] = [];
    const eksik = eksikAraclar(g, arac);
    if (eksik.length) return { id: g.tanim.id, durum: 'atlandi', sorunlar: [`araç yok: ${eksik.join(', ')}`], notlar, sureMs: 0 };
    for (const f of dosyalar(path.join(g.klasor, 'cozum'))) if (korunanMi(f, g.tanim.korunan)) sorunlar.push(`çözüm korunan dosyaya dokunuyor: ${f}`);
    // Gizli testler korunan alanda olmalı: yoksa puanlamada ajanın kendi dosyasının üstüne yazılabilir.
    for (const f of dosyalar(path.join(g.klasor, 'gizli-testler'))) if (!korunanMi(f, g.tanim.korunan)) sorunlar.push(`gizli test korunan glob'ların dışında: ${f}`);
    const b = await calistir(g, arac, false, !!o.sakla, o.log);
    if (b.basari) sorunlar.push('başlangıç hali zaten geçiyor (görev bir şey ölçmüyor)');
    const c = await calistir(g, arac, true, !!o.sakla, o.log);
    if (!c.basari || c.puan < 1) sorunlar.push(`çözüm geçmiyor: ${c.neden ?? `puan ${c.puan.toFixed(2)}`}`);
    if (c.kalite?.derleyici && (c.kalite.derleyici.uyari || c.kalite.derleyici.hata)) notlar.push(`başvuru çözümü derleyici uyarısı veriyor (${c.kalite.derleyici.uyari} uyarı, ${c.kalite.derleyici.hata} hata) — uyarı farkı bu tabana göre ölçülür`);
    if (c.kalite?.cppcheck?.uyari) notlar.push(`başvuru çözümünde ${c.kalite.cppcheck.uyari} cppcheck bulgusu`);
    const s: DogrulamaSonucu = {
      id: g.tanim.id,
      durum: sorunlar.length ? 'bozuk' : 'tamam',
      baslangic: { puan: b.puan, basari: b.basari, ...(b.neden ? { neden: b.neden } : {}) },
      cozum: { puan: c.puan, basari: c.basari, gecen: c.gecen, toplam: c.toplam, ...(c.neden ? { neden: c.neden } : {}) },
      sorunlar,
      notlar,
      sureMs: Date.now() - t0,
    };
    o.log(
      `${s.durum === 'tamam' ? '✓' : '✗'} ${g.tanim.id}: başlangıç ${b.basari ? 'GEÇTİ (!)' : `kaldı (${b.puan.toFixed(2)})`}, çözüm ${c.basari ? `geçti (${c.gecen}/${c.toplam})` : `KALDI (${c.puan.toFixed(2)})`}  ${(s.sureMs / 1000).toFixed(1)} sn${sorunlar.length ? `\n  sorun: ${sorunlar.join('\n  sorun: ')}` : ''}${notlar.length ? `\n  not: ${notlar.join('\n  not: ')}` : ''}`,
    );
    if (o.ayrinti && sorunlar.length) o.log(`  başlangıç adımları:\n${adimOzeti(b)}  çözüm adımları:\n${adimOzeti(c)}`);
    return s;
  });
  let i = 0;
  const out: DogrulamaSonucu[] = new Array(isler.length);
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(o.paralel ?? 1, isler.length)) }, async () => {
      for (;;) {
        const k = i++;
        if (k >= isler.length) return;
        out[k] = await isler[k]!();
      }
    }),
  );
  for (const s of out) if (s.durum === 'atlandi') o.log(`- ${s.id}: ATLANDI — ${s.sorunlar.join('; ')}`);
  return [...sonuclar, ...out];
}
