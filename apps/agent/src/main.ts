#!/usr/bin/env node
// ajan — çevrimdışı gömülü C++ yazılım ajanı
//
//   ajan                      bu klasörde etkileşimli oturum
//   yonga "görev"              tek seferlik görev
//   yonga ui                   yerel arayüzü tarayıcıda aç (klasör seçimi, oturumlar, onay düğmeleri)
//   yonga geri-al [--zorla]    bu klasördeki son oturumun son değişikliklerini geri al
//   yonga oturumlar            bu klasördeki oturumları listele
//   yonga araclar              araç zinciri ve proje tespiti
//   yonga init                 YONGA.md taslağı
//   yonga guncelle             yeni sürümü Gateway'den kur (kurulum paketiyle kurulmuş kopyada)
//   yonga is …                 uzun arka plan işleri (baslat, liste, durum, izle, durdur, devam)
//   yonga incele […]           salt okunur kod inceleme (bulgu listesi)
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgentSession, cliModelleri, EFFORT_LABEL, gatewayTanisi, isEffort, listSessionIds, selectableModels, sessionInfoFromDisk } from '@yonga/core';
import type { AgentMode } from '@yonga/protocol';
import { runJobsCli } from './isler.ts';
import { runReview } from './incele.ts';
import { Home, isMode, VERSION, type UserConfig } from './home.ts';
import { runCli } from './cli.ts';
import { summaryLine } from './json-out.ts';
import { startUiServer } from './server.ts';
import { ajaniKapat, arkadaBaslat, calisanAjan, haberVer, istemciBasliklari } from './istemci.ts';
import { formatInspection, initYongaMd, InitError, inspectFolder } from './inspect.ts';
import { Install, PackageError, update } from '@yonga/kurulum';

const HELP = `yonga ${VERSION} — çevrimdışı gömülü C/C++ yazılım ajanı

Kullanım:
  yonga [görev]                 Bu klasörde oturum açar (görev verilirse tek seferlik çalışır)
  yonga ui                      Yerel arayüzü tarayıcıda açar (klasör seçimi, oturumlar)
  yonga geri-al [tur] [--zorla] Son oturumun dosya değişikliklerini geri alır
  yonga oturumlar               Bu klasördeki oturumları listeler
  yonga araclar [klasör]        Bulunan derleme/analiz araçlarını ve proje tespitini gösterir
  yonga init                    Bu klasöre YONGA.md taslağı yazar (hedef, komutlar, kurallar)
  yonga guncelle [kaynak]       Yeni sürümü Gateway'den (ya da paket klasöründen) kurar
  yonga is baslat "görev"       Uzun işi arka planda başlatır (terminal kapansa da sürer)
         [--efor derin] [--sure 12sa] [--mod otomatik]
  yonga is liste|durum|izle|durdur|devam [kimlik]
  yonga incele [yol…|--diff]    Salt okunur kod inceleme; bulgu listesi (--json, --profil <ad>)
  yonga modeller                Seçilebilen modeller ve hangi eforun varsayılanı oldukları

Seçenekler:
  --mod sor|otomatik|plan      İzin modu (varsayılan: config.json → "mod")
  --efor hizli|normal|yuksek|derin
                               Efor seviyesi (varsayılan: config.json → "efor")
  --model <ad>|otomatik        Modeli elle seç (yonga modeller); otomatik = efora göre; cli:<ad> = bu bilgisayardaki
                               harici CLI (cli.json; arayüzde "Bu bilgisayar" sayfası)
  --ek <dosya>                 Göreve dosya ekle: görsel, PDF, Word, Excel, metin (birden çok kez verilebilir)
  --json                       Başsız çıktı: satır başına bir JSON olay, son satır özet
  --devam [kimlik]             Son (veya verilen) oturumdan devam et
  --sunucu <adres>             Gateway adresi, ör. http://10.0.0.5:8780
  --dusunce                    Modelin düşünme metnini göster
  --port <n>                   yonga ui portu (varsayılan 8781)
  --acma                       yonga ui: tarayıcıyı otomatik açma
  --arka                       yonga ui: penceresiz, arka planda çalıştır (açıksa yalnızca tarayıcıyı açar)
  --kapat                      yonga ui: arka planda çalışan yerel ajanı kapat
  --surum, --yardim

Görev metninde @src/uart.c, @src/uart.c#10-40 ya da @src/ yazarsanız dosyanın, satırların ya da klasör listesinin
içeriği mesajla birlikte modele verilir.

Ayarlar: %USERPROFILE%\\.yonga\\config.json   Ortam: YONGA_SUNUCU, YONGA_HOME`;

