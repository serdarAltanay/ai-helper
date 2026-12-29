// Kurulum, güncelleme, geri alma, doğrulama.
//
// Güven modeli: ilk kurulumda paketin açık anahtarı "güvenilen anahtar" olarak kaydedilir (parmak izi ekrana
// yazılır, paketi hazırlayanın bildirdiğiyle karşılaştırılır). Sonraki her güncelleme bu anahtarla doğrulanır;
// kaynak USB'deki bir klasör de olsa Gateway de olsa aynı kural geçerlidir.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { copyVerified, hasClient, hasServer, Install, TRUSTED_KEY, type HistoryEntry, type Role } from './layout.ts';
import {
  checkManifest,
  compareVersions,
  fingerprint,
  isSafeRelPath,
  MANIFEST,
  PACKAGE_KEY,
  PackageError,
  parseSignedManifest,
  pool,
  readSignedManifest,
  SIGNATURE,
  totalSize,
  verifyFiles,
  type Manifest,
} from './manifest.ts';
import {
  dbSchemaVersion,
  DURUM_ETIKETI,
  engineStatusLines,
  gatewaySettings,
  lastLogLines,
  readState,
  supervisorAlive,
  switchServer,
  uninstallService,
  type ServiceAccount,
} from './sunucu.ts';
import { denetle, durumSatirlari, eksikleriKur, eksikZorunlular, type Ortam } from './bagimlilik.ts';
import { detectHardware } from './donanim.ts';
import { findPackages, readSavedPlan } from './paketler.ts';
import { localNetworks } from './saglama.ts';
import { planSatirlari, setupServer } from './sunucu-kur.ts';
import type { ModelAtamasi } from './model-yerlestir.ts';
import { isAdmin, isWindows, removeShortcut, runTool, taskExists, userPath } from './win.ts';
import { TEK_ROL, type TekRol } from './tek-rol.ts';
import { GUC_GOREVI, gucYetkisi, gucuGeriAl } from './guc.ts';
import { acilistaBaslat, baglantiKaldir, baglantiKur, menuKisayolu } from './baslangic.ts';

type Log = (s: string) => void;

// ------------------------------------------------------------------ kaynaklar

export interface Source {
  label: string;
  manifest(): Promise<{ bytes: Buffer; signature: string }>;
  /** Dosya yolu (klasör kaynağı) ya da akış (HTTP). signal iptal edilince süren indirme kesilir. */
  open(rel: string, signal?: AbortSignal): Promise<string | NodeJS.ReadableStream>;
}

export function folderSource(dir: string): Source {
  return {
    label: dir,
    async manifest() {
      const mf = path.join(dir, MANIFEST);
      if (!existsSync(mf)) throw new PackageError(`${dir} bir kurulum paketi değil (MANIFEST.json yok).`);
      return { bytes: readFileSync(mf), signature: readFileSync(path.join(dir, SIGNATURE), 'utf8') };
    },
    async open(rel) {
      return path.join(dir, ...rel.split('/'));
    },
  };
}

/** Gateway'den güncelleme: GET /api/guncelleme (manifest + imza), GET /api/guncelleme/dosya?yol=… */
export function gatewaySource(base: string): Source {
  const root = base.replace(/\/+$/, '');
  return {
    label: root,
    async manifest() {
      let r: Response;
      try {
        r = await fetch(`${root}/api/guncelleme`, { signal: AbortSignal.timeout(20_000) });
      } catch (err) {
        const c = (err as { cause?: { code?: string } }).cause;
        throw new PackageError(`Gateway'e bağlanılamadı (${root}): ${c?.code ?? (err as Error).message}`);
      }
      const body = (await r.json().catch(() => ({}))) as { manifest?: string; imza?: string; error?: string };
      if (r.status === 403) throw new PackageError('Gateway bu bilgisayarın IP adresine izin vermiyor.');
      if (!r.ok || !body.manifest || !body.imza) throw new PackageError(body.error ?? `Gateway güncelleme bilgisi vermedi (HTTP ${r.status}).`);
      return { bytes: Buffer.from(body.manifest, 'utf8'), signature: body.imza };
    },
    async open(rel, signal) {
      const url = `${root}/api/guncelleme/dosya?yol=${encodeURIComponent(rel)}`;
      for (let attempt = 1; ; attempt++) {
        try {
          const timeout = AbortSignal.timeout(300_000);
          const r = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
          if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
          return Readable.fromWeb(r.body as import('node:stream/web').ReadableStream);
        } catch (err) {
          if (signal?.aborted) throw new PackageError('İptal edildi.');
          if (attempt >= 3) throw new PackageError(`İndirilemedi: ${rel} (${(err as Error).message})`);
        }
      }
    },
  };
}

