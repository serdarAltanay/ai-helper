// Kurulum klasörünün düzeni (sunucu ve istemci için aynı):
//
//   <kök>\
//     yonga.cmd, yonga-kurulum.cmd, yonga-sunucu.cmd   sürümden bağımsız başlatıcılar (aktif sürümü okur)
//     aktif                  etkin sürüm adı (tek satır)
//     surumler\<sürüm>\      paket içeriği: node\, app\, MANIFEST.json, MANIFEST.sig
//     guvenilir-anahtar.pem  güncellemelerin imzası bu anahtarla doğrulanır (ilk kurulumda paketten alınır)
//     kurulum.json           rol ve işlem geçmişi
//     araclar\               araç paketi (cppcheck, Arm GNU…; sürümlerden bağımsız)
//     sunucu\                yalnızca sunucu: gateway.config.json, veri\, gunluk\, denetleyici durumu
//
// Eski sürümler silinmez (son üçü tutulur); geri dönüş yalnızca "aktif" dosyasını değiştirir.
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { compareVersions, isValidVersion, PackageError, type ManifestFile } from './manifest.ts';

/** sunucu: Gateway + model motorları · istemci: ajan · tek: ikisi aynı bilgisayarda, aynı klasörde */
export type Role = 'sunucu' | 'istemci' | 'tek';
export const hasServer = (r: Role): boolean => r !== 'istemci';
export const hasClient = (r: Role): boolean => r !== 'sunucu';

export interface HistoryEntry {
  tarih: string;
  islem: 'kur' | 'guncelle' | 'geri-al' | 'araclar' | 'motor' | 'modeller' | 'bagimlilik';
  surum: string;
  /** bagimlilik: kurulan sistem bileşeni (vc-calisma-zamani, nvidia-surucu) */
  ad?: string;
  onceki?: string;
  /** Sunucu: güncelleme öncesi alınan veritabanı yedeği ve o andaki şema sürümü. */
  yedek?: string;
  dbSurumu?: number;
}

export interface InstallInfo {
  bicim: 1;
  rol: Role;
  kurulma: string;
  gecmis: HistoryEntry[];
}

export const TRUSTED_KEY = 'guvenilir-anahtar.pem';
export const KEEP_VERSIONS = 3;

function writeAtomic(file: string, data: string | Buffer): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

export class Install {
  readonly root: string;
  constructor(root: string) {
    this.root = root;
  }

  /** Çalışan kopyanın kurulum kökü (başlatıcı YONGA_KURULUM_KOKU ortam değişkenini ayarlar). */
  static current(): Install | null {
    const r = process.env.YONGA_KURULUM_KOKU;
    return r && existsSync(path.join(r, 'aktif')) ? new Install(r) : null;
  }

  static exists(root: string): boolean {
    return existsSync(path.join(root, 'aktif'));
  }

  get versionsDir(): string {
    return path.join(this.root, 'surumler');
  }
  get serverDir(): string {
    return path.join(this.root, 'sunucu');
  }
  get toolsDir(): string {
    return path.join(this.root, 'araclar');
  }
  /** Model motoru (llama.cpp) sürümleri: motor\<sürüm>\llama-server.exe, etkin olan motor\aktif dosyasında. */
  get engineRoot(): string {
    return path.join(this.root, 'motor');
  }
  /** Etkin motor klasörü; motor kurulu değilse null. */
  engineDir(): string | null {
    try {
      const v = readFileSync(path.join(this.engineRoot, 'aktif'), 'utf8').trim();
      return v && !/[\\/]|\.\./.test(v) ? path.join(this.engineRoot, v) : null;
    } catch {
      return null;
    }
  }
  /** Model dosyaları (GGUF) ve katalog. */
  get modelsDir(): string {
    return path.join(this.root, 'modeller');
  }
  versionDir(v: string): string {
    return path.join(this.versionsDir, v);
  }

  active(): string {
    const v = readFileSync(path.join(this.root, 'aktif'), 'utf8').trim();
    if (!isValidVersion(v)) throw new PackageError(`Kurulum bozuk: "aktif" dosyası geçersiz (${v}).`);
    return v;
  }

  setActive(v: string): void {
    if (!existsSync(path.join(this.versionDir(v), 'node', 'node.exe')) && !existsSync(path.join(this.versionDir(v), 'node', 'node'))) {
      throw new PackageError(`${v} sürümü kurulu değil.`);
    }
    writeAtomic(path.join(this.root, 'aktif'), v);
  }

  /** Kurulu sürümler, yeniden eskiye. */
  versions(): string[] {
    if (!existsSync(this.versionsDir)) return [];
    return readdirSync(this.versionsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && isValidVersion(e.name) && existsSync(path.join(this.versionsDir, e.name, 'MANIFEST.json')))
      .map((e) => e.name)
      .sort((a, b) => compareVersions(b, a));
  }

  trustedKey(): string {
    const f = path.join(this.root, TRUSTED_KEY);
    if (!existsSync(f)) throw new PackageError(`Güvenilen anahtar bulunamadı: ${f}`);
    return readFileSync(f, 'utf8');
  }

  info(): InstallInfo {
    const f = path.join(this.root, 'kurulum.json');
    try {
      return JSON.parse(readFileSync(f, 'utf8')) as InstallInfo;
    } catch {
      return { bicim: 1, rol: existsSync(this.serverDir) ? 'sunucu' : 'istemci', kurulma: '', gecmis: [] };
    }
  }

  saveInfo(info: InstallInfo): void {
    writeAtomic(path.join(this.root, 'kurulum.json'), JSON.stringify(info, null, 1) + '\n');
  }

