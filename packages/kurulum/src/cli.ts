// yonga-kurulum — kurulum, güncelleme, geri alma, sunucu görevi, paket üretimi.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { hasServer, Install } from './layout.ts';
import { PackageError } from './manifest.ts';
import { buildPackage, buildToolsPackage, createSigningKey, defaultKeyFile } from './paket.ts';
import { hasClient } from './layout.ts';
import { acilistaBaslat, baglantiKur, baslangicDurumu, menuKisayolu } from './baslangic.ts';
import { gucYetkisi } from './guc.ts';
import { installTools, repair, rollback, statusText, uninstall, update, userConfigDir, verifyInstall } from './install.ts';
import { bundledKatalog, suggestTier } from './katalog.ts';
import { buildEnginePackage, buildModelPackage, findPackages, installEngine, paketKlasoruDenetle, readSavedPlan } from './paketler.ts';
import { provisionGateway } from './saglama.ts';
import { bekleyenSaglamaYaz, parolaSifirla, planImzasi, saglananPlanYaz, yerelYoneticiOturumu } from './yerel-saglama.ts';
import { installWizard, parseNetworks, readPassword, WIZARD_VALUE_FLAGS } from './sihirbaz.ts';
import { printHardware, regeneratePlan, setupServer } from './sunucu-kur.ts';
import { modelleriYerlestir, parseAtamalar } from './model-yerlestir.ts';
import { detectHardware } from './donanim.ts';
import { buildDepsPackage, denetle, durumSatirlari, eksikleriKur, eksikZorunlular, NVIDIA_SESSIZ } from './bagimlilik.ts';
import { isAdmin, isWindows } from './win.ts';
import {
  engineCommand,
  gatewaySettings,
  installService,
  readState,
  runSupervisor,
  sendCommand,
  startService,
  stopSupervisor,
  supervisorAlive,
  uninstallService,
  waitState,
  type ServiceAccount,
} from './sunucu.ts';