const isUrl = (s: string) => /^https?:\/\//i.test(s);


function mb(n: number): string {
  return `${(n / 1048576).toFixed(1)} MB`;
}

// ------------------------------------------------------------------ sürüm klasörü hazırlama

/**
 * Sürüm klasörünü hazırlar. Dosyalar önce geçici klasöre yazılır, her biri yazılırken doğrulanır, sonra klasör
 * tek adımda yerine taşınır. Etkin sürümde aynı özetli dosya varsa kaynaktan değil oradan kopyalanır
 * (Gateway'den güncellemede yalnızca değişen dosyalar indirilir). Klasör zaten varsa yalnızca bozuk/eksik
 * dosyalar onarılır.
 */
export async function stageVersion(inst: Install, src: Source, m: Manifest, bytes: Buffer, signature: string, log: Log): Promise<void> {
  const target = inst.versionDir(m.surum);
  const files = Object.entries(m.dosyalar);

  if (existsSync(path.join(target, MANIFEST))) {
    const v = await verifyFiles(target, m);
    if (v.ok) {
      log(`${m.surum} zaten diskte ve sağlam.`);
      return;
    }
    const bad = [...v.missing, ...v.changed];
    log(`${m.surum} diskte var ama ${bad.length} dosya eksik/bozuk; onarılıyor…`);
    // Her dosya önce yanına yazılıp doğrulanır, sonra eskisinin yerine taşınır (yarıda kesilirse eski hâli kalır).
    const ac = new AbortController();
    await pool(
      bad,
      4,
      async (rel) => {
        const dest = path.join(target, ...rel.split('/'));
        const part = `${dest}.onarim-${process.pid}`;
        try {
          await copyVerified(await src.open(rel, ac.signal), part, m.dosyalar[rel]!, rel);
          renameSync(part, dest);
        } finally {
          rmSync(part, { force: true });
        }
      },
      ac,
    );
    writeFileSync(path.join(target, MANIFEST), bytes);
    writeFileSync(path.join(target, SIGNATURE), signature);
    return;
  }

  // Yerelde aynı içerikli dosyalar (etkin sürümden): özet → yol
  const local = new Map<string, string>();
  try {
    const cur = inst.active();
    const curDir = inst.versionDir(cur);
    const cm = JSON.parse(readFileSync(path.join(curDir, MANIFEST), 'utf8')) as Manifest;
    for (const [rel, f] of Object.entries(cm.dosyalar)) if (isSafeRelPath(rel)) local.set(f.sha256, path.join(curDir, ...rel.split('/')));
  } catch {
    /* ilk kurulum */
  }

  const tmp = path.join(inst.versionsDir, `${m.surum}.yeni-${process.pid}`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const total = totalSize(m);
  let doneBytes = 0;
  let fetched = 0;
  let lastPct = -1;
  const ac = new AbortController();
  try {
    await pool(files, isUrl(src.label) ? 6 : 8, async ([rel, f]) => {
      const dest = path.join(tmp, ...rel.split('/'));
      const near = local.get(f.sha256);
      let copied = false;
      if (near && existsSync(near)) {
        try {
          await copyVerified(near, dest, f, rel);
          copied = true;
        } catch {
          /* yerel kopya bozuk: kaynaktan al */
        }
      }
      if (!copied) {
        await copyVerified(await src.open(rel, ac.signal), dest, f, rel);
        fetched++;
      }
      doneBytes += f.boyut;
      const pct = Math.floor((doneBytes / Math.max(1, total)) * 10) * 10;
      if (pct !== lastPct) {
        lastPct = pct;
        log(`  %${pct}  (${mb(doneBytes)} / ${mb(total)})`);
      }
    }, ac);
    writeFileSync(path.join(tmp, MANIFEST), bytes);
    writeFileSync(path.join(tmp, SIGNATURE), signature);
    mkdirSync(inst.versionsDir, { recursive: true });
    renameSync(tmp, target);
  } catch (err) {
    rmSync(tmp, { recursive: true, force: true });
    throw err;
  }
  log(`${m.surum} hazır: ${files.length} dosya (${fetched} tanesi ${local.size ? 'kaynaktan alındı, kalanı yerelden' : 'kopyalandı'}).`);
}

// ------------------------------------------------------------------ ilk kurulum

export interface InstallOptions {
  packageDir: string;
  role: Role;
  root: string;
  /** İstemci: Gateway adresi (ajan config.json'a yazılır). */
  server?: string | null;
  /** Sunucu: Gateway portu (yeni gateway.config.json için). */
  port?: number;
  /** Sunucu: zamanlanmış görev + güvenlik duvarı kuralı. */
  service?: boolean;
  account?: ServiceAccount;
  addPath?: boolean;
  shortcut?: boolean;
  /** Windows oturumu açılınca yerel ajan arka planda başlasın (istemci rolleri; varsayılan açık, --acilis-yok). */
  acilis?: boolean;
  /** Sunucu/tek: motor paketi (llama.cpp) klasörü. */
  enginePackage?: string | null;
  /** Sunucu/tek: model paketi klasörü. */
  modelsPackage?: string | null;
  modelDir?: string | null;
  tier?: string | null;
  /** Sunucu/tek: bu bilgisayarda hazır model dosyaları (klasör/GGUF) ve elle rol atamaları. */
  modelYollari?: string[];
  modelAtamalari?: ModelAtamasi[];
  tasi?: boolean;
  /** Sunucu/tek (hizmetle): Gateway yönetici parolası; verilirse model sunucuları ve zincirler de tanımlanır. */
  adminPassword?: string | null;
  networks?: string[];
  power?: boolean;
  waitEngines?: boolean;
  /** Sunucu/tek: motor portlarının ilki (router; embedding +1, rerank +2). Verilmezse 8800. */
  motorPortu?: number;
  /** client / server dalından üretilen paket: bitiş mesajı istemciler için öteki dalı gösterir. */
  yalnizRol?: TekRol | null;
  /** Teslim diskinin kökü (bağımlılık paketleri burada aranır); verilmezse paket klasörünün üstü, null: aranmaz */
  teslim?: string | null;
  /** false: bağımlılık denetimi ve kurulumu yapılmaz */
  bagimliliklar?: boolean;
  log: Log;
}

export function defaultRoot(role: Role): string {
  if (hasServer(role)) return isWindows ? 'C:\\Yonga' : '/opt/yonga';
  const base = process.env.LOCALAPPDATA ?? path.join(homedir(), '.local', 'share');
  return path.join(base, 'Programs', 'Yonga');
}

export async function install(o: InstallOptions): Promise<Install> {
  const { log } = o;
  const keyFile = path.join(o.packageDir, PACKAGE_KEY);
  if (!existsSync(keyFile)) throw new PackageError(`${o.packageDir} içinde ${PACKAGE_KEY} yok; bu bir kurulum paketi değil.`);
  const keyPem = readFileSync(keyFile, 'utf8');
  const { manifest: m, bytes, signature } = readSignedManifest(o.packageDir, keyPem);
  checkManifest(m, 'yonga');
  log(`Paket: Yonga ${m.surum} (${m.platform}, Node ${m.node ?? '?'}), ${Object.keys(m.dosyalar).length} dosya, ${mb(totalSize(m))}`);
  log(`İmza anahtarı parmak izi: ${fingerprint(keyPem)}`);

  const root = path.resolve(o.root);
  if (Install.exists(root)) {
    const cur = new Install(root);
    throw new PackageError(
      `${root} içinde zaten kurulum var (sürüm ${cur.active()}). Güncellemek için:\n  "${path.join(root, 'yonga-kurulum.cmd')}" guncelle "${o.packageDir}"`,
    );
  }
  mkdirSync(root, { recursive: true });
  const inst = new Install(root);
  log(`Kuruluyor: ${root}`);
  await stageVersion(inst, folderSource(o.packageDir), m, bytes, signature, log);
  writeFileSync(path.join(root, TRUSTED_KEY), keyPem);
  inst.setActive(m.surum);
  inst.saveInfo({ bicim: 1, rol: o.role, kurulma: new Date().toISOString(), gecmis: [] });
  inst.addHistory({ islem: 'kur', surum: m.surum });
  inst.writeLaunchers(o.role);

  const uyarilar: string[] = [];
  // Bağımlılıklar: sistem bileşenleri (VC++, NVIDIA sürücüsü) motorlar başlamadan; araç paketi istemci için.
  // Motor ve modelleri setupServer kurar; en sonda hepsi birlikte denetlenir.
  let ortam: Ortam | null = null;
  let yenidenBaslatma = false;
  if (o.bagimliliklar !== false) {
    const teslim = o.teslim === undefined ? path.dirname(path.resolve(o.packageDir)) : o.teslim;
    ortam = { rol: o.role, inst, paketler: teslim ? findPackages(teslim) : [], donanim: detectHardware(), yonetici: isWindows ? isAdmin() : true };
    log('');
    log('Bağımlılıklar denetleniyor…');
    const r = await eksikleriKur(ortam, (s) => log(`  ${s}`), { sadece: ['vc-calisma-zamani', 'nvidia-surucu', 'araclar'] });
    yenidenBaslatma = r.yenidenBaslatma;
    if (r.kurulan.length) log(`  Kurulan: ${r.kurulan.join(', ')}`);
    for (const h of r.hatalar) uyarilar.push(`${h.ad} kurulamadı: ${h.hata}`);
    if (!r.kurulan.length && !r.hatalar.length) log('  Kurulacak sistem bileşeni yok.');
  }
  let serverUrl = o.server ?? null;
  if (hasServer(o.role)) {
    const r = await setupServer(inst, {
      role: o.role === 'tek' ? 'tek' : 'sunucu',
      port: o.port,
      enginePackage: o.enginePackage,
      modelsPackage: o.modelsPackage,
      modelDir: o.modelDir,
      tier: o.tier,
      modelYollari: o.modelYollari,
      modelAtamalari: o.modelAtamalari,
      tasi: o.tasi,
      service: o.service,
      account: o.account,
      adminPassword: o.adminPassword,
      networks: o.networks,
      power: o.power,
      waitEngines: o.waitEngines,
      motorPortu: o.motorPortu,
      log,
    });
    uyarilar.push(...r.uyarilar);
    if (o.role === 'tek') serverUrl = `http://127.0.0.1:${gatewaySettings(inst).port}`;
  }

  if (hasClient(o.role)) {
    log('');
    if (serverUrl) {
      const f = writeAgentServer(serverUrl);
      log(`Gateway adresi yazıldı: ${serverUrl}  (${f})`);
    }
    if (o.addPath !== false && isWindows) {
      const r = userPath('ekle', root);
      log(r.ok ? `PATH: ${root} ${r.out === 'vardi' ? 'zaten ekliydi' : 'eklendi (yeni açılan pencerelerde geçerli)'}` : `UYARI: PATH'e eklenemedi: ${r.out}`);
    }
    if (o.shortcut !== false && isWindows) {
      const r = menuKisayolu(root);
      log(r.ok ? `Başlat menüsü kısayolu: ${r.out}` : `UYARI: kısayol oluşturulamadı: ${r.out}`);
      const b = baglantiKur(root);
      if (!b.ok) log(`UYARI: yonga: bağlantısı kaydedilemedi ("Yerel ajanı başlat" düğmesi çalışmaz): ${b.out}`);
      if (o.acilis !== false) {
        const a = acilistaBaslat(root, true);
        log(a.ok ? 'Yerel ajan, Windows oturumu açılınca arka planda başlayacak (kapatmak için: yonga-kurulum yerel-ajan kapat).' : `UYARI: açılışta başlatma ayarlanamadı: ${a.out}`);
      }
    }
  }

  if (ortam) {
    log('');
    log('Bağımlılık denetimi:');
    const son = await denetle(ortam);
    for (const l of durumSatirlari(son)) log(`  ${l}`);
    for (const d of eksikZorunlular(son)) {
      if (d.ad === 'modeller' && d.durum === 'eksik' && !readSavedPlan(inst)) {
        // Bilerek modelsiz kurulum: sistem çalışır, yalnızca sohbet ve ajan model ister.
        const k = path.join(root, 'yonga-kurulum.cmd');
        uyarilar.push(`Model yok: Gateway, web arayüzü, Yönetim ve doküman yükleme/arama çalışır; sohbet ve ajan model eklenene kadar "model tanımlı değil" der. Model eklemek için: "${k}" modeller-ekle <GGUF klasörü>  ya da  "${k}" modeller-kur <model paketi>`);
        continue;
      }
      uyarilar.push(`${d.baslik}: ${d.durum} (${d.ayrinti}). Teslim diskiyle düzeltmek için (yönetici): "${path.join(root, 'yonga-kurulum.cmd')}" bagimliliklar --kur --teslim <teslim diski>`);
    }
    if (yenidenBaslatma) uyarilar.push('Kurulan bir sistem bileşeni yeniden başlatma istiyor: kurulum bitince bilgisayarı yeniden başlatın.');
  }

  log('');
  for (const u of uyarilar) log(`UYARI: ${u}`);
  if (uyarilar.length) log('');
  const port = hasServer(o.role) ? gatewaySettings(inst).port : null;
  // Sunucu rolünde: diğer bilgisayarların kullanacağı adres ve istemci kurulum komutu
  const istemciBilgisi = () => {
    if (o.yalnizRol) {
      log(`Geliştirici bilgisayarlarında (deponun "${TEK_ROL.istemci.dal}" dalından):`);
      log(`  kur.bat --sunucu http://${hostname()}:${port}`);
    } else {
      log('Geliştirici bilgisayarlarında (aynı teslim diskinden):');
      log(`  KUR.cmd --rol istemci --sunucu http://${hostname()}:${port}`);
    }
    const ips = localNetworks().map((n) => n.adres);
    if (ips.length) log(`  (ad çözülmüyorsa IP ile: http://${ips[0]}:${port})`);
  };
  if (o.role === 'istemci') {
    log('Kurulum tamam. Yeni bir komut istemi açıp proje klasöründe "yonga" ya da "yonga ui" yazın.');
  } else if (!o.service) {
    log('Kurulum tamam. Gateway ve motorları başlatmak için:');
    log(`  ön planda:              "${path.join(root, 'yonga-sunucu.cmd')}"`);
    log(`  açılışta (yönetici):    "${path.join(root, 'yonga-kurulum.cmd')}" hizmet-kur`);
    log(`Gateway açılınca model sunucuları kendiliğinden tanımlanır. Web arayüzü: http://localhost:${port}${o.adminPassword ? '' : ' (yönetici parolası ilk girişte bu bilgisayardan belirlenir)'}`);
    if (o.role === 'sunucu') {
      log(`Diğer bilgisayarlar: http://${hostname()}:${port}  — Gateway yalnızca yonga-sunucu.cmd açıkken çalışır.`);
      log(`  Hizmet kurulmadığı için güvenlik duvarı kuralı da eklenmedi: başka bilgisayarlar bağlanacaksa "hizmet-kur" çalıştırın`);
      log(`  (kuralı o ekler) ya da Windows Güvenlik Duvarı'nda ${port} TCP portuna gelen bağlantıya izin verin.`);
      istemciBilgisi();
    }
  } else if (o.role === 'tek') {
    log(`Kurulum tamam. Web arayüzü: http://localhost:${port}   Kodlama ajanı: yeni bir komut isteminde "yonga" ya da "yonga ui".`);
  } else {
    log(`Kurulum tamam. Web arayüzü ve Yönetim: http://${hostname()}:${port}  (bu bilgisayardan: http://localhost:${port})`);
    log('Sunucu bundan sonra ekransız çalışabilir: oturum açmadan açılışta başlar, uzaktan Yönetim → Sunucu sekmesinden izlenir.');
    istemciBilgisi();
  }
  return inst;
}

/** Kullanıcı ayar klasörü: YONGA_HOME, eski AJAN_HOME, ~/.yonga; ~/.yonga yoksa ve eski ~/.ajan varsa o. */
export function userConfigDir(): string {
  const env = process.env.YONGA_HOME ?? process.env.AJAN_HOME;
  if (env) return env;
  const fresh = path.join(homedir(), '.yonga');
  const legacy = path.join(homedir(), '.ajan');
  return !existsSync(fresh) && existsSync(legacy) ? legacy : fresh;
}

/** Ajanın kullanıcı ayarlarına Gateway adresini yazar (diğer ayarlara dokunmaz). */
export function writeAgentServer(server: string): string {
  const dir = userConfigDir();
  mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'config.json');
  let cur: Record<string, unknown> = {};
  try {
    cur = JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>;
  } catch {
    /* yeni */
  }
  cur.sunucu = server.replace(/\/+$/, '');
  writeFileSync(f, JSON.stringify(cur, null, 2) + '\n');
  return f;
}

