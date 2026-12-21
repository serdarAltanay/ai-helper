// Sunucu tarafının kurulumu (sunucu ve tek bilgisayar rolleri): motor paketi, model paketi, motor planı,
// hizmet (zamanlanmış görev), ekransız çalışma ayarları ve Gateway'in yönetim API'siyle ayarlanması.
// İlk kurulum, sonradan model seti değiştirme (modeller-kur) ve motor güncelleme (motor-kur) bunu kullanır.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { detectHardware, hardwareLines } from './donanim.ts';
import { dosyaDiskte, findTier, motorPlani, parseYerelAyar, readYerelAyar, ROLLER, yerelAyarYolu } from './katalog.ts';
import { kuruluKatalog, modelleriYerlestir, type ModelAtamasi } from './model-yerlestir.ts';
import type { Install } from './layout.ts';
import { PackageError } from './manifest.ts';
import { installEngine, installModels, readInstalledModels, readSavedPlan, writeEnginePlan, type SavedPlan } from './paketler.ts';
import { provisionGateway } from './saglama.ts';
import { bekleyenSaglamaYaz, planImzasi, yerelYoneticiOturumu } from './yerel-saglama.ts';
import {
  engineStatusLines,
  gatewaySettings,
  installService,
  prepareServerDir,
  readState,
  sendCommand,
  serverPaths,
  SIDS,
  supervisorAlive,
  waitState,
  type ServiceAccount,
} from './sunucu.ts';
import { disableSleep, grantRead, isAdmin, isWindows } from './win.ts';

type Log = (s: string) => void;

export interface ServerSetupOptions {
  role: 'sunucu' | 'tek';
  port?: number;
  enginePackage?: string | null;
  modelsPackage?: string | null;
  /** Model dosyalarının klasörü (varsayılan <kök>\modeller). */
  modelDir?: string | null;
  /** Kurulu modellerden başka bir katman seçmek için (dosyaları model klasöründe olmalı). */
  tier?: string | null;
  /** Bu bilgisayarda hazır model dosyaları: klasör ya da GGUF yolları (model-yerlestir.ts). */
  modelYollari?: string[];
  /** Elle rol verilen dosyalar (katalogda olmasa da alınır). */
  modelAtamalari?: ModelAtamasi[];
  /** Hazır model dosyaları kopyalanmak yerine taşınsın (aynı diskte anında). */
  tasi?: boolean;
  service?: boolean;
  account?: ServiceAccount;
  adminPassword?: string | null;
  /** Kullanıcı rolüyle izin verilecek ağlar (CIDR). Tek bilgisayarda boş. */
  networks?: string[];
  /** Uyku/hazırda beklemeyi kapat (ekransız sunucu). */
  power?: boolean;
  /** Ana model yüklenene kadar bekle (dakikalar sürebilir). */
  waitEngines?: boolean;
  /** Motor portlarının ilki (router; embedding +1, rerank +2): yerel-ayar.json'a yazılır, plan yenilense de kalır. */
  motorPortu?: number;
  log: Log;
}

/** Motor portlarını yerel-ayar.json'a yazar (öteki yerel ayarlar korunur). */
export function setMotorPortu(inst: Install, ilk: number, log: Log): void {
  const mevcut = readYerelAyar(inst);
  if (mevcut?.motorPortu === ilk) return;
  const f = yerelAyarYolu(inst);
  const yeni = parseYerelAyar(JSON.stringify({ bicim: 1, ...mevcut, motorPortu: ilk }), f);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(yeni, null, 2) + '\n');
  log(`Motor portları: ${ilk} (router), ${ilk + 1} (embedding), ${ilk + 2} (rerank) — ${f}`);
}

/**
 * Kurulu katalog + motor ile motor planını üretir ve yazar. Dosyası olmayan (ya da boyutu tutmayan) model plana
 * girmez: o rol atlanır, efor zincirleri eldeki modellere düşer, sistem çalışmaya devam eder. Atlananlar yazılır.
 */