const HELP = `yonga-kurulum — kurulum ve güncelleme

Kurulu sistemde:
  durum                               Sürümler, Gateway durumu, işlem geçmişi
  guncelle [paket | adres] [--zorla]  Yeni sürüme geçer. Sunucuda paket klasörü verilir; istemcide
                                      kaynak verilmezse yeni sürüm Gateway'den alınır.
  geri-al [sürüm] [--veri-geri-yukle] Önceki sürüme döner (son üç sürüm diskte tutulur)
  dogrula [sürüm]                     Dosyaları imzalı listeyle karşılaştırır
  onar <paket | adres>                Bozuk/eksik dosyaları aynı sürümün paketinden yeniden yazar
  araclar-kur <araç-paketi>           Araç paketini kurar (cppcheck, Arm GNU araç zinciri…)
  bagimliliklar [--kur --teslim <klasör>]
                                      Bağımlılıkları denetler (Windows, uygulama, VC++, NVIDIA sürücüsü,
                                      motor, modeller, araçlar); --kur ile eksikleri teslim diskinden kurar
  yerel-ajan [durum|ac|kapat]         Yerel ajanın terminalsiz açılması: Başlat menüsü kısayolu, sayfadaki
                                      "Yerel ajanı başlat" düğmesi, Windows oturumuyla arka planda başlama
  kaldir                              PATH, kısayol ve görev kayıtlarını siler (klasörü siz silersiniz)

Sunucu (Gateway + model motorları):
  hizmet-kur [--hesap ag-hizmeti|sistem]  Açılışta başlayan görev + güvenlik duvarı kuralı (yönetici)
  hizmet-kaldir                       Görevi ve kuralı kaldırır (yönetici)
  guc-yetkisi [kaldir]                İsteğe bağlı: İzleme ekranındaki güç kaydırıcısı "yetki yok" diyorsa
                                      sınırı uygulayacak yardımcı görevi kurar (yönetici, bir kez)
  hizmet-baslat | hizmet-durdur       Görevi başlatır / Gateway'i, motorları ve denetleyiciyi durdurur
  yeniden-baslat                      Gateway'i yeniden başlatır (denetleyici açık kalır)
  motor [durum]                       Model motorları (llama-server): durum, port, son hata
  motor yeniden-baslat|durdur|basla [ad]  Motoru (ad yoksa tümünü) yeniden başlatır / durdurur / başlatır
  motor yeniden-yukle                 sunucu\\motor\\motor.json değişikliğini uygular
  motor gunluk <ad>                   Motorun son günlük satırları
  donanim                             GPU, RAM, disk ve önerilen model katmanı
  modeller-kur [paket] [--katman K2] [--model-klasoru <klasör>] [--parola-dosyasi <dosya>]
                                      Model paketini kurar ve/veya katmanı değiştirir; motorları yeni plana
                                      geçirir ve Gateway'deki model sunucularını günceller. Paketsiz:
                                      planı sunucu\\motor\\yerel-ayar.json ile yeniden üretir (docs\\MODEL-AYARI.md)
  modeller-ekle <klasör|dosya>... [--model <rol>=<dosya>]... [--tasi] [--dene] [--katman K1.5]
                [--model-klasoru <klasör>] [--parola-dosyasi <dosya>]
                                      Bu bilgisayarda hazır model dosyalarını (GGUF) paketsiz alır: katalogdaki
                                      modelleri tanır, model klasörüne kopyalar (--tasi: taşır), planı yeniler.
                                      Katalogda olmayan dosya --model ile bir role verilir. Bütün rollerin
                                      modeli olması gerekmez; --dene yalnızca ne yapılacağını yazar
  motor-kur <paket>                  llama.cpp motorunu günceller (eski sürüm diskte kalır)
  modelleri-tanimla [--parola-dosyasi <dosya>] [--ag 192.168.1.0/24]
                                      Model sunucularını, zincirleri ve efor ayarlarını Gateway'e yeniden yazar
  parola-sifirla [--parola-dosyasi <dosya>]
                                      Unutulan yönetici parolasının yerine yenisini koyar (yalnızca sunucuda;
                                      açık yönetici oturumları kapanır, denetim kaydına yazılır)

Teslim diskinden ilk kurulum (KUR.cmd ya da paket klasöründeki kur.cmd; çift tıklayınca sihirbaz açılır):
  kur [--rol tek|sunucu|istemci] [--hedef <klasör>] [--sunucu <adres>] [--port <n>] [--motor-portu <n>]
      [--motor <paket>] [--modeller <paket>] [--katman K2] [--model-klasoru <klasör>]
      [--model-yolu <klasör|dosya>]... [--model <rol>=<dosya>]... [--tasi]
      [--parola-dosyasi <dosya>] [--ag <cidr,...>] [--hesap ag-hizmeti|sistem]
      [--hizmet-yok] [--uyku-acik] [--motor-bekleme-yok] [--path-yok] [--kisayol-yok] [--acilis-yok] [--evet]

Geliştirme bilgisayarında (depo kökünde):
  npm run paket [-- --kontrol-yok --derleme-yok --cikti <klasör> --uzerine-yaz]
  npm run paket:anahtar               İmza anahtarı oluşturur (bir kez; yedekleyin)
  npm run paket:araclar -- <klasör> --surum 2026.12.1
  npm run paket -- motor-paketi <llama.cpp klasörü> [--cuda 12.4] [--llama b13007]
                                      [--sd <sd.cpp klasörü> --sd-surum master-1278-f5917dd]
  npm run paket -- model-paketi --katman K2 <kaynak klasör...> [--katalog <dosya>]
  npm run paket:bagimliliklar -- --surum 2026.12.10 [--vc-redist <exe>|yok] [--nvidia <sürücü.exe>]
                                      [--nvidia-arg "-s -noreboot -noeula"]
  (motor-paketi VC++ çalışma zamanını Visual Studio'dan yerel kopya olarak ekler; --crt <klasör>|yok.
   --sd: görsel üretimi için stable-diffusion.cpp yayın klasörü, motor\gorsel\ altına girer)`;