// ------------------------------------------------------------------ güncelleme

export interface UpdateOptions {
  inst: Install;
  /** Paket klasörü ya da Gateway adresi. Boşsa istemcide varsayılan Gateway kullanılır. */
  source: string | null;
  defaultServer?: string;
  force?: boolean;
  log: Log;
}

export async function update(o: UpdateOptions): Promise<{ changed: boolean; from: string; to: string }> {
  const { inst, log } = o;
  const info = inst.info();
  const from = inst.active();
  const srcSpec = o.source ?? (info.rol === 'istemci' ? (o.defaultServer ?? null) : null);
  if (!srcSpec) throw new PackageError('Sunucuda güncelleme kaynağı olarak paket klasörünü verin:  yonga-kurulum guncelle D:\\yonga-0.5.1-win32-x64');
  const src = isUrl(srcSpec) ? gatewaySource(srcSpec) : folderSource(path.resolve(srcSpec));
  log(`Kaynak: ${src.label}`);
  const { bytes, signature } = await src.manifest();
  const m = parseSignedManifest(bytes, signature, inst.trustedKey());
  checkManifest(m, 'yonga');
  const to = m.surum;
  const cmp = compareVersions(to, from);
  if (cmp === 0) {
    log(`Zaten güncel (${from}).`);
    return { changed: false, from, to };
  }
  if (cmp < 0 && !o.force) {
    throw new PackageError(`Kaynaktaki sürüm (${to}) kurulu sürümden (${from}) eski. Önceki sürüme dönmek için "geri-al" kullanın; yine de kurmak için --zorla.`);
  }
  log(`Güncelleniyor: ${from} → ${to}`);
  await stageVersion(inst, src, m, bytes, signature, log);

  const entry: Omit<HistoryEntry, 'tarih'> = { islem: 'guncelle', surum: to, onceki: from };
  if (hasServer(info.rol)) {
    let r: Awaited<ReturnType<typeof switchServer>>;
    try {
      r = await switchServer(inst, from, to, { reason: 'guncelleme-oncesi', log });
    } catch (err) {
      // Başlamayan sürüm diskte kalmasın (geri dönülebilecek sağlam sürümlerin yerini doldurmasın).
      if (inst.active() !== to) rmSync(inst.versionDir(to), { recursive: true, force: true, maxRetries: 2 });
      throw err;
    }
    if (r.backup) Object.assign(entry, { yedek: r.backup, dbSurumu: r.dbBefore ?? undefined });
  } else {
    inst.setActive(to);
  }
  inst.addHistory(entry);
  const w = inst.writeLaunchers(info.rol);
  if (w.length) log(`Başlatıcılar yenilendi: ${w.join(', ')}`);
  const pr = inst.prune();
  if (pr.removed.length) log(`Eski sürümler silindi: ${pr.removed.join(', ')}`);
  if (pr.skipped.length) log(`Kullanımda olduğu için silinemedi (sonra silinecek): ${pr.skipped.join(', ')}`);
  log(`Güncellendi: ${from} → ${to}`);
  return { changed: true, from, to };
}