  addHistory(e: Omit<HistoryEntry, 'tarih'>): void {
    const info = this.info();
    info.gecmis.push({ tarih: new Date().toISOString(), ...e });
    info.gecmis = info.gecmis.slice(-100);
    this.saveInfo(info);
  }

  /**
   * Eski sürümleri siler: etkin sürüm ve ondan önceki en yeni (keep-1) sürüm kalır.
   * Kullanımda olan (dosyası kilitli) sürüm silinemezse atlanır; sonraki temizlikte yeniden denenir.
   */
  prune(keep = KEEP_VERSIONS): { removed: string[]; skipped: string[] } {
    const active = this.active();
    const all = this.versions();
    const keepSet = new Set([active, ...all.filter((v) => v !== active).slice(0, keep - 1)]);
    const removed: string[] = [];
    const skipped: string[] = [];
    for (const v of all) {
      if (keepSet.has(v)) continue;
      try {
        rmSync(this.versionDir(v), { recursive: true, force: true, maxRetries: 2 });
        removed.push(v);
      } catch {
        skipped.push(v);
      }
    }
    // Yarım kalmış geçici klasörler
    if (existsSync(this.versionsDir)) {
      for (const e of readdirSync(this.versionsDir)) {
        if (e.includes('.yeni-')) {
          try {
            rmSync(path.join(this.versionsDir, e), { recursive: true, force: true });
          } catch {
            /* sonra */
          }
        }
      }
    }
    return { removed, skipped };
  }

  /** Sürümden bağımsız başlatıcıları yazar (içerik değişmediyse dokunmaz). */
  writeLaunchers(role: Role): string[] {
    const written: string[] = [];
    const files: Record<string, string> = {
      'yonga.cmd': launcher('yonga', 'Yonga komutu. Bu klasor PATH\'e eklenir.'),
      'yonga-kurulum.cmd': launcher('kurulum', 'Kurulum araci: durum, guncelle, geri-al, dogrula, hizmet-kur.'),
      'yonga-olcum.cmd': launcher('olcum', 'Olcum duzenegi: hiz, gorev, dogrula-set (bkz. docs\\MODEL-AYARI.md).'),
    };
    if (hasServer(role)) files['yonga-sunucu.cmd'] = launcher('kurulum denetleyici', 'Gateway (denetleyici ile). Zamanlanmis gorev bunu calistirir.');
    for (const [name, content] of Object.entries(files)) {
      const f = path.join(this.root, name);
      if (existsSync(f) && readFileSync(f, 'utf8') === content) continue;
      writeAtomic(f, content);
      written.push(name);
    }
    return written;
  }
}

/**
 * .cmd başlatıcı.
 * - Node satırı aynı satırda "& call exit /b %%ERRORLEVEL%%" ile biter. cmd.exe toplu iş dosyasını satır satır
 *   okur; güncelleme sırasında dosya değişse bile çalışan kopya dosyayı yeniden okumaz.
 * - Yalnızca "& exit /b" ya da "& goto :eof" yazılırsa cmd.exe'nin çıkış kodu 0 olur (denendi); "call" ile
 *   ERRORLEVEL çalışma anında açılır ve Node'un çıkış kodu çağırana aynen geçer.
 * - İçerik yalnızca ASCII'dir (kod sayfası sorunları olmasın).
 */
function launcher(target: string, comment: string): string {
  const text = [
    '@echo off',
    `rem ${comment}`,
    'setlocal',
    'set "YONGA_KOK=%~dp0"',
    'set /p YONGA_SURUM=<"%YONGA_KOK%aktif"',
    'set "YONGA_NODE=%YONGA_KOK%surumler\\%YONGA_SURUM%\\node\\node.exe"',
    `if not exist "%YONGA_NODE%" (echo Yonga kurulumu bozuk: "%YONGA_KOK%surumler\\%YONGA_SURUM%" bulunamadi. 1>&2 & exit /b 1)`,
    `"%YONGA_NODE%" --disable-warning=ExperimentalWarning "%YONGA_KOK%surumler\\%YONGA_SURUM%\\app\\baslat.mjs" ${target} %* & call exit /b %%ERRORLEVEL%%`,
    '',
  ].join('\r\n');
  if (!/^[\x20-\x7e\r\n]*$/.test(text)) throw new Error('Başlatıcı yalnızca ASCII içermeli.');
  return text;
}

/**
 * Dosyayı kopyalarken özetini de hesaplar; özet tutmazsa hedefi siler ve hata verir.
 * Kaynak bir akış (HTTP yanıtı) ya da dosya yolu olabilir.
 */
export async function copyVerified(src: string | NodeJS.ReadableStream, dest: string, expected: ManifestFile, rel: string): Promise<void> {
  mkdirSync(path.dirname(dest), { recursive: true });
  const h = createHash('sha256');
  let size = 0;
  const tap = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      h.update(chunk);
      size += chunk.length;
      cb(null, chunk);
    },
  });
  const input = typeof src === 'string' ? createReadStream(src) : src;
  await pipeline(input, tap, createWriteStream(dest));
  const sum = h.digest('hex');
  if (size !== expected.boyut || sum !== expected.sha256) {
    rmSync(dest, { force: true });
    throw new PackageError(`Dosya doğrulanamadı (özet tutmuyor): ${rel}`);
  }
}

export function copyFileAtomic(src: string, dest: string): void {
  const tmp = `${dest}.${process.pid}.tmp`;
  copyFileSync(src, tmp);
  renameSync(tmp, dest);
}