const VALUE_FLAGS = new Set([...WIZARD_VALUE_FLAGS, 'yalniz-rol', 'cikti', 'anahtar', 'surum', 'paket', 'cuda', 'llama', 'katalog', 'teslim', 'vc-redist', 'nvidia', 'nvidia-arg', 'crt', 'sd', 'sd-surum']);

function parse(argv: string[]) {
  const flags = new Map<string, string | true>();
  /** Tekrarlanabilen bayrakların bütün değerleri (--model ana=… --model yuksek=…) */
  const coklu = new Map<string, string[]>();
  const pos: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=', 2) as [string, string | undefined];
      if (v !== undefined) flags.set(k, v);
      else if (VALUE_FLAGS.has(k) && argv[i + 1] !== undefined && !argv[i + 1]!.startsWith('--')) flags.set(k, argv[++i]!);
      else flags.set(k, true);
      const deger = flags.get(k);
      if (typeof deger === 'string') coklu.set(k, [...(coklu.get(k) ?? []), deger]);
    } else pos.push(a);
  }
  const str = (k: string) => (typeof flags.get(k) === 'string' ? (flags.get(k) as string) : null);
  return { flags, pos, str, has: (k: string) => flags.has(k), all: (k: string) => coklu.get(k) ?? [] };
}

const log = (s: string) => console.log(s);

function current(): Install {
  const inst = Install.current();
  if (!inst) throw new PackageError('Bu komut kurulu bir sistemde çalışır: <kurulum klasörü>\\yonga-kurulum.cmd');
  return inst;
}

async function cmdInstall(a: ReturnType<typeof parse>): Promise<number> {
  const packageDir = a.str('paket') ?? process.env.YONGA_PAKET_DIZINI;
  if (!packageDir) throw new PackageError('Paket klasörü bilinmiyor. kur.cmd dosyasını paket klasöründen çalıştırın.');
  return installWizard(a, path.resolve(packageDir), log);
}

function serverInstall(): Install {
  const inst = current();
  if (!hasServer(inst.info().rol)) throw new PackageError('Bu bir sunucu kurulumu değil.');
  return inst;
}

const networksOf = (a: ReturnType<typeof parse>) => (a.str('ag') ? parseNetworks(a.str('ag')!) : []);

/**
 * Kaydedilmiş planla Gateway'i şimdi yeniden ayarlar (model sunucuları, zincirler, efor; --ag ile izinli ağlar).
 * Kimlik: --parola-dosyasi verilmediyse yerel yönetici oturumu (Gateway veritabanı), yazılamazsa parola sorulur.
 * Plan yoksa (model kurulmamış) yalnızca ağlar ve efor ayarları yazılır.
 */
async function reprovision(inst: Install, a: ReturnType<typeof parse>, o: { modeller?: boolean } = {}): Promise<void> {
  const networks = networksOf(a);
  const st = readState(inst);
  if (!supervisorAlive(st) || !st?.hazir) {
    if (networks.length && bekleyenSaglamaYaz(inst, { networks })) log(`İzinli ağlar Gateway açılınca eklenecek: ${networks.join(', ')}`);
    log('Gateway çalışmıyor: başlatıldığında (yonga-sunucu.cmd ya da hizmet) model sunucuları kendiliğinden tanımlanır.');
    return;
  }
  const plan = readSavedPlan(inst);
  const oturum = a.str('parola-dosyasi') ? null : yerelYoneticiOturumu(inst);
  const password = oturum ? null : await readPassword(a, !!process.stdin.isTTY && !a.has('evet'), false);
  if (!oturum && !password) {
    log('Parola verilmedi; Gateway tanımları güncellenmedi. Sonra: yonga-kurulum modelleri-tanimla --parola-dosyasi <dosya>');
    return;
  }
  const r = await provisionGateway({ url: `http://127.0.0.1:${gatewaySettings(inst).port}`, password, oturum, plan, networks, log, modeller: o.modeller });
  if (o.modeller !== false) saglananPlanYaz(inst, planImzasi(plan));
  for (const u of r.uyarilar) log(`UYARI: ${u}`);
}