function parseArgs(argv: string[]) {
  const flags = new Map<string, string | true>();
  const pos: string[] = [];
  /** `--ek <yol>` birden çok kez verilebilir. */
  const ekler: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=', 2) as [string, string | undefined];
      if (k === 'ek') {
        const yol = v ?? (argv[i + 1]?.startsWith('--') ? undefined : argv[++i]);
        if (yol) ekler.push(yol);
      } else if (v !== undefined) flags.set(k, v);
      else if (['mod', 'sunucu', 'port', 'oturum', 'efor', 'sure', 'profil', 'model', 'kok'].includes(k) && argv[i + 1] && !argv[i + 1]!.startsWith('--')) flags.set(k, argv[++i]!);
      else if (k === 'devam' && argv[i + 1] && /^\d{8}-\d{6}-[0-9a-f]{6}$/.test(argv[i + 1]!)) flags.set(k, argv[++i]!);
      else flags.set(k, true);
    } else if (a === '-h') flags.set('yardim', true);
    else pos.push(a);
  }
  return { flags, pos, ekler };
}

function openBrowser(url: string): void {
  try {
    if (process.platform === 'win32') spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch {
    /* tarayıcı açılamadı: adres zaten yazdırıldı */
  }
}

async function main(): Promise<number> {
  const { flags, pos, ekler } = parseArgs(process.argv.slice(2));
  if (flags.has('yardim') || flags.has('help') || pos[0] === 'yardim') {
    console.log(HELP);
    return 0;
  }
  if (flags.has('surum') || flags.has('version')) {
    console.log(VERSION);
    return 0;
  }

  const home = new Home();
  const overrides: Partial<UserConfig> = {};
  const sunucu = flags.get('sunucu');
  if (typeof sunucu === 'string') overrides.sunucu = sunucu;
  const modelFlag = flags.get('model');
  if (typeof modelFlag === 'string') overrides.model = modelFlag;
  const cfg = home.agentConfig(overrides);
  // Görev kipinde --json verildiyse kullanım hatası da özet satırıyla bildirilir (P4 son satırı okur).
  const usageError = (msg: string): number => {
    if (flags.has('json') && !['is', 'incele', 'ui'].includes(pos[0] ?? '')) {
      console.log(summaryLine({ ok: false, steps: 0, tokens: { prompt: 0, completion: 0 }, durationMs: 0, files: [], session: '', error: msg }));
    } else console.error(msg);
    return 2;
  };
  const modeFlag = flags.get('mod');
  if (modeFlag !== undefined && !isMode(modeFlag)) return usageError('Geçersiz --mod. Seçenekler: sor, otomatik, plan');
  const mode: AgentMode = isMode(modeFlag) ? modeFlag : home.config.mod;
  const effortFlag = flags.get('efor');
  if (effortFlag !== undefined && !isEffort(effortFlag)) return usageError('Geçersiz --efor. Seçenekler: hizli, normal, yuksek, derin');
  if (isEffort(effortFlag)) cfg.effort = effortFlag;
  const root = process.cwd();

  if (pos[0] === 'is') return runJobsCli({ home, root, args: pos.slice(1), flags, ekler });

  if (pos[0] === 'modeller') return listModels(cfg.server, home.dir, cfg.model ?? null, flags.has('json'));

  if (pos[0] === 'incele') {
    const profil = flags.get('profil');
    return runReview({
      home,
      cfg,
      root,
      targets: pos.slice(1),
      diff: flags.has('diff'),
      json: flags.has('json'),
      profile: typeof profil === 'string' ? profil : null,
      effort: isEffort(effortFlag) ? effortFlag : null,
    });
  }

  if (pos[0] === 'ui') {
    const portFlag = flags.get('port');
    const port = typeof portFlag === 'string' ? Number(portFlag) : home.config.port;
    const here = path.dirname(fileURLToPath(import.meta.url));
    // resolve: ortam değişkeni '/' ile verilse de sunucudaki yol karşılaştırması tutarlı olsun.
    const dist = path.resolve(process.env.YONGA_WEB_DIST ?? path.resolve(here, '../../web/dist'));
    const token = home.uiToken();
    const gelistirme = process.env.YONGA_GELISTIRME === '1';
    const adres = `http://127.0.0.1:${port}/?anahtar=${token}#/ajan`;

    if (flags.has('kapat')) {
      const c = await calisanAjan(port, token);
      const kok = flags.get('kok');
      if (!c || (typeof kok === 'string' && c.kok?.toLowerCase() !== path.resolve(kok).toLowerCase())) {
        console.log('Çalışan yerel ajan yok.');
        return 0;
      }
      if (c.mesgul && !flags.has('zorla')) {
        console.error('Yerel ajan şu anda bir görev yürütüyor; bitmesini bekleyin ya da --zorla ile kapatın.');
        return 1;
      }
      const ok = await ajaniKapat(port, token);
      console.log(ok ? 'Yerel ajan kapatıldı.' : 'Yerel ajan kapanmadı.');
      return ok ? 0 : 1;
    }

    // Zaten açık: ikinci kopya yerine o kullanılır. Güncelleme sonrası eski sürüm açık kaldıysa (boştaysa) yenisi başlar.
    if (!gelistirme) {
      const c = await calisanAjan(port, token);
      if (c && (c.surum === VERSION || c.mesgul || !(await ajaniKapat(port, token)))) {
        console.log(`Yonga yerel arayüzü zaten açık: http://127.0.0.1:${port} (sürüm ${c.surum})`);
        if (c.surum !== VERSION) console.log(`Yeni sürüm ${VERSION}, açık olan kapatılınca kullanılır: yonga ui --kapat`);
        if (!flags.has('acma')) openBrowser(adres);
        return 0;
      }
    }

    if (flags.has('arka')) {
      const ek = [...(typeof portFlag === 'string' ? ['--port', portFlag] : []), ...(typeof sunucu === 'string' ? ['--sunucu', sunucu] : []), '--arka-surec'];
      arkadaBaslat(home.dir, ek);
      const son = Date.now() + 30_000;
      while (Date.now() < son) {
        if (await calisanAjan(port, token)) {
          console.log(`Yonga yerel arayüzü arka planda çalışıyor: http://127.0.0.1:${port}   (kapatmak için: yonga ui --kapat)`);
          if (!flags.has('acma')) openBrowser(adres);
          return 0;
        }
        await new Promise((r) => setTimeout(r, 200));
      }
      console.error(`Yerel ajan başlatılamadı. Günlük: ${path.join(home.dir, 'yerel-ajan.log')}`);
      return 1;
    }

    let kapatIstendi: () => void = () => {};
    const srv = await startUiServer({
      home,
      cfg,
      port,
      token,
      webDist: existsSync(dist) ? dist : null,
      dev: gelistirme,
      defaultMode: mode,
      defaultEffort: cfg.effort,
      onKapat: () => kapatIstendi(),
    });
    console.log(`Yonga yerel arayüzü: ${srv.url}   (Gateway: ${cfg.server})`);
    // Arka planda çıktı günlük dosyasına gider: anahtar oraya yazılmaz.
    if (!flags.has('arka-surec')) {
      console.log(`Tarayıcıda açılmazsa bu adresi kullanın:\n  ${adres}`);
      console.log('Kapatmak için Ctrl+C.');
    }
    if (!flags.has('acma')) openBrowser(adres);
    const haberiKes = haberVer(cfg.server, istemciBasliklari(home.istemci()), port, VERSION, srv.sohbetSayisi);
    const surumIzle = flags.has('arka-surec') ? yeniSurumeGec(srv.mesgul) : null;
    await new Promise<void>((resolve) => {
      kapatIstendi = resolve;
      process.once('SIGINT', resolve);
      process.once('SIGTERM', resolve);
    });
    if (surumIzle) clearInterval(surumIzle);
    srv.close();
    await haberiKes();
    return 0;
  }

  if (pos[0] === 'araclar') {
    const target = pos[1] ? path.resolve(pos[1]) : root;
    console.log(formatInspection(await inspectFolder(target, cfg)));
    return 0;
  }

  if (pos[0] === 'init') {
    try {
      const r = await initYongaMd(root, cfg);
      console.log(r.content);
      console.log(`\n${r.file} oluşturuldu. Tahmin edilen bilgileri (özellikle "Hedef" ve "Komutlar") kontrol edip düzeltin.`);
      return 0;
    } catch (err) {
      if (err instanceof InitError) {
        console.error(err.message);
        return 1;
      }
      throw err;
    }
  }

  if (pos[0] === 'guncelle') {
    // Windows'ta fetch bağlantıları kapanırken process.exit() Node'u çökertiyor; bu komut kendiliğinden biter.
    softExit = true;
    const inst = Install.current();
    if (!inst) {
      console.error('Bu ajan kaynak klasöründen (geliştirme ortamı) çalışıyor; güncelleme yalnızca kurulum paketiyle kurulmuş kopyada yapılır.');
      return 1;
    }
    try {
      const r = await update({ inst, source: pos[1] ?? null, defaultServer: cfg.server, force: flags.has('zorla'), log: (s) => console.log(s) });
      if (r.changed) console.log('Yeni sürüm bir sonraki "yonga" komutunda geçerli olur. Açık "yonga ui" pencerelerini kapatıp yeniden açın.');
      return 0;
    } catch (err) {
      if (err instanceof PackageError) {
        console.error(err.message);
        return 1;
      }
      throw err;
    }
  }

  if (pos[0] === 'oturumlar') {
    const ids = listSessionIds(root);
    if (!ids.length) console.log('Bu klasörde oturum yok.');
    for (const id of ids.slice(0, 30)) {
      const info = sessionInfoFromDisk(root, id);
      console.log(`${id}  ${info?.mode.padEnd(8) ?? ''}  ${info?.title ?? ''}`);
    }
    return 0;
  }

  if (pos[0] === 'geri-al') {
    const id = typeof flags.get('oturum') === 'string' ? (flags.get('oturum') as string) : listSessionIds(root)[0];
    if (!id) {
      console.error('Bu klasörde oturum yok.');
      return 1;
    }
    const s = AgentSession.load(root, id, cfg, { emit: () => {}, askPermission: async () => ({ decision: 'hayir' }) });
    try {
      const t = pos[1] && /^\d+$/.test(pos[1]) ? Number(pos[1]) : undefined;
      const r = s.undo(t, flags.has('zorla'));
      console.log(r.restored.length ? `Geri alındı: ${r.restored.join(', ')}` : 'Geri alınan dosya yok.');
      if (r.conflicts.length) console.log(`Elle değiştirildiği için dokunulmadı (--zorla ile geri alınır): ${r.conflicts.join(', ')}`);
      return 0;
    } catch (err) {
      console.error((err as Error).message);
      return 1;
    }
  }

  const devam = flags.get('devam');
  return runCli({
    home,
    cfg,
    root,
    mode,
    resume: devam === undefined ? null : devam === true ? true : devam,
    once: pos.length ? pos.join(' ') : null,
    ekler,
    showReasoning: flags.has('dusunce'),
    json: flags.has('json'),
    effort: isEffort(effortFlag) ? effortFlag : null,
  });
}

/**
 * Arka planda çalışan yerel ajan, kurulum güncellenince (aktif sürüm değişince) boş bir anında yeni sürüme geçer:
 * kökteki yonga.cmd'yi başlatır, o da bu süreci kapatıp yenisini açar.
 */
function yeniSurumeGec(mesgul: () => boolean): NodeJS.Timeout | null {
  const inst = Install.current();
  if (!inst) return null;
  let denendi = '';
  const t = setInterval(() => {
    try {
      const aktif = inst.active();
      if (aktif === VERSION || aktif === denendi || mesgul()) return;
      denendi = aktif;
      const env = { ...process.env };
      for (const k of ['YONGA_PAKET_DIZINI', 'YONGA_KURULUM_KOKU', 'YONGA_ARACLAR', 'YONGA_WEB_DIST']) delete env[k];
      spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `""${path.join(inst.root, 'yonga.cmd')}" ui --arka --acma"`], {
        cwd: inst.root,
        detached: true,
        windowsHide: true,
        windowsVerbatimArguments: true,
        stdio: 'ignore',
        env,
      }).unref();
    } catch {
      /* güncelleme sürerken okunamayabilir; bir sonraki turda bakılır */
    }
  }, 30_000);
  t.unref();
  return t;
}

