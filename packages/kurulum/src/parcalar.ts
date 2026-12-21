// Depodaki büyük dosyalar (vendor/): GitHub dosya başına 100 MB'tan büyüğünü kabul etmez. Bu sınırı aşan (ve 50 MB
// uyarısını almamak için PARCA_BOYUTU'ndan büyük) dosyalar vendor/parcalar/<yol>.001, .002 … olarak bölünür.
// kur.bat önce birlestir.cmd ile Node'suz birleştirir (node.exe de parçalı olabilir), sonra kur.ts SHA-256 ile doğrular.
// Bağımlılık yok (yalnızca Node).
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export const PARCA_BOYUTU = 45 * 1024 * 1024;
export const PARCA_KLASORU = 'parcalar';
export const LISTE_DOSYASI = 'liste.json';
export const BIRLESTIR_CMD = 'birlestir.cmd';
/** npm önbelleğinin arşivi (vendor/ altında). Önbellek dosya adları 124 karakterlik özetlerdir; klasör olarak depoya
 * konsa uzun bir klon yolunda Windows'un 260 karakter sınırını aşar (git ve Explorer kopyalayamaz). Arşiv kurulumda
 * geçici bir klasöre Node ile açılır. */
export const NPM_ARSIVI = 'npm.tar';

interface TarModulu {
  c(o: { file: string; cwd: string; sync: true; portable?: boolean }, dosyalar: string[]): void;
  x(o: { file: string; cwd: string; sync: true }): void;
}

/** Depodaki Node'un npm'iyle gelen tar modülü (node-tar; ek bağımlılık yok). */
export function npmTar(vendorKok: string): TarModulu {
  return createRequire(path.join(vendorKok, 'node', 'node_modules', 'npm', 'package.json'))('tar') as TarModulu;
}

export interface BuyukDosya {
  /** vendor/ klasörüne göre yol, '/' ile */
  yol: string;
  boyut: number;
  sha256: string;
  parca: number;
}

export interface ParcaListesi {
  bicim: 1;
  parcaBoyutu: number;
  dosyalar: BuyukDosya[];
}

export const parcaYolu = (yol: string, i: number): string => `${yol}.${String(i + 1).padStart(3, '0')}`;

export function dosyaOzeti(file: string): string {
  const h = createHash('sha256');
  const fd = openSync(file, 'r');
  const buf = Buffer.allocUnsafe(8 * 1024 * 1024);
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      h.update(n === buf.length ? buf : buf.subarray(0, n));
    }
  } finally {
    closeSync(fd);
  }
  return h.digest('hex');
}

/** kok altındaki, sinir'dan büyük dosyalar (vendor'a göre '/' yollu); atla: üst düzey klasör adları */
export function buyukDosyalar(kok: string, sinir = PARCA_BOYUTU, atla: string[] = [PARCA_KLASORU]): string[] {
  const out: string[] = [];
  const gez = (dir: string, rel: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (!rel && atla.includes(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) gez(p, r);
      else if (e.isFile() && statSync(p).size > sinir) out.push(r);
    }
  };
  gez(kok, '');
  return out.sort();
}

/**
 * kok/yol dosyasını kok/parcalar/yol.NNN parçalarına böler; parça listesi kaydını döndürür. src: dosya başka bir
 * yerdeyse (ör. depoya konan modeller: kaynak klasörden doğrudan bölünür, depoya bütün hâli kopyalanmaz).
 */
export function bol(kok: string, yol: string, parcaBoyutu = PARCA_BOYUTU, src = path.join(kok, ...yol.split('/'))): BuyukDosya {
  const boyut = statSync(src).size;
  const parca = Math.ceil(boyut / parcaBoyutu);
  const hedefDir = path.dirname(path.join(kok, PARCA_KLASORU, ...yol.split('/')));
  mkdirSync(hedefDir, { recursive: true });
  const fd = openSync(src, 'r');
  const buf = Buffer.allocUnsafe(parcaBoyutu);
  try {
    for (let i = 0; i < parca; i++) {
      const n = readSync(fd, buf, 0, parcaBoyutu, i * parcaBoyutu);
      writeFileSync(path.join(kok, PARCA_KLASORU, ...parcaYolu(yol, i).split('/')), buf.subarray(0, n));
    }
  } finally {
    closeSync(fd);
  }
  return { yol, boyut, sha256: dosyaOzeti(src), parca };
}