/**
 * Plan değişti (modeller-kur, modeller-ekle): denetleyici motorları yeni plana geçirir ve model sunucularını Gateway'e
 * kendisi tanımlar; burada sonucu beklenir. Gateway çalışmıyorsa açıldığında yapılır.
 */
async function applyPlan(inst: Install, a: ReturnType<typeof parse>): Promise<void> {
  const st = readState(inst);
  if (!supervisorAlive(st)) {
    await reprovision(inst, a);
    return;
  }
  const imza = planImzasi(readSavedPlan(inst));
  const t0 = new Date().toISOString();
  sendCommand(inst, 'motorlar-yeniden-yukle');
  log('Motorlar yeni plana geçiriliyor (ana model yüklenirken birkaç dakika yanıt gelmeyebilir).');
  const s = await waitState(inst, (s) => s.modelTanimi?.imza === imza || (!!s.modelTanimi?.hata && s.modelTanimi.zaman >= t0), 90_000);
  if (s?.modelTanimi?.imza === imza) log('Model sunucuları ve profil zincirleri Gateway\'e tanımlandı.');
  else if (s?.modelTanimi?.hata) log(`UYARI: model sunucuları tanımlanamadı: ${s.modelTanimi.hata}`);
  else log('UYARI: model sunucularının tanımlanması 90 sn içinde bitmedi; durum: yonga-kurulum durum, gerekirse: yonga-kurulum modelleri-tanimla');
  if (networksOf(a).length) await reprovision(inst, a, { modeller: false });
}

function repoRoot(): string {
  const r = path.resolve(import.meta.dirname, '..', '..', '..');
  if (process.env.YONGA_PAKET_DIZINI || !existsSync(path.join(r, 'package-lock.json'))) {
    throw new PackageError('Paket yalnızca geliştirme deposunda (npm run paket) üretilebilir.');
  }
  return r;
}

