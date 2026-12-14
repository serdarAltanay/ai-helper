// Markdown raporları: tek koşu (alan/zorluk/görev tabloları) ve birden çok koşunun yan yana kıyası.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { GorevSonucu, KosuSonucu } from './gorev.ts';

const yuzde = (x: number) => `%${Math.round(x * 100)}`;
const ondalik = (x: number, b = 2) => x.toFixed(b);
const sure = (ms: number) => (ms < 1000 ? `${ms} ms` : ms < 120_000 ? `${(ms / 1000).toFixed(1)} sn` : `${(ms / 60_000).toFixed(1)} dk`);
const tok = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const usd = (x: number | null) => (x === null ? '—' : `$${x.toFixed(2)}`);
const hucre = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

function ortanca(a: number[]): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export interface Grup {
  ad: string;
  kosu: number;
  basari: number;
  puanOrt: number;
  sureOrtanca: number;
  tokenOrt: number;
  aracHatasi: number;
  korunanIhlal: number;
}

export function grupla(sonuclar: GorevSonucu[], anahtar: (s: GorevSonucu) => string): Grup[] {
  const m = new Map<string, GorevSonucu[]>();
  for (const s of sonuclar) {
    const k = anahtar(s);
    const a = m.get(k) ?? [];
    a.push(s);
    m.set(k, a);
  }
  return [...m.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'tr', { numeric: true }))
    .map(([ad, a]) => ({
      ad,
      kosu: a.length,
      basari: a.filter((s) => s.basari).length / a.length,
      puanOrt: a.reduce((x, s) => x + s.puan, 0) / a.length,
      sureOrtanca: ortanca(a.map((s) => s.sureMs)),
      tokenOrt: a.reduce((x, s) => x + s.token.istem + s.token.uretim, 0) / a.length,
      aracHatasi: a.reduce((x, s) => x + s.aracHatasi, 0),
      korunanIhlal: a.filter((s) => s.korunanIhlal.length).length,
    }));
}

function grupTablosu(baslik: string, gruplar: Grup[]): string {
  const satirlar = gruplar.map((g) => `| ${g.ad} | ${g.kosu} | ${yuzde(g.basari)} | ${ondalik(g.puanOrt)} | ${sure(g.sureOrtanca)} | ${tok(Math.round(g.tokenOrt))} | ${g.aracHatasi} | ${g.korunanIhlal} |`);
  return [`| ${baslik} | Koşu | Başarı | Ort. puan | Süre (ortanca) | Token (ort.) | Araç hatası | Korunan ihlali |`, '|---|---:|---:|---:|---:|---:|---:|---:|', ...satirlar].join('\n');
}

function uyariFarki(s: GorevSonucu): string {
  if (!s.kalite) return '—';
  const p = (k: 'derleyici' | 'cppcheck') => {
    const a = s.kalite!.ajan[k];
    const c = s.kalite!.cozum?.[k];
    if (!a) return null;
    const fark = c ? a.uyari - c.uyari : null;
    return `${k === 'derleyici' ? 'd' : 'c'}:${a.uyari}${fark === null ? '' : ` (${fark >= 0 ? '+' : ''}${fark})`}`;
  };
  return [p('derleyici'), p('cppcheck')].filter(Boolean).join(' ') || '—';
}