/**
 * Node ile birleştirme (birlestir.cmd'nin yaptığının aynısı; depodaki modeller, testler ve onarım için). Önce geçici
 * dosyaya yazılır, sonra yerine konur: yarıda kesilen birleştirme bütün görünmez, eski dosyanın başka bir yerdeki sabit
 * bağlantısı (ör. dist\teslim'deki model paketi) da değişmez. hedef: varsayılan kok/yol.
 */
export function birlestir(kok: string, d: BuyukDosya, hedef = path.join(kok, ...d.yol.split('/'))): void {
  mkdirSync(path.dirname(hedef), { recursive: true });
  const gecici = `${hedef}.birlesiyor`;
  const fd = openSync(gecici, 'w');
  try {
    for (let i = 0; i < d.parca; i++) writeSync(fd, readFileSync(path.join(kok, PARCA_KLASORU, ...parcaYolu(d.yol, i).split('/'))));
  } catch (e) {
    closeSync(fd);
    rmSync(gecici, { force: true });
    throw e;
  }
  closeSync(fd);
  renameSync(gecici, hedef);
}

/**
 * Eksik ya da boyutu tutmayan dosyaları parçalardan birleştirir (boyutu doğru olana dokunmaz; birlestir.cmd gibi).
 * hedefKok: birleştirilen dosyaların kökü (varsayılan kok). Birleştirilenlerin yolları döner.
 */
export function eksikleriBirlestir(kok: string, liste = listeOku(kok), hedefKok = kok): string[] {
  const out: string[] = [];
  for (const d of liste.dosyalar) {
    const f = path.join(hedefKok, ...d.yol.split('/'));
    if (existsSync(f) && statSync(f).size === d.boyut) continue;
    birlestir(kok, d, f);
    out.push(d.yol);
  }
  return out;
}

/**
 * Node'suz birleştirme betiği (cmd.exe, copy /b). Boyutu tutan dosya atlanır; yarım kalmış (boyutu tutmayan) dosya
 * yeniden birleştirilir. Yalnızca ASCII: cmd.exe satırları kod sayfasıyla okur.
 */
export function birlestirCmd(liste: ParcaListesi): string {
  const win = (p: string) => p.split('/').join('\\');
  const satirlar = [
    '@echo off',
    'rem Uretildi: scripts\\vendor-hazirla.ts. Buyuk dosyalari vendor\\parcalar\\ altindaki parcalardan birlestirir.',
    'rem Boyutu dogru olan dosya atlanir. Butunluk denetimini (SHA-256) sonra kur.ts yapar.',
    'setlocal',
    'set "V=%~dp0.."',
  ];
  for (const d of liste.dosyalar) {
    const parcalar = Array.from({ length: d.parca }, (_, i) => `"%V%\\${PARCA_KLASORU}\\${win(parcaYolu(d.yol, i))}"`).join('+');
    const hedef = `"%V%\\${win(d.yol)}"`;
    satirlar.push(`for %%A in (${hedef}) do if not "%%~zA"=="${d.boyut}" copy /b /y ${parcalar} ${hedef} >nul`);
    // copy /b eksik parçada da 0 döndürür: sonucu boyutla denetle
    satirlar.push(`for %%A in (${hedef}) do if not "%%~zA"=="${d.boyut}" echo HATA: ${win(d.yol)} birlestirilemedi.& exit /b 1`);
  }
  satirlar.push('exit /b 0', '');
  return satirlar.join('\r\n');
}

export function listeOku(kok: string): ParcaListesi {
  const f = path.join(kok, PARCA_KLASORU, LISTE_DOSYASI);
  if (!existsSync(f)) return { bicim: 1, parcaBoyutu: PARCA_BOYUTU, dosyalar: [] };
  return JSON.parse(readFileSync(f, 'utf8')) as ParcaListesi;
}

/** Birleştirilmiş dosyaları denetler (boyut + SHA-256); sorunların listesi (boşsa sağlam). hedefKok: eksikleriBirlestir'deki gibi. */
export function parcalariDogrula(kok: string, liste = listeOku(kok), hedefKok = kok): string[] {
  const sorunlar: string[] = [];
  for (const d of liste.dosyalar) {
    const f = path.join(hedefKok, ...d.yol.split('/'));
    if (!existsSync(f)) sorunlar.push(`${d.yol}: yok`);
    else if (statSync(f).size !== d.boyut) sorunlar.push(`${d.yol}: boyut ${statSync(f).size}, beklenen ${d.boyut}`);
    else if (dosyaOzeti(f) !== d.sha256) sorunlar.push(`${d.yol}: SHA-256 tutmuyor`);
  }
  return sorunlar;
}