// ------------------------------------------------------------------ geri alma

export async function rollback(o: { inst: Install; target?: string | null; restoreData?: boolean; log: Log }): Promise<{ from: string; to: string }> {
  const { inst, log } = o;
  const info = inst.info();
  const from = inst.active();
  const lastUpdate = [...info.gecmis].reverse().find((e) => e.islem === 'guncelle' && e.surum === from && e.onceki);
  const installed = inst.versions();
  const to = o.target ?? (lastUpdate?.onceki && installed.includes(lastUpdate.onceki) ? lastUpdate.onceki : installed.find((v) => compareVersions(v, from) < 0));
  if (!to) throw new PackageError(`Dönülecek önceki sürüm yok. Kurulu sürümler: ${installed.join(', ') || '-'}`);
  if (to === from) throw new PackageError(`${to} zaten etkin.`);
  if (!installed.includes(to)) throw new PackageError(`${to} kurulu değil. Kurulu sürümler: ${installed.join(', ')}`);

  log(`${to} doğrulanıyor…`);
  const vd = inst.versionDir(to);
  const { manifest } = readSignedManifest(vd, inst.trustedKey());
  const v = await verifyFiles(vd, manifest);
  if (!v.ok) throw new PackageError(`${to} sürümünün dosyaları bozuk (${v.missing.length} eksik, ${v.changed.length} değişmiş). O sürümün paketiyle "guncelle --zorla" yapın.`);

  if (hasServer(info.rol)) {
    let restoreFrom: string | null = null;
    const gs = gatewaySettings(inst);
    const cur = dbSchemaVersion(gs.db);
    const rec = lastUpdate?.onceki === to ? lastUpdate : undefined;
    if (rec?.dbSurumu !== undefined && cur !== null && cur > rec.dbSurumu) {
      if (!o.restoreData || !rec.yedek) {
        throw new PackageError(
          `${from} sürümü veritabanını yükseltmiş (şema ${rec.dbSurumu} → ${cur}); ${to} bu şemayı açamaz.\n` +
            `Güncelleme öncesi yedeğe dönmek için --veri-geri-yukle ekleyin: ${rec.yedek ?? '(yedek kaydı yok)'}\n` +
            'O tarihten sonraki sohbetler ve doküman değişiklikleri geri yüklenen veritabanında olmaz (mevcut veritabanı ayrıca saklanır).',
        );
      }
      restoreFrom = rec.yedek;
    }
    await switchServer(inst, from, to, { restoreFrom, reason: 'geri-alma-oncesi', log });
  } else {
    inst.setActive(to);
  }
  inst.addHistory({ islem: 'geri-al', surum: to, onceki: from });
  log(`Etkin sürüm: ${to} (önceki: ${from}). İleri dönmek için: yonga-kurulum geri-al ${from}`);
  return { from, to };
}