async function main(): Promise<number> {
  const a = parse(process.argv.slice(2));
  const cmd = a.pos[0];
  if (!cmd || cmd === 'yardim' || a.has('yardim') || a.has('help')) {
    console.log(HELP);
    return cmd ? 0 : 2;
  }
  switch (cmd) {
    case 'kur':
      return cmdInstall(a);

    case 'durum':
      console.log(statusText(current()));
      return 0;

    case 'guncelle': {
      const inst = current();
      await update({ inst, source: a.pos[1] ?? null, defaultServer: agentServer(), force: a.has('zorla'), log });
      return 0;
    }
    case 'geri-al':
      await rollback({ inst: current(), target: a.pos[1] ?? null, restoreData: a.has('veri-geri-yukle'), log });
      return 0;

    case 'dogrula':
      return (await verifyInstall(current(), log, a.pos[1])) ? 0 : 1;

    case 'onar':
      if (!a.pos[1]) throw new PackageError('Kaynak verin: yonga-kurulum onar <paket klasörü | Gateway adresi>');
      await repair({ inst: current(), source: a.pos[1], log });
      return 0;

    case 'araclar-kur':
      if (!a.pos[1]) throw new PackageError('Araç paketi klasörünü verin.');
      await installTools({ inst: current(), packageDir: a.pos[1], log });
      return 0;

    case 'yerel-ajan': {
      const inst = current();
      if (!hasClient(inst.info().rol)) throw new PackageError('Bu kurulumda ajan yok (yalnızca sunucu).');
      const islem = a.pos[1] ?? 'durum';
      if (!['durum', 'ac', 'kapat'].includes(islem)) throw new PackageError('Kullanım: yonga-kurulum yerel-ajan [durum|ac|kapat]');
      if (islem === 'ac') for (const r of [menuKisayolu(inst.root), baglantiKur(inst.root), acilistaBaslat(inst.root, true)]) if (!r.ok) throw new PackageError(r.out);
      if (islem === 'kapat') {
        const r = acilistaBaslat(inst.root, false);
        if (!r.ok) throw new PackageError(r.out);
      }
      const d = baslangicDurumu(inst.root);
      log(`Windows oturumuyla arka planda başlama: ${d.acilista ? 'açık' : 'kapalı'}`);
      log(`Sayfadaki "Yerel ajanı başlat" düğmesi:  ${d.baglanti ? 'kayıtlı' : 'kayıtlı değil (yonga-kurulum yerel-ajan ac)'}`);
      return 0;
    }
    case 'kaldir':
      await uninstall({ inst: current(), log });
      return 0;

    case 'bagimliliklar':
      return cmdDeps(a);

    case 'hizmet-kur': {
      const inst = current();
      if (!hasServer(inst.info().rol)) throw new PackageError('Bu bir sunucu kurulumu değil.');
      const acc = (a.str('hesap') ?? 'ag-hizmeti') as ServiceAccount;
      if (acc !== 'ag-hizmeti' && acc !== 'sistem') throw new PackageError('--hesap ag-hizmeti|sistem');
      await installService(inst, acc, log);
      return 0;
    }
    case 'hizmet-kaldir':
      await uninstallService(current(), log);
      return 0;
    case 'guc-yetkisi': {
      const inst = current();
      if (!hasServer(inst.info().rol)) throw new PackageError('Bu bir sunucu kurulumu değil.');
      gucYetkisi(inst, a.pos[1] === 'kaldir' ? 'kaldir' : 'kur', log);
      return 0;
    }
    case 'hizmet-baslat':
      await startService(current(), log);
      return 0;
    case 'hizmet-durdur':
      await stopSupervisor(current(), log);
      return 0;
    case 'yeniden-baslat': {
      const inst = current();
      if (!supervisorAlive(readState(inst))) throw new PackageError('Gateway (denetleyici) çalışmıyor.');
      const before = readState(inst)!.cocukPid;
      sendCommand(inst, 'yeniden-baslat');
      log('Yeniden başlatılıyor…');
      await new Promise((r) => setTimeout(r, 1500));
      const s = await waitState(inst, (s) => s.durum === 'calisiyor' && s.hazir && s.cocukPid !== before, 90_000);
      if (!s) throw new PackageError('Gateway 90 sn içinde hazır olmadı. yonga-kurulum durum ile günlüğe bakın.');
      log(`Gateway çalışıyor: sürüm ${s.surum}`);
      return 0;
    }
    case 'motor':
      return engineCommand(current(), a.pos.slice(1), log);
    case 'donanim': {
      const hw = printHardware(log, Install.current()?.root ?? path.parse(process.cwd()).root);
      const s = suggestTier(bundledKatalog(), hw);
      log(`\nÖnerilen model katmanı: ${s.katman.ad} — ${s.katman.baslik}`);
      for (const n of s.nedenler) log(`  ${n}`);
      for (const u of s.uyarilar) log(`  UYARI: ${u}`);
      return 0;
    }
    case 'modeller-kur': {
      if (a.pos[1]) paketKlasoruDenetle(path.resolve(a.pos[1]), 'model');
      const inst = serverInstall();
      const role = inst.info().rol === 'tek' ? 'tek' : 'sunucu';
      if (a.pos[1]) {
        await setupServer(inst, { role, modelsPackage: a.pos[1], modelDir: a.str('model-klasoru'), tier: a.str('katman'), service: false, log });
      } else if (!regeneratePlan(inst, a.str('katman'), log)) {
        throw new PackageError('Kurulu model paketi yok. Kullanım: yonga-kurulum modeller-kur <model paketi klasörü>');
      }
      await applyPlan(inst, a);
      return 0;
    }
    case 'modeller-ekle': {
      const inst = serverInstall();
      const kaynaklar = [...a.pos.slice(1), ...a.all('model-yolu')];
      const atamalar = parseAtamalar(a.all('model'));
      if (!kaynaklar.length && !atamalar.length) {
        throw new PackageError('Model klasörü ya da dosyası verin: yonga-kurulum modeller-ekle E:\\modeller [--model yuksek=E:\\x\\model.gguf] [--tasi]');
      }
      const dene = a.has('dene');
      const r = await modelleriYerlestir({ inst, kaynaklar, atamalar, modelDir: a.str('model-klasoru'), tasi: a.has('tasi'), katman: a.str('katman'), deneme: dene, log });
      if (dene) {
        log(`\nDeneme: dosyalara dokunulmadı. ${a.has('tasi') ? 'Taşınacak' : 'Kopyalanacak'}: ${r.dosyalar.filter((d) => d.durum === 'yeni').length} dosya.`);
        return 0;
      }
      log('');
      if (!regeneratePlan(inst, null, log)) throw new PackageError('Motor planı üretilemedi.');
      await applyPlan(inst, a);
      return 0;
    }
    case 'motor-kur': {
      const inst = serverInstall();
      if (!a.pos[1]) throw new PackageError('Motor paketi klasörünü verin: yonga-kurulum motor-kur <paket>');
      paketKlasoruDenetle(path.resolve(a.pos[1]), 'motor');
      const hw = detectHardware();
      const r = await installEngine({ inst, packageDir: a.pos[1], cuda: hw.gpular.length ? hw.cuda : null, log });
      inst.addHistory({ islem: 'motor', surum: r.surum, ...(r.onceki ? { onceki: r.onceki } : {}) });
      if (r.degisti && supervisorAlive(readState(inst))) {
        sendCommand(inst, 'motor-yeniden-baslat');
        log(`Motorlar ${r.surum} ile yeniden başlatılıyor. Durum: yonga-kurulum motor durum`);
      }
      if (r.onceki && r.onceki !== r.surum) log(`Geri dönmek için: ${path.join(inst.engineRoot, 'aktif')} dosyasına ${r.onceki} yazıp "yonga-kurulum motor yeniden-baslat".`);
      return 0;
    }
    case 'parola-sifirla': {
      const inst = serverInstall();
      const password = await readPassword(a, !!process.stdin.isTTY && !a.has('evet'), true);
      if (!password) throw new PackageError('Yeni parola gerekli: yonga-kurulum parola-sifirla --parola-dosyasi <dosya> (ilk satır)');
      if (!parolaSifirla(inst, password)) throw new PackageError('Gateway veritabanına yazılamadı. Komut istemini yönetici olarak açıp yeniden deneyin.');
      log('Yönetici parolası değiştirildi. Açık yönetici oturumları kapatıldı; web arayüzünde yeni parolayla giriş yapın.');
      if (a.str('parola-dosyasi')) log(`Parola dosyasını silin: ${a.str('parola-dosyasi')}`);
      return 0;
    }
    case 'modelleri-tanimla': {
      const inst = serverInstall();
      await reprovision(inst, a);
      return 0;
    }
    case 'denetleyici':
      return runSupervisor(current(), { task: a.has('gorev') });

    // ---------------------------------------------------------- geliştirme
    case 'paket': {
      const repo = repoRoot();
      await buildPackage({
        repo,
        outDir: path.resolve(a.str('cikti') ?? path.join(repo, 'dist', 'paket')),
        keyFile: a.str('anahtar') ?? defaultKeyFile(),
        checks: !a.has('kontrol-yok'),
        build: !a.has('derleme-yok'),
        overwrite: a.has('uzerine-yaz'),
        log,
      });
      return 0;
    }
    case 'araclar-paketi': {
      const repo = repoRoot();
      if (!a.pos[1] || !a.str('surum')) throw new PackageError('Kullanım: npm run paket:araclar -- <araç-klasörü> --surum 2026.12.1');
      await buildToolsPackage({
        source: path.resolve(a.pos[1]),
        version: a.str('surum')!,
        outDir: path.resolve(a.str('cikti') ?? path.join(repo, 'dist', 'paket')),
        keyFile: a.str('anahtar') ?? defaultKeyFile(),
        overwrite: a.has('uzerine-yaz'),
        log,
      });
      return 0;
    }
    case 'motor-paketi': {
      const repo = repoRoot();
      if (!a.pos[1]) throw new PackageError('Kullanım: npm run paket -- motor-paketi <llama.cpp klasörü> [--cuda 12.4] [--llama b13007]');
      // Değer alan bir bayrak listede yoksa değeri konumsal argümana kayar: sessizce yutmak yerine dur
      if (a.pos.length > 2) throw new PackageError(`motor-paketi: beklenmeyen argüman: ${a.pos.slice(2).join(' ')} (değer alan bir bayrağın değeri mi?)`);
      if (a.has('sd') && !a.str('sd')) throw new PackageError('--sd: stable-diffusion.cpp klasörünü verin.');
      await buildEnginePackage({
        source: path.resolve(a.pos[1]),
        llamaCpp: a.str('llama') ?? undefined,
        cuda: a.str('cuda') ?? undefined,
        crt: a.str('crt') === 'yok' ? null : (a.str('crt') ?? undefined),
        sd: a.str('sd') ? path.resolve(a.str('sd')!) : null,
        sdSurum: a.str('sd-surum') ?? undefined,
        outDir: path.resolve(a.str('cikti') ?? path.join(repo, 'dist', 'paket')),
        keyFile: a.str('anahtar') ?? defaultKeyFile(),
        overwrite: a.has('uzerine-yaz'),
        log,
      });
      return 0;
    }
    case 'model-paketi': {
      const repo = repoRoot();
      if (!a.str('katman') || !a.pos[1]) throw new PackageError('Kullanım: npm run paket -- model-paketi --katman K2 <kaynak klasör...> [--katalog <dosya>]');
      await buildModelPackage({
        sources: a.pos.slice(1).map((p) => path.resolve(p)),
        katman: a.str('katman')!,
        katalogFile: a.str('katalog') ?? undefined,
        outDir: path.resolve(a.str('cikti') ?? path.join(repo, 'dist', 'paket')),
        keyFile: a.str('anahtar') ?? defaultKeyFile(),
        overwrite: a.has('uzerine-yaz'),
        log,
      });
      return 0;
    }
    case 'bagimliliklar-paketi': {
      const repo = repoRoot();
      if (!a.str('surum')) throw new PackageError('Kullanım: npm run paket:bagimliliklar -- --surum 2026.12.10 [--vc-redist <exe>|yok] [--nvidia <sürücü.exe>]');
      const vc = a.str('vc-redist');
      await buildDepsPackage({
        surum: a.str('surum')!,
        vcRedist: vc === 'yok' ? null : vc ? path.resolve(vc) : undefined,
        nvidia: a.str('nvidia') ? path.resolve(a.str('nvidia')!) : null,
        nvidiaArgs: a.str('nvidia-arg') ? a.str('nvidia-arg')!.split(/\s+/).filter(Boolean) : NVIDIA_SESSIZ,
        outDir: path.resolve(a.str('cikti') ?? path.join(repo, 'dist', 'paket')),
        keyFile: a.str('anahtar') ?? defaultKeyFile(),
        overwrite: a.has('uzerine-yaz'),
        log,
      });
      return 0;
    }
    case 'anahtar-olustur': {
      const k = createSigningKey(a.str('anahtar') ?? defaultKeyFile());
      log(`İmza anahtarı oluşturuldu: ${k.file}`);
      log(`Parmak izi: ${k.fingerprint}`);
      log('');
      log('Bu dosyayı güvenli bir yere (ör. iki ayrı USB belleğe) yedekleyin. Kaybolursa yeni anahtarla üretilen');
      log('paketleri mevcut kurulumlar doğrulayamaz; her bilgisayarda yeniden kurulum gerekir.');
      log('Parmak izini kurulum yapacak kişilere ayrı bir kanalla (kâğıt, e-posta) iletin.');
      return 0;
    }
    default:
      console.error(`Bilinmeyen komut: ${cmd}\n`);
      console.log(HELP);
      return 2;
  }
}