export function regeneratePlan(inst: Install, tier: string | null | undefined, log: Log): SavedPlan | null {
  const installed = readInstalledModels(inst);
  const katalog = installed ? kuruluKatalog(inst) : null;
  if (!installed || !katalog) return null;
  const katman = findTier(katalog, tier ?? installed.katman).ad;
  const yerel = readYerelAyar(inst);
  const bozuk: string[] = [];
  const plan = motorPlani(katalog, katman, { modelDir: installed.modelDir, ...(yerel ? { yerel } : {}), dosyaVar: dosyaDiskte(bozuk) });
  if (tier && katman !== installed.katman && !plan.roller.ana) {
    // Elle seçilen katmanın hiçbir sohbet modeli yoksa çalışan sistem boş plana geçmesin (yanlış --katman)
    throw new PackageError(`${katman} katmanının hiçbir sohbet modeli bu bilgisayarda yok; plan değiştirilmedi. Önce modellerini kurun: yonga-kurulum modeller-kur <paket>`);
  }
  if (yerel) log(`Yerel motor ayarı uygulandı: ${yerelAyarYolu(inst)}`);
  const r = writeEnginePlan(inst, katalog, plan, installed.modelDir);
  log(`Motor planı: ${katman} — ${plan.katman.baslik}${r.degisti ? '' : ' (değişmedi)'}`);
  for (const l of planSatirlari(plan)) log(`  ${l}`);
  for (const b of bozuk) log(`  UYARI: boyutu tutmayan dosya yok sayıldı (yarım kopya?): ${b}`);
  for (const n of plan.katman.notlar ?? []) log(`  not: ${n}`);
  return readSavedPlan(inst);
}

const GORSEL_KAPALI = 'görsel girdi kapalı';

/**
 * Kayıtlı motor planı diskteki model dosyalarıyla hâlâ tutarlı mı? Model dosyası sonradan silindiyse (ya da yarım
 * kopyaysa) veya eksik model sonradan eklendiyse farkları döner: denetleyici planı yeniler, eksik model motoru
 * çöktürmez, gelen model kullanılmaya başlar. Tutarlıysa boş dizi; plan, katalog ya da kurulu model kaydı yoksa null.
 */
export function planFarki(inst: Install): string[] | null {
  const installed = readInstalledModels(inst);
  const saved = readSavedPlan(inst);
  // Elle eklenen (katalogda olmayan) modeller de: regeneratePlan ile aynı katalog
  const katalog = installed && saved ? kuruluKatalog(inst) : null;
  if (!installed || !saved || !katalog) return null;
  const yerel = readYerelAyar(inst);
  const taze = motorPlani(katalog, findTier(katalog, saved.katman ?? installed.katman).ad, {
    modelDir: saved.modelDir ?? installed.modelDir,
    ...(yerel ? { yerel } : {}),
    dosyaVar: dosyaDiskte(),
  });
  const fark: string[] = [];
  for (const rol of ROLLER) {
    const once = saved.roller[rol];
    const simdi = taze.roller[rol];
    if ((once?.modelId ?? null) === (simdi?.modelId ?? null)) continue;
    if (!simdi) fark.push(`${rol}: ${once!.modelAdi} dosyası yok`);
    else if (!once) fark.push(`${rol}: ${simdi.modelAdi} kullanılabilir`);
    else fark.push(`${rol}: ${once.modelAdi} → ${simdi.modelAdi}`);
  }
  const gorselKapali = (notlar: readonly string[] | undefined) => (notlar ?? []).filter((n) => n.includes(GORSEL_KAPALI)).sort().join('\n');
  if (gorselKapali(saved.notlar) !== gorselKapali(taze.notlar)) {
    fark.push(gorselKapali(taze.notlar) ? 'görsel girdi dosyası (mmproj) yok' : 'görsel girdi dosyası (mmproj) kullanılabilir');
  }
  // Görsel üretimi (eski planlarda alan yok: dosyası olmayan model fark sayılmaz)
  if ((saved.gorsel?.modelId ?? null) !== (taze.gorsel?.modelId ?? null)) {
    const ad = taze.gorsel?.modelAdi ?? saved.gorsel?.modelAdi ?? 'model';
    fark.push(taze.gorsel ? `görsel üretimi: ${ad} kullanılabilir` : `görsel üretimi: ${ad} ${taze.gorselEksik.length ? 'dosyası yok' : 'kapatıldı'}`);
  }
  // Modeller aynı ama motor ayarları bu sürümün ürettiğinden farklı (güncellemeyle yeni varsayılan geldi, RAM değişti,
  // yerel-ayar.json düzenlendi): plan yenilenir. Elle düzenlenmiş modeller.ini de böylece üretilen hâline döner.
  if (!fark.length) {
    const dir = serverPaths(inst).engines;
    const oku = (f: string) => (existsSync(path.join(dir, f)) ? readFileSync(path.join(dir, f), 'utf8') : null);
    if (oku('modeller.ini') !== taze.ini || oku('motor.json') !== JSON.stringify(taze.motorDosyasi, null, 2) + '\n') fark.push('motor ayarları değişti');
  }
  return fark;
}

