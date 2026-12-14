// Görev komutlarındaki yer tutucuların ({clang}, {cppcheck} …) araç keşfiyle çözülmesi.
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { discoverTools } from '@yonga/embedded';
import { KABUK_ISLECLERI, komutBol } from './calistir.ts';

const WIN = process.platform === 'win32';

/** Görev biçimindeki yer tutucular (P5 sözleşmesi) + ölçüm düzeneğinin kendi ekleri ({node}, {ortak}). */
export const YER_TUTUCULAR = ['clang', 'clang++', 'cppcheck', 'qemu-system-arm', 'cmake', 'ninja', 'python', 'exe', 'node', 'ortak'] as const;

export interface AracSeti {
  /** Araç kimliği → çalıştırılabilir dosyanın tam yolu (bulunanlar). */
  yollar: Record<string, string>;
  /** Sürümler (biliniyorsa), rapora yazılır. */
  surumler: Record<string, string>;
  /** Komut çalıştırırken PATH'in önüne eklenecek klasörler. */
  pathOnu: string[];
}

/** Ajan ayar dosyası: YONGA_HOME, eski AJAN_HOME, ~/.yonga (yoksa ve eski ~/.ajan varsa o). */
function varsayilanAyar(): string {
  const env = process.env.YONGA_HOME ?? process.env.AJAN_HOME;
  const yeni = path.join(os.homedir(), '.yonga');
  const eski = path.join(os.homedir(), '.ajan');
  return path.join(env ?? (!existsSync(yeni) && existsSync(eski) ? eski : yeni), 'config.json');
}

/** Ajan ayar dosyasındaki "araclar" bölümü (yalnızca okunur). */
export function ajanAyariAraclari(ayarDosyasi?: string): Record<string, string> {
  const file = ayarDosyasi ?? varsayilanAyar();
  try {
    const j = JSON.parse(readFileSync(file, 'utf8')) as { araclar?: Record<string, unknown> };
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(j.araclar ?? {})) if (typeof v === 'string' && v) out[k] = v;
    return out;
  } catch {
    return {};
  }
}

/** Ajan ayar dosyasındaki Gateway adresi. */
export function ajanAyariSunucu(ayarDosyasi?: string): string | null {
  const file = ayarDosyasi ?? varsayilanAyar();
  try {
    const j = JSON.parse(readFileSync(file, 'utf8')) as { sunucu?: unknown };
    return typeof j.sunucu === 'string' && j.sunucu ? j.sunucu : null;
  } catch {
    return null;
  }
}

/** Kurulum paketiyle gelen araç klasörü (ajan ile aynı kural: YONGA_ARACLAR ya da depo kökündeki tools/). */
export function paketAracKlasorleri(): string[] {
  const d = process.env.YONGA_ARACLAR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'tools');
  return existsSync(d) ? [d] : [];
}

/** Araçları bulur. overrides: "--arac id=yol" bayrakları ve ajan ayarındaki "araclar". */
export async function araclariBul(overrides: Record<string, string> = {}, surumSor = true): Promise<AracSeti> {
  const tools = await discoverTools({ overrides, bundledDirs: paketAracKlasorleri(), noVersion: !surumSor });
  const yollar: Record<string, string> = {};
  const surumler: Record<string, string> = {};
  for (const t of tools) {
    yollar[t.id] = t.path;
    if (t.version) surumler[t.id] = t.version;
  }
  // clang++ ayrı keşfedilmez: clang ile aynı klasörde olmalı (sürümler karışmasın).
  if (overrides['clang++'] && existsSync(overrides['clang++'])) yollar['clang++'] = path.resolve(overrides['clang++']);
  else if (yollar.clang) {
    const p = path.join(path.dirname(yollar.clang), WIN ? 'clang++.exe' : 'clang++');
    if (existsSync(p)) yollar['clang++'] = p;
  }
  if (surumler.clang && yollar['clang++']) surumler['clang++'] = surumler.clang;
  // Python bulunamadıysa Windows "py" başlatıcısına gerçek yorumlayıcıyı sor (WindowsApps saplaması değil).
  if (!yollar.python && WIN) {
    const r = spawnSync('py', ['-3', '-c', 'import sys;print(sys.executable)'], { encoding: 'utf8', timeout: 8000, windowsHide: true });
    const p = (r.stdout ?? '').trim();
    if (r.status === 0 && p && existsSync(p) && !/[\\/]WindowsApps[\\/]/i.test(p)) yollar.python = p;
  }
  yollar.node = process.execPath;
  surumler.node = process.versions.node;
  const pathOnu: string[] = [];
  for (const p of Object.values(yollar)) {
    const d = path.dirname(p);
    if (!pathOnu.includes(d)) pathOnu.push(d);
  }
  return { yollar, surumler, pathOnu };
}