// ------------------------------------------------------------------ doğrulama, durum

export async function verifyInstall(inst: Install, log: Log, version?: string): Promise<boolean> {
  const v = version ?? inst.active();
  const vd = inst.versionDir(v);
  const { manifest } = readSignedManifest(vd, inst.trustedKey());
  log(`${v}: imza geçerli; ${Object.keys(manifest.dosyalar).length} dosya denetleniyor…`);
  const r = await verifyFiles(vd, manifest);
  if (r.ok) {
    log('Tüm dosyalar sağlam.');
    return true;
  }
  for (const f of r.missing.slice(0, 20)) log(`  eksik:     ${f}`);
  for (const f of r.changed.slice(0, 20)) log(`  değişmiş:  ${f}`);
  if (r.missing.length + r.changed.length > 40) log('  …');
  log(`${r.missing.length} eksik, ${r.changed.length} değişmiş dosya. Onarmak için aynı sürümün paketiyle: yonga-kurulum onar <paket-klasörü>`);
  return false;
}

/** Aynı sürümün paketinden (ya da Gateway'den) bozuk/eksik dosyaları yeniden yazar. */
export async function repair(o: { inst: Install; source: string; log: Log }): Promise<void> {
  const { inst, log } = o;
  const v = inst.active();
  const src = isUrl(o.source) ? gatewaySource(o.source) : folderSource(path.resolve(o.source));
  const { bytes, signature } = await src.manifest();
  const m = parseSignedManifest(bytes, signature, inst.trustedKey());
  checkManifest(m, 'yonga');
  if (m.surum !== v) throw new PackageError(`Kaynak ${m.surum}, etkin sürüm ${v}. Onarım için aynı sürümün paketi gerekir.`);
  await stageVersion(inst, src, m, bytes, signature, log);
}