/** Planın rol satırları + bulunmayan modeller + eksiklerin etkisi (kurulum ve durum çıktısı için). */
export function planSatirlari(plan: Pick<SavedPlan, 'roller' | 'eksik' | 'notlar' | 'gorsel'>): string[] {
  const out: string[] = [];
  const ayniNot: Partial<Record<string, string>> = { hizli: 'düşünme kapalı', yuksek: 'uzun düşünme', derin: 'düşünme sınırsız, en geniş bağlam' };
  for (const rol of ROLLER) {
    const x = plan.roller[rol];
    if (!x) continue;
    const same = rol !== 'ana' && x.sunucuAdi === plan.roller.ana?.sunucuAdi;
    out.push(`${rol.padEnd(9)} ${same ? `= ana (${ayniNot[rol] ?? 'aynı model'})` : `${x.modelAdi}, bağlam ${x.baglam.toLocaleString('tr-TR')}${x.paralel > 1 ? ` × ${x.paralel} eşzamanlı` : ''}`}`);
  }
  for (const e of plan.eksik ?? []) {
    out.push(`${e.rol.padEnd(9)} YOK: ${e.modelAdi} (${e.dosyalar[0]}${e.dosyalar.length > 1 ? ` +${e.dosyalar.length - 1} dosya` : ''})`);
  }
  if (plan.gorsel) out.push(`${'görsel'.padEnd(9)} ${plan.gorsel.modelAdi} (metinden görsel üretimi, ${plan.gorsel.varsayilan.genislik}×${plan.gorsel.varsayilan.yukseklik}, ${plan.gorsel.varsayilan.adim} adım)`);
  for (const n of plan.notlar ?? []) out.push(`not: ${n}`);
  return out;
}