/** bagimliliklar [--kur] [--teslim <klasör>]: denetim tablosu; --kur ile eksikleri teslim diskinden kurar. */
async function cmdDeps(a: ReturnType<typeof parse>): Promise<number> {
  const inst = current();
  const teslim = a.str('teslim');
  if (a.has('kur') && !teslim) throw new PackageError('Kaynak paketlerin klasörünü verin: yonga-kurulum bagimliliklar --kur --teslim <teslim diski>');
  if (teslim && !existsSync(teslim)) throw new PackageError(`Klasör yok: ${teslim}`);
  const ortam = {
    rol: inst.info().rol,
    inst,
    paketler: teslim ? findPackages(path.resolve(teslim)) : [],
    donanim: detectHardware(),
    yonetici: isWindows ? isAdmin() : true,
  };
  let ds = await denetle(ortam);
  if (a.has('kur')) {
    const r = await eksikleriKur(ortam, log);
    for (const x of r.atlanan) log(`Atlandı: ${x.ad} — ${x.neden}`);
    if (r.kurulan.length) log(`Kurulan: ${r.kurulan.join(', ')}`);
    if (hasServer(ortam.rol) && supervisorAlive(readState(inst))) {
      if (r.motorDegisti) {
        sendCommand(inst, 'motor-yeniden-baslat');
        log('Motorlar yeni motorla yeniden başlatılıyor.');
      } else if (r.modellerDegisti || r.kurulan.includes('vc-calisma-zamani') || r.kurulan.includes('nvidia-surucu')) {
        sendCommand(inst, 'motor-yeniden-baslat');
        log('Motorlar yeniden başlatılıyor.');
      }
    }
    if (r.yenidenBaslatma) log('Kurulan bir sistem bileşeni yeniden başlatma istiyor: bilgisayarı yeniden başlatın.');
    ds = r.durumlar;
    log('');
  }
  for (const l of durumSatirlari(ds)) log(l);
  const eksik = eksikZorunlular(ds);
  if (eksik.length && !a.has('kur')) log(`\n${eksik.length} zorunlu bağımlılık eksik. Teslim diskinden kurmak için (yönetici): yonga-kurulum bagimliliklar --kur --teslim <teslim diski>`);
  return eksik.length ? 1 : 0;
}

/** İstemcide varsayılan güncelleme kaynağı: ajan ayarlarındaki Gateway adresi. */
function agentServer(): string | undefined {
  if (process.env.YONGA_SUNUCU) return process.env.YONGA_SUNUCU;
  try {
    const dir = userConfigDir();
    const c = JSON.parse(readFileSync(path.join(dir, 'config.json'), 'utf8')) as { sunucu?: string };
    return c.sunucu;
  } catch {
    return undefined;
  }
}

// process.exit() yerine exitCode: Windows'ta fetch bağlantıları kapanırken process.exit() çağrılırsa Node
// "UV_HANDLE_CLOSING" iddia hatasıyla çöküyor (denendi). Süreç, açık iş kalmayınca kendiliğinden biter.
main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: Error) => {
    console.error(err instanceof PackageError ? `\nHATA: ${err.message}` : `\nHATA: ${err.stack ?? err.message}`);
    process.exitCode = 1;
  },
);