export function raporMarkdown(k: KosuSonucu): string {
  const s = k.sonuclar;
  const basari = s.filter((x) => x.basari).length;
  const puan = s.length ? s.reduce((a, x) => a + x.puan, 0) / s.length : 0;
  const istem = s.reduce((a, x) => a + x.token.istem, 0);
  const uretim = s.reduce((a, x) => a + x.token.uretim, 0);
  const out: string[] = [];
  out.push(`# Görev koşusu: ${k.hedef}`);
  out.push('');
  out.push(`- Tarih: ${k.tarih} · süre ${sure(k.sureMs)} · yonga-olcum ${k.surum}`);
  out.push(`- Hedef: \`${k.hedef}\` (${k.hedefTur})${k.model ? ` · model \`${k.model}\`` : ''} · efor: ${k.efor} · bağlam: ${tok(k.baglam)}`);
  out.push(`- Set: \`${k.set}\`${k.filtre.length ? ` · filtre: ${k.filtre.join(', ')}` : ''} · tekrar: ${k.tekrar} · paralel: ${k.paralel}`);
  out.push(`- Makine: ${k.makine.platform}, ${k.makine.cpu}, ${k.makine.ramGb} GB RAM, Node ${k.makine.node}${k.makine.guc ? ` · güç: ${k.makine.guc}` : ''}`);
  out.push(`- Araçlar: ${Object.entries(k.araclar).map(([a, v]) => `${a} ${/[\\/]/.test(v) ? '' : v}`.trim()).join(', ') || '—'}`);
  out.push('');
  out.push('## Özet');
  out.push('');
  out.push(`| Koşu | Başarı | Ort. kısmi puan | Toplam token (istem / üretim) | Araç hatası | Korunan ihlali | Maliyet |`);
  out.push('|---:|---:|---:|---|---:|---:|---:|');
  out.push(
    `| ${s.length} | ${basari}/${s.length} (${yuzde(s.length ? basari / s.length : 0)}) | ${ondalik(puan)} | ${tok(istem)} / ${tok(uretim)} | ${s.reduce((a, x) => a + x.aracHatasi, 0)} | ${s.filter((x) => x.korunanIhlal.length).length} | ${usd(k.maliyetUsd)} |`,
  );
  if (k.uyarilar.length) {
    out.push('');
    out.push('**Uyarılar**');
    out.push('');
    for (const u of k.uyarilar) out.push(`- ${u}`);
  }
  out.push('');
  out.push('## Alan bazında');
  out.push('');
  out.push(grupTablosu('Alan', grupla(s, (x) => x.alan)));
  out.push('');
  out.push('## Zorluk bazında');
  out.push('');
  out.push(grupTablosu('Zorluk', grupla(s, (x) => `z${x.zorluk}`)));
  out.push('');
  out.push('## Görevler');
  out.push('');
  out.push('Uyarı sütunu: `d` = derleyici (-Wall -Wextra), `c` = cppcheck; parantez içi başvuru çözümüne göre fark.');
  out.push('');
  out.push('| Görev | Alan | Z | Tür | Sonuç | Puan | Test | Süre | Adım | Token | Çağrı | Araç hatası | Uyarı | Korunan | Neden |');
  out.push('|---|---|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---|---|---|');
  for (const x of s) {
    out.push(
      `| ${x.id}${k.tekrar > 1 ? ` #${x.n}` : ''} | ${x.alan} | ${x.zorluk} | ${x.tur} | ${x.basari ? 'GEÇTİ' : 'KALDI'} | ${ondalik(x.puan)} | ${x.inceleme ? `F1 ${ondalik(x.inceleme.f1)}` : `${x.gecen}/${x.toplam}`} | ${sure(x.sureMs)}${x.zamanAsimi ? ' ⏱' : ''} | ${x.adim ?? '—'} | ${tok(x.token.istem + x.token.uretim)}${x.token.tahmini ? '~' : ''} | ${x.modelCagri || '—'} | ${x.aracHatasi} | ${uyariFarki(x)} | ${x.korunanIhlal.length ? hucre(x.korunanIhlal.join(', ')) : '—'} | ${hucre(x.basari ? '' : (x.neden ?? ''))} |`,
    );
  }
  out.push('');
  out.push('Ayrıntılar: `kayitlar/<görev>__<n>/` (ajan.jsonl, vekil.jsonl, adimlar.txt, fark.json).');
  out.push('');
  return out.join('\n');
}

// ---------------------------------------------------------------- karşılaştırma