export function statusText(inst: Install): string {
  const info = inst.info();
  const lines: string[] = [];
  const active = inst.active();
  lines.push(`Kurulum:     ${inst.root}  (${info.rol})`);
  lines.push(`Etkin sürüm: ${active}`);
  lines.push(`Kurulu:      ${inst.versions().map((v) => (v === active ? `${v}*` : v)).join(', ')}`);
  try {
    lines.push(`Anahtar:     ${fingerprint(inst.trustedKey())}`);
  } catch (err) {
    lines.push(`Anahtar:     ${(err as Error).message}`);
  }
  const toolsInfo = path.join(inst.toolsDir, '.yonga-araclar.json');
  if (existsSync(toolsInfo)) {
    const t = JSON.parse(readFileSync(toolsInfo, 'utf8')) as { surum: string; dosya: number };
    lines.push(`Araç paketi: ${t.surum} (${t.dosya} dosya)`);
  }
  if (hasServer(info.rol)) {
    const gs = gatewaySettings(inst);
    const st = readState(inst);
    const alive = supervisorAlive(st);
    lines.push('');
    lines.push(`Gateway:     ${alive ? `${DURUM_ETIKETI[st.durum] ?? st.durum}${st.hazir ? ', hazır' : ''} — sürüm ${st.surum}, port ${st.port ?? gs.port}, ${st.gorev ? 'zamanlanmış görev' : 'ön planda'}` : 'çalışmıyor'}`);
    if (alive && st.yenidenBaslatma) lines.push(`             ${st.yenidenBaslatma} kez yeniden başlatıldı; son hata: ${st.sonHata ?? '-'}`);
    if (alive && (st.motorlar.length || st.motorHatasi)) {
      lines.push('Motorlar:');
      for (const l of engineStatusLines(st)) lines.push(`  ${l}`);
    }
    const plan = readSavedPlan(inst);
    if (plan) {
      lines.push(`Modeller:    ${plan.katman} (katalog ${plan.katalog}) · ${plan.modelDir}`);
      for (const l of planSatirlari(plan)) lines.push(`  ${l}`);
    }
    if (isWindows) lines.push(`Görev:       ${taskExists() ? 'kurulu' : 'kurulu değil'}`);
    lines.push(`Veri:        ${gs.dataDir}  (şema ${dbSchemaVersion(gs.db) ?? '-'})`);
    lines.push(`Yedekler:    ${gs.backupDir}`);
    if (alive && !st.hazir) lines.push('', 'Son günlük satırları:', lastLogLines(inst, 10));
  }
  lines.push('');
  lines.push('Geçmiş:');
  const local = (iso: string) => {
    const d = new Date(iso);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  for (const e of info.gecmis.slice(-6)) {
    lines.push(`  ${local(e.tarih)}  ${e.islem.padEnd(9)} ${e.onceki ? `${e.onceki} → ` : ''}${e.surum}${e.yedek ? `  (yedek: ${path.basename(e.yedek)})` : ''}`);
  }
  return lines.join('\n');
}

// ------------------------------------------------------------------ araç paketi

export async function installTools(o: { inst: Install; packageDir: string; log: Log }): Promise<void> {
  const { inst, log } = o;
  const dir = path.resolve(o.packageDir);
  const { manifest: m } = readSignedManifest(dir, inst.trustedKey());
  checkManifest(m, 'yonga-araclar');
  const files = Object.entries(m.dosyalar).filter(([rel]) => rel.startsWith('araclar/'));
  log(`Araç paketi ${m.surum}: ${files.length} dosya, ${mb(totalSize(m))}`);
  const tmp = `${inst.toolsDir}.yeni-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  let done = 0;
  try {
    await pool(files, 8, async ([rel, f]) => {
      await copyVerified(path.join(dir, ...rel.split('/')), path.join(tmp, ...rel.slice('araclar/'.length).split('/')), f, rel);
      if (++done % 500 === 0) log(`  ${done} / ${files.length}`);
    });
  } catch (err) {
    rmSync(tmp, { recursive: true, force: true });
    throw err;
  }
  writeFileSync(path.join(tmp, '.yonga-araclar.json'), JSON.stringify({ surum: m.surum, olusturma: m.olusturma, dosya: files.length, anahtar: m.anahtar }, null, 1));
  let old: string | null = null;
  if (existsSync(inst.toolsDir)) {
    old = `${inst.toolsDir}.eski-${Date.now()}`;
    try {
      renameSync(inst.toolsDir, old);
    } catch {
      rmSync(tmp, { recursive: true, force: true });
      throw new PackageError('Mevcut araçlar kullanımda (derleme ya da ajan açık olabilir). Kapatıp yeniden deneyin.');
    }
  }
  renameSync(tmp, inst.toolsDir);
  if (old) {
    try {
      rmSync(old, { recursive: true, force: true });
    } catch {
      log(`Eski araçlar silinemedi, elle silin: ${old}`);
    }
  }
  inst.addHistory({ islem: 'araclar', surum: m.surum });
  log(`Araçlar kuruldu: ${inst.toolsDir}`);
}

// ------------------------------------------------------------------ kaldırma

export async function uninstall(o: { inst: Install; log: Log }): Promise<void> {
  const { inst, log } = o;
  const info = inst.info();
  if (hasServer(info.rol)) {
    if (taskExists()) await uninstallService(inst, log);
    if (isWindows) gucuGeriAl(inst, log);
    if (isWindows && isAdmin() && runTool('schtasks', ['/Query', '/TN', GUC_GOREVI]).ok) gucYetkisi(inst, 'kaldir', log);
    log(`Veriler korunuyor: ${gatewaySettings(inst).dataDir}`);
  }
  if (hasClient(info.rol) && isWindows) {
    const r = userPath('cikar', inst.root);
    log(r.ok ? `PATH'ten çıkarıldı: ${inst.root}` : `UYARI: PATH güncellenemedi: ${r.out}`);
    const s = removeShortcut();
    if (s.ok && s.out === 'silindi') log('Başlat menüsü kısayolu silindi.');
    // Arka planda açık yerel ajan klasördeki dosyaları tutar: düzgünce kapatılır.
    runTool(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', path.join(inst.root, 'yonga.cmd'), 'ui', '--kapat', '--kok', inst.root]);
    if (acilistaBaslat(inst.root, false).out === 'silindi') log('Açılışta başlatma kısayolu silindi.');
    if (baglantiKaldir(inst.root).out === 'silindi') log('yonga: bağlantısı silindi.');
    log(`Kullanıcı ayarları ve oturumlar korunuyor: ${userConfigDir()}`);
  }
  log(`Son adım: ajan kapalıyken klasörü silin: ${inst.root}`);
}