/** true ise süreç process.exit() ile değil, açık iş kalmayınca kendiliğinden biter (bkz. guncelle). */
let softExit = false;

main().then(
  (code) => {
    if (softExit) process.exitCode = code;
    else process.exit(code);
  },
  (err: Error) => {
    console.error(`ajan: ${err.message}`);
    if (softExit) process.exitCode = 1;
    else process.exit(1);
  },
);

/** yonga modeller: Gateway'deki seçilebilir modeller (GET /api/modeller) ve bu bilgisayardaki CLI kaynakları. */
async function listModels(server: string, cliDir: string, current: string | null, json: boolean): Promise<number> {
  const sunucudan = await selectableModels(server).catch(() => null);
  const cli = cliModelleri(cliDir).map((m) => ({ ...m, etiket: `${m.etiket} (bu bilgisayar)`, eforlar: [], durum: 'unknown', baglam: null }));
  if (!sunucudan && !cli.length) {
    console.error(`Model listesi alınamadı. ${await gatewayTanisi(server)}`);
    return 1;
  }
  if (!sunucudan && !json) console.error(`Sunucu modelleri alınamadı. ${await gatewayTanisi(server)}`);
  const list = [...(sunucudan ?? []), ...cli];
  if (json) {
    console.log(JSON.stringify(list));
    return 0;
  }
  if (!list.length) {
    console.log('Seçilebilen model yok (Gateway profillerinin zincirinde etkin sunucu yok).');
    return 0;
  }
  const w = Math.max(...list.map((m) => m.ad.length));
  for (const m of list) {
    const eforlar = m.eforlar.length ? `  varsayılan: ${m.eforlar.map((e) => EFFORT_LABEL[e as keyof typeof EFFORT_LABEL] ?? e).join(', ')}` : '';
    const baglam = m.baglam ? `  ${Math.round(m.baglam / 1024)}K` : '';
    const durum = m.durum === 'down' ? '  (yanıt vermiyor)' : '';
    console.log(`${m.ad === current ? '●' : ' '} ${m.ad.padEnd(w)}  ${m.etiket}${baglam}${eforlar}${durum}`);
  }
  console.log('');
  console.log(current ? `Seçili: ${current}. Efora dönmek için: --model otomatik` : 'Model efora göre seçiliyor. Elle seçmek için: --model <ad>, oturumda /model <ad>, ya da config.json → "model".');
  return 0;
}