/** Koşu dosyası ya da koşu klasörü (içindeki kosu.json). */
export function kosuOku(p: string): KosuSonucu {
  let f = p;
  try {
    if (statSync(p).isDirectory()) f = path.join(p, 'kosu.json');
  } catch {
    throw new Error(`Bulunamadı: ${p}`);
  }
  const j = JSON.parse(readFileSync(f, 'utf8')) as KosuSonucu;
  if (j.arac !== 'yonga-olcum gorev' || !Array.isArray(j.sonuclar)) throw new Error(`${f} bir görev koşusu dosyası değil`);
  return j;
}

export function karsilastirMarkdown(kosular: KosuSonucu[]): string {
  const adlar = kosular.map((k, i) => `${k.hedef}${kosular.filter((x) => x.hedef === k.hedef).length > 1 ? ` (${i + 1})` : ''}`);
  const out: string[] = [];
  out.push('# Koşu karşılaştırması');
  out.push('');
  kosular.forEach((k, i) => out.push(`${i + 1}. **${adlar[i]}** — ${k.tarih}, efor ${k.efor}, ${k.sonuclar.length} koşu, tekrar ${k.tekrar}`));
  out.push('');
  const bas = `| | ${adlar.join(' | ')} |`;
  const ayr = `|---|${adlar.map(() => '---:').join('|')}|`;
  const satir = (ad: string, f: (k: KosuSonucu) => string) => `| ${ad} | ${kosular.map(f).join(' | ')} |`;
  const oran = (k: KosuSonucu, flt: (s: GorevSonucu) => boolean = () => true) => {
    const a = k.sonuclar.filter(flt);
    if (!a.length) return '—';
    return `${yuzde(a.filter((s) => s.basari).length / a.length)} · ${ondalik(a.reduce((x, s) => x + s.puan, 0) / a.length)}`;
  };
  out.push('## Genel (başarı · ort. puan)');
  out.push('');
  out.push(bas, ayr);
  out.push(satir('Tümü', (k) => oran(k)));
  out.push(satir('Süre (ortanca)', (k) => sure(ortanca(k.sonuclar.map((s) => s.sureMs)))));
  out.push(satir('Token (toplam)', (k) => tok(k.sonuclar.reduce((a, s) => a + s.token.istem + s.token.uretim, 0))));
  out.push(satir('Araç hatası', (k) => String(k.sonuclar.reduce((a, s) => a + s.aracHatasi, 0))));
  out.push(satir('Korunan ihlali', (k) => String(k.sonuclar.filter((s) => s.korunanIhlal.length).length)));
  out.push(satir('Maliyet', (k) => usd(k.maliyetUsd)));
  out.push('');
  const alanlar = [...new Set(kosular.flatMap((k) => k.sonuclar.map((s) => s.alan)))].sort();
  out.push('## Alan bazında (başarı · ort. puan)');
  out.push('');
  out.push(bas, ayr);
  for (const a of alanlar) out.push(satir(a, (k) => oran(k, (s) => s.alan === a)));
  out.push('');
  out.push('## Zorluk bazında (başarı · ort. puan)');
  out.push('');
  out.push(bas, ayr);
  for (const z of [1, 2, 3]) out.push(satir(`z${z}`, (k) => oran(k, (s) => s.zorluk === z)));
  out.push('');
  const idler = [...new Set(kosular.flatMap((k) => k.sonuclar.map((s) => s.id)))].sort();
  out.push('## Görevler (ort. puan; ✓ = tüm tekrarlar geçti)');
  out.push('');
  out.push(bas, ayr);
  for (const id of idler)
    out.push(
      satir(id, (k) => {
        const a = k.sonuclar.filter((s) => s.id === id);
        if (!a.length) return '—';
        return `${a.every((s) => s.basari) ? '✓ ' : ''}${ondalik(a.reduce((x, s) => x + s.puan, 0) / a.length)}`;
      }),
    );
  out.push('');
  return out.join('\n');
}