function tirnakla(p: string): string {
  if (!/[\s&()^%!;,'"]/.test(p)) return p;
  return WIN ? `"${p}"` : `'${p.replace(/'/g, `'\\''`)}'`;
}

export interface CozulmusKomut {
  komut: string;
  /** Komutun istediği ama bulunamayan araçlar. */
  eksik: string[];
}

/**
 * {clang} → "C:\...\clang.exe" gibi tam yol (gerekirse tırnaklı). {exe} → Windows'ta ".exe".
 * {ortak} → görev setinin _ortak klasörü (varsa). Bilinmeyen {..} dokunulmadan kalır.
 */
export function yerTutuculariCoz(komut: string, arac: AracSeti, ek: { ortak?: string } = {}): CozulmusKomut {
  const eksik: string[] = [];
  const re = /\{(clang\+\+|clang|cppcheck|qemu-system-arm|cmake|ninja|python|exe|node|ortak)\}/g;
  const out = komut.replace(re, (_m, ad: string) => {
    if (ad === 'exe') return WIN ? '.exe' : '';
    if (ad === 'ortak') {
      if (ek.ortak) return tirnakla(ek.ortak);
      if (!eksik.includes(ad)) eksik.push(ad);
      return '_ortak';
    }
    const p = arac.yollar[ad];
    if (!p) {
      if (!eksik.includes(ad)) eksik.push(ad);
      return ad;
    }
    return tirnakla(p);
  });
  return { komut: out, eksik };
}

export interface HazirKomut {
  /** Kabuksuz çalıştırılacak argv (olağan yol). */
  argv?: string[];
  /** Komut kabuk işleci içeriyorsa kabukla çalıştırılacak metin. */
  kabuk?: string;
  /** Rapor için okunur biçim. */
  gosterim: string;
  eksik: string[];
}

/**
 * Görev adımı komutunu çalıştırılabilir hale getirir: belirteçlere böl, yer tutucuları her belirtecin içinde
 * (tırnaksız tam yol olarak) çöz. Tırnak dışında tek başına kabuk işleci varsa kabuk kipine düşer.
 */
export function komutHazirla(komut: string, arac: AracSeti, ek: { ortak?: string } = {}): HazirKomut {
  const ham = komutBol(komut);
  // Tırnaklı "&&" gibi bağımsız değişkenler işleç sayılmasın diye yalnızca tırnaksız belirteçlere bakılır.
  const tirnaksiz = komut.replace(/"[^"]*"|'[^']*'/g, ' ').split(/\s+/);
  if (tirnaksiz.some((t) => KABUK_ISLECLERI.has(t))) {
    const r = yerTutuculariCoz(komut, arac, ek);
    return { kabuk: r.komut, gosterim: r.komut, eksik: r.eksik };
  }
  const eksik: string[] = [];
  // Belirteç içinde tırnaklama gerekmez: yol olduğu gibi yerleştirilir.
  const argv = ham.map((t) =>
    t.replace(/\{(clang\+\+|clang|cppcheck|qemu-system-arm|cmake|ninja|python|exe|node|ortak)\}/g, (_m, ad: string) => {
      if (ad === 'exe') return WIN ? '.exe' : '';
      const p = ad === 'ortak' ? ek.ortak : arac.yollar[ad];
      if (!p && !eksik.includes(ad)) eksik.push(ad);
      return p ?? (ad === 'ortak' ? '_ortak' : ad);
    }),
  );
  return { argv, gosterim: argv.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' '), eksik };
}

/** Komut metninde geçen yer tutucular (araç adları). */
export function kullanilanAraclar(komut: string): string[] {
  const out: string[] = [];
  for (const m of komut.matchAll(/\{(clang\+\+|clang|cppcheck|qemu-system-arm|cmake|ninja|python|node)\}/g)) if (!out.includes(m[1]!)) out.push(m[1]!);
  return out;
}

/** "--arac cppcheck=D:/x/cppcheck.exe" bayraklarını sözlüğe çevirir. */
export function aracBayraklari(liste: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of liste) {
    const i = s.indexOf('=');
    if (i <= 0) throw new Error(`--arac biçimi: <kimlik>=<yol> (verilen: ${s})`);
    out[s.slice(0, i).trim()] = s.slice(i + 1).trim();
  }
  return out;
}