/** Router'daki modelin durumu (yüklendi mi). */
async function routerModelStatus(port: number, model: string): Promise<string | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/models`, { signal: AbortSignal.timeout(5000) });
    const j = (await r.json()) as { data?: { id: string; status?: { value?: string } | string }[] };
    const m = (j.data ?? []).find((x) => x.id === model);
    if (!m) return null;
    return typeof m.status === 'string' ? m.status : (m.status?.value ?? null);
  } catch {
    return null;
  }
}

export async function waitForMainModel(inst: Install, plan: SavedPlan, log: Log, timeoutMs = 30 * 60_000): Promise<boolean> {
  const ana = plan.roller.ana;
  if (!ana) {
    log('Sohbet modeli yok: beklenecek model yüklemesi yok (Gateway, web ve belgeler çalışır; sohbet ve ajan model eklenince açılır).');
    return false;
  }
  const port = Number(new URL(ana.baseUrl).port);
  const end = Date.now() + timeoutMs;
  const t0 = Date.now();
  let lastLog = 0;
  log(`Ana model yükleniyor (${ana.modelAdi}); büyük modelde birkaç dakika sürebilir…`);
  while (Date.now() < end) {
    const s = await routerModelStatus(port, 'ana');
    if (s === 'loaded') {
      log(`Ana model hazır (${Math.round((Date.now() - t0) / 1000)} sn).`);
      return true;
    }
    const st = readState(inst);
    const router = st?.motorlar.find((m) => m.ad === 'router');
    if (router?.durum === 'hata' && (router.yenidenBaslatma ?? 0) >= 3) {
      log(`Motor art arda başlatılamadı: ${router.sonHata ?? '-'}  (günlük: yonga-kurulum motor gunluk router)`);
      return false;
    }
    if (s === 'unloaded' && Date.now() - t0 > 60_000) {
      log('Ana model yüklenemedi (router modeli boşalttı). Günlük: yonga-kurulum motor gunluk router');
      return false;
    }
    if (Date.now() - lastLog > 30_000) {
      lastLog = Date.now();
      log(`  …${Math.round((Date.now() - t0) / 1000)} sn (${s ?? 'motor başlıyor'})`);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  log('Ana model zaman aşımında hazır olmadı; arka planda yüklenmeye devam ediyor. Durum: yonga-kurulum motor durum');
  return false;
}

export async function setupServer(inst: Install, o: ServerSetupOptions): Promise<{ uyarilar: string[]; plan: SavedPlan | null }> {
  const { log } = o;
  const uyarilar: string[] = [];
  const created = prepareServerDir(inst, { port: o.port, host: o.role === 'tek' ? '127.0.0.1' : '0.0.0.0' });
  const gs = gatewaySettings(inst);
  log(created.created ? `Ayar dosyası oluşturuldu: ${path.join(inst.serverDir, 'gateway.config.json')}` : 'Mevcut gateway.config.json korundu.');
  log(`Veri klasörü: ${gs.dataDir}`);
  if (o.motorPortu) setMotorPortu(inst, o.motorPortu, log);

  if (o.enginePackage) {
    const hw = detectHardware();
    log('');
    await installEngine({ inst, packageDir: o.enginePackage, cuda: hw.gpular.length ? hw.cuda : null, log });
    inst.addHistory({ islem: 'motor', surum: path.basename(inst.engineDir()!) });
  }
  if (o.modelsPackage) {
    log('');
    const r = await installModels({ inst, packageDir: o.modelsPackage, modelDir: o.modelDir ?? undefined, log });
    inst.addHistory({ islem: 'modeller', surum: `${r.katman}-${r.katalog.surum}` });
  }
  if (o.modelYollari?.length || o.modelAtamalari?.length) {
    log('');
    log('Hazır model dosyaları:');
    const r = await modelleriYerlestir({ inst, kaynaklar: o.modelYollari ?? [], atamalar: o.modelAtamalari ?? [], modelDir: o.modelDir, tasi: o.tasi, katman: o.tier, log });
    inst.addHistory({ islem: 'modeller', surum: `elle-${r.katman}` });
  }
  let plan: SavedPlan | null = null;
  if (inst.engineDir()) {
    log('');
    plan = regeneratePlan(inst, o.tier, log);
    if (!plan) log('Model paketi kurulu değil: motorlar başlatılmayacak (model sunucuları Yönetim → Modeller\'den elle de tanımlanabilir).');
  } else if (readInstalledModels(inst)) {
    log('Motor paketi kurulu değil: modeller kuruldu ama motor başlatılmayacak (yonga-kurulum motor-kur <paket>).');
  }

  const t0 = new Date().toISOString();
  if (o.service) {
    if (!isWindows) throw new PackageError('Hizmet kurulumu yalnızca Windows içindir; Linux için docs/KURULUM.md (systemd).');
    if (!isAdmin()) throw new PackageError('Hizmet kurmak için yönetici izni gerekir (kur.cmd çift tıklanınca kendisi ister).');
    const account = o.account ?? 'ag-hizmeti';
    if (account === 'ag-hizmeti') {
      // Varsayılan izinler (Authenticated Users) çoğu diskte zaten yeter; başka diskteki model klasörü için açıkça verilir.
      for (const dir of [inst.engineRoot, plan?.modelDir].filter((d): d is string => !!d && existsSync(d))) {
        const r = grantRead(dir, SIDS[account]);
        if (r.ok) log(`Okuma izni: NETWORK SERVICE → ${dir}`);
        else uyarilar.push(`Okuma izni verilemedi (${dir}): ${r.out}`);
      }
    }
    if (o.power) {
      const r = disableSleep();
      if (r.ok) log('Güç planı: prizdeyken uyku ve hazırda bekleme kapatıldı (ekransız sunucu).');
      else uyarilar.push(`Uyku ayarı değiştirilemedi: ${r.out}`);
    }
    const st = readState(inst);
    if (supervisorAlive(st)) {
      // Yeniden kurulum: hizmet zaten çalışıyor, yalnızca motorlar yeni plana geçer.
      sendCommand(inst, 'motorlar-yeniden-yukle');
      await waitState(inst, (s) => s.guncelleme > st.guncelleme, 10_000);
      log('Hizmet zaten çalışıyor; motorlar yeni plana göre yeniden yüklendi.');
    } else {
      log('');
      await installService(inst, account, log, { firewall: o.role !== 'tek' });
    }
  }

  // Model sunucuları, zincirler ve efor ayarlarını denetleyici Gateway hazır olunca kendisi tanımlar (yerel-saglama.ts);
  // burada yalnızca parola ve izinli ağlar yazılır. Hizmet yoksa Gateway çalışmıyor: ilk açılışta uygulanır.
  const networks = o.networks ?? [];
  if (o.service) {
    const oturum = o.adminPassword ? null : networks.length ? yerelYoneticiOturumu(inst) : null;
    if (o.adminPassword || oturum) {
      log('');
      const r = await provisionGateway({ url: `http://127.0.0.1:${gs.port}`, password: o.adminPassword, oturum, plan, networks, log, modeller: false });
      uyarilar.push(...r.uyarilar);
    }
    const imza = planImzasi(plan);
    const s = await waitState(inst, (s) => s.modelTanimi?.imza === imza || (!!s.modelTanimi?.hata && s.modelTanimi.zaman >= t0), 90_000);
    if (s?.modelTanimi?.imza === imza) log(plan ? 'Model sunucuları ve profil zincirleri Gateway\'e tanımlandı.' : 'Profil ayarları Gateway\'e yazıldı (model yok).');
    else uyarilar.push(`Model sunucuları Gateway'e tanımlanamadı${s?.modelTanimi?.hata ? `: ${s.modelTanimi.hata}` : ' (90 sn içinde bitmedi)'}. Sonra: yonga-kurulum modelleri-tanimla`);
  } else if (bekleyenSaglamaYaz(inst, { password: o.adminPassword, networks })) {
    log(`${o.adminPassword ? 'Yönetici parolası' : ''}${o.adminPassword && networks.length ? ' ve ' : ''}${networks.length ? `izinli ağlar (${networks.join(', ')})` : ''} Gateway ilk açıldığında uygulanacak.`);
  }

  if (o.service && plan && o.waitEngines !== false) {
    log('');
    await waitForMainModel(inst, plan, log);
    const st = readState(inst);
    if (st) for (const l of engineStatusLines(st)) log(`  ${l}`);
  }
  return { uyarilar, plan };
}

export function printHardware(log: Log, diskPath?: string): ReturnType<typeof detectHardware> {
  const hw = detectHardware(diskPath);
  for (const l of hardwareLines(hw)) log(l);
  return hw;
}
