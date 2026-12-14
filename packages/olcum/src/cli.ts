#!/usr/bin/env node
// yonga-olcum: ölçüm düzeneği komut satırı.  node packages/olcum/src/cli.ts <komut> [seçenekler]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ajanAyariAraclari, ajanAyariSunucu, aracBayraklari, araclariBul, type AracSeti } from './araclar.ts';
import { ArgumanHatasi, argumanlariAyristir, boyutListesi, sayiListesi, type Argumanlar } from './argv.ts';
import { setiDogrula } from './dogrula.ts';
import { gorevKosusu, OnayGerekli, varsayilanAjan } from './gorev.ts';
import { EFORLAR, varsayilanSet } from './gorevSet.ts';
import { hedefCoz } from './hedef.ts';
import { hizOlc, varsayilanKaynaklar } from './hiz.ts';
import { jsonAl, modelUcu } from './http.ts';
import { karsilastirMarkdown, kosuOku } from './rapor.ts';
import { sahteModelBaslat, type SahteYanit } from './sahte.ts';

const YARDIM = `yonga-olcum — ölçüm düzeneği

Kullanım: yonga-olcum <komut> [seçenekler]     (depoda: npm run olcum -- <komut> …)

Komutlar
  hiz           OpenAI uyumlu bir ucun hızını ölçer (ilk token, istem işleme, üretim, eşzamanlı verim)
  gorev         Görev setini bir hedefe karşı ajanla koşturur, puanlar, rapor yazar
  dogrula-set   Görevlerin kendisini sınar: başlangıç kalmalı, başvuru çözümü geçmeli
  karsilastir   Birden çok görev koşusunu yan yana tabloya döker
  sahte-model   Sahte OpenAI uyumlu sunucu (model/GPU olmadan düzeneği denemek için)

hiz
  --hedef <taban-url>        ör. http://127.0.0.1:8800 (llama-server), http://127.0.0.1:8780 (Gateway), …/v1
  --model <ad>               istekteki model adı (verilmezse /v1/models'taki ilk model)
  --anahtar-env <DEGISKEN>   Bearer anahtarının okunacağı ortam değişkeni (anahtar yazılmaz, kaydedilmez)
  --baglam 1k,8k,32k,64k     istem boyları (token)            [1k,8k,32k]
  --eszamanli 1,2,4          eşzamanlı istek sayıları           [1,2]
  --tekrar 3                 her hücre için tekrar (ortanca)    [3]
  --uretim 256               istek başına üretilecek token      [256]
  --kaynak <klasör>          istem için kod klasörü (tekrarlanabilir; varsayılan: depodaki C/C++ ve TS kaynakları)
  --govde '<json>'           istek gövdesine eklenecek alanlar, ör. '{"chat_template_kwargs":{"enable_thinking":false}}'
  --zaman-asimi 600          tek istek zaman aşımı (sn)
  --cikti <klasör>           sonuç klasörü                       [olcum-sonuclari]

gorev
  --hedef profil:<ad> | profil:otomatik | ollama:<model> | openai:<url>#<model> | claude:<model-id> | claude-code[:<model-id>]
  --set <klasör>             görev seti (varsayılan: OLCUM_SET → ./olcum/gorevler → packages/olcum/gorevler)
  --filtre a,b               alan, kimlik, tür, z1/z2/z3, önek ya da glob (tekrarlanabilir)
  --tekrar 1                 her görevi kaç kez koştur
  --efor hizli|normal|yuksek|derin   (verilmezse görevin kendi eforu)
  --paralel 1                aynı anda koşan görev (yerel modelde 1 önerilir)
  --onay                     ücretli hedeflerde (claude, claude-code) çağrıya izin ver
  --butce-usd <n>            ücretli koşuda harcama tavanı; aşılınca kalan görevler atlanır
  --baglam <token>           ajana bildirilecek bağlam (varsayılan: claude 200000, diğerleri 32768)
  --anahtar-env <DEGISKEN>   openai: hedefi için Bearer anahtarının ortam değişkeni
  --gateway <url>            profil: hedefi için Gateway  (varsayılan: ajan ayarı → http://127.0.0.1:8780)
  --ollama-url <url>         [http://127.0.0.1:11434/v1]
  --ollama-num-ctx <n>       Ollama isteğine options.num_ctx ekler (bkz. uyarı: sunucu tarafı ayar gerekir)
  --claude-yedek             Anthropic sunucu tarafı yedek modeli aç (fallbacks:"default"; varsayılan kapalı)
  --yonga <dosya>             ajan giriş dosyası  [OLCUM_YONGA → kurulu paketteki ajan → apps/agent/src/main.ts]
  --maks-adim <n>            ajanın tur başına model çağrısı sınırı
  --sure-carpani 1           görev sureSn değerlerini çarp (yavaş donanım için)
  --sakla                    geçici çalışma klasörlerini silme
  --cikti <klasör>           [olcum-sonuclari]

dogrula-set
  --set <klasör>  --filtre …  --paralel 2  --ayrinti (başarısız adımların çıktısı)  --sakla
  Çıkış kodu: bozuk ya da geçersiz görev varsa 1.

karsilastir <kosu.json|koşu klasörü> <…> [--cikti dosya.md]

sahte-model [--port 8899] [--senaryo dosya.json] [--llama] [--gecikme-ms 0] [--ilk-gecikme-ms 0]
  Senaryo: [{"icerik":"…"}, {"araclar":[{"ad":"write_file","argumanlar":{…}}]}, …] — sırayla verilir, son yanıt tekrarlanır.

Araçlar (gorev, dogrula-set)
  --arac <kimlik>=<yol>      ör. --arac cppcheck=D:/araclar/cppcheck/cppcheck.exe (tekrarlanabilir)
  --ajan-ayar <config.json>  araç yollarını bu ajan ayarından al (varsayılan: YONGA_HOME/.yonga config.json)
  Yer tutucular: {clang} {clang++} {cppcheck} {qemu-system-arm} {cmake} {ninja} {python} {node} {exe} {ortak}

Çıkış kodları: 0 tamam · 1 hata/bozuk görev · 2 kullanım hatası · 3 onay gerekli (ücretli hedef, --onay yok)`;

const DEGERLI = [
  'hedef',
  'model',
  'anahtar-env',
  'baglam',
  'eszamanli',
  'tekrar',
  'uretim',
  'kaynak',
  'govde',
  'zaman-asimi',
  'cikti',
  'set',
  'filtre',
  'efor',
  'paralel',
  'butce-usd',
  'gateway',
  'ollama-url',
  'ollama-num-ctx',
  'ajan',
  'maks-adim',
  'sure-carpani',
  'arac',
  'ajan-ayar',
  'port',
  'senaryo',
  'gecikme-ms',
  'ilk-gecikme-ms',
] as const;

const log = (s: string) => process.stdout.write(`${s}\n`);
const hataYaz = (s: string) => process.stderr.write(`${s}\n`);

function pozitifTam(a: Argumanlar, ad: string, d: number): number {
  const n = a.num(ad, d)!;
  if (!Number.isInteger(n) || n < 1) throw new ArgumanHatasi(`--${ad} pozitif bir tam sayı olmalı.`);
  return n;
}

async function aracSeti(a: Argumanlar): Promise<AracSeti> {
  const ayar = a.str('ajan-ayar');
  const ov = { ...ajanAyariAraclari(ayar), ...aracBayraklari(a.list('arac', false)) };
  return araclariBul(ov);
}

function aracOzeti(arac: AracSeti): string {
  return Object.keys(arac.yollar)
    .sort()
    .map((k) => `${k}${arac.surumler[k] ? ` ${arac.surumler[k]}` : ''}`)
    .join(', ');
}

// ---------------------------------------------------------------- hiz

async function hizKomutu(a: Argumanlar): Promise<number> {
  const hedef = a.str('hedef');
  if (!hedef) throw new ArgumanHatasi('hiz: --hedef <taban-url> gerekli (ör. http://127.0.0.1:8800).');
  const anahtarEnv = a.str('anahtar-env');
  const anahtar = anahtarEnv ? process.env[anahtarEnv] : undefined;
  if (anahtarEnv && !anahtar) throw new ArgumanHatasi(`--anahtar-env ${anahtarEnv}: ortam değişkeni boş.`);
  let model = a.str('model');
  if (!model) {
    const r = await jsonAl(modelUcu(hedef), { zamanAsimiMs: 10_000, ...(anahtar ? { headers: { authorization: `Bearer ${anahtar}` } } : {}) });
    const d = (r?.json as { data?: { id?: string }[] } | undefined)?.data;
    model = d?.[0]?.id;
    if (!model) throw new ArgumanHatasi('--model verilmedi ve uç /v1/models ile model bildirmedi.');
    log(`Model: ${model} (/v1/models)`);
  }
  let govdeEk: Record<string, unknown> | undefined;
  const g = a.str('govde');
  if (g) {
    try {
      govdeEk = JSON.parse(g) as Record<string, unknown>;
    } catch {
      throw new ArgumanHatasi('--govde geçerli bir JSON nesnesi olmalı.');
    }
  }
  const kaynak = a.list('kaynak', false);
  const { mdDosyasi, jsonDosyasi } = await hizOlc({
    hedef,
    model,
    ...(anahtar ? { anahtar } : {}),
    baglamlar: boyutListesi(a.str('baglam', '1k,8k,32k')!),
    eszamanli: sayiListesi(a.str('eszamanli', '1,2')!),
    tekrar: pozitifTam(a, 'tekrar', 3),
    uretim: pozitifTam(a, 'uretim', 256),
    cikti: path.resolve(a.str('cikti', 'olcum-sonuclari')!),
    kaynak: kaynak.length ? kaynak.map((k) => path.resolve(k)) : varsayilanKaynaklar(),
    ...(govdeEk ? { govdeEk } : {}),
    zamanAsimiMs: pozitifTam(a, 'zaman-asimi', 600) * 1000,
    log,
  });
  log('');
  log(readFileSync(mdDosyasi, 'utf8'));
  log(`Yazıldı: ${mdDosyasi}`);
  log(`         ${jsonDosyasi}`);
  return 0;
}

// ---------------------------------------------------------------- gorev

async function gorevKomutu(a: Argumanlar): Promise<number> {
  const spec = a.str('hedef');
  if (!spec) throw new ArgumanHatasi('gorev: --hedef gerekli (profil:<ad> | ollama:<model> | openai:<url>#<model> | claude:<model-id> | claude-code).');
  const ayar = a.str('ajan-ayar');
  const gateway = a.str('gateway') ?? ajanAyariSunucu(ayar) ?? undefined;
  const ollamaUrl = a.str('ollama-url');
  const hedef = hedefCoz(spec, { ...(gateway ? { gateway } : {}), ...(ollamaUrl ? { ollamaUrl } : {}) });
  const efor = a.str('efor');
  if (efor && !(EFORLAR as readonly string[]).includes(efor)) throw new ArgumanHatasi(`--efor: ${EFORLAR.join(' | ')}`);
  const arac = await aracSeti(a);
  log(`Araçlar: ${aracOzeti(arac) || '—'}`);
  const set = path.resolve(a.str('set') ?? varsayilanSet());
  const baglam = a.num('baglam');
  const ollamaNumCtx = a.num('ollama-num-ctx');
  const butceUsd = a.num('butce-usd');
  const maksAdim = a.num('maks-adim');
  const anahtarEnv = a.str('anahtar-env');
  try {
    const { kosu, klasor } = await gorevKosusu({
      set,
      filtre: a.list('filtre'),
      tekrar: pozitifTam(a, 'tekrar', 1),
      ...(efor ? { efor } : {}),
      paralel: pozitifTam(a, 'paralel', 1),
      onay: a.has('onay'),
      hedef,
      ajan: path.resolve(a.str('ajan') ?? varsayilanAjan()),
      cikti: path.resolve(a.str('cikti', 'olcum-sonuclari')!),
      sureCarpani: a.num('sure-carpani', 1)!,
      sakla: a.has('sakla'),
      arac,
      ...(baglam ? { baglam } : {}),
      ...(anahtarEnv ? { anahtarEnv } : {}),
      ...(a.has('claude-yedek') ? { claudeYedek: true } : {}),
      ...(ollamaNumCtx ? { ollamaNumCtx } : {}),
      ...(butceUsd ? { butceUsd } : {}),
      ...(maksAdim ? { maksAdim } : {}),
      log,
    });
    const basari = kosu.sonuclar.filter((s) => s.basari).length;
    log('');
    log(`Bitti: ${basari}/${kosu.sonuclar.length} başarılı${kosu.maliyetUsd !== null ? ` · maliyet $${kosu.maliyetUsd.toFixed(2)}` : ''}`);
    log(`Rapor: ${path.join(klasor, 'rapor.md')}`);
    return 0;
  } catch (e) {
    if (e instanceof OnayGerekli) {
      const t = e.tahmin;
      hataYaz(e.message);
      hataYaz('');
      hataYaz(`Tahmini maliyet (${t.gorevSayisi} görev × tekrar = ${t.kosuSayisi} koşu, ~${(t.istem / 1e6).toFixed(1)}M istem + ~${(t.uretim / 1e6).toFixed(2)}M üretim token):`);
      hataYaz(`  önbellek tutarsa (olağan):  ${t.onbellekliUsd === null ? 'fiyat bilinmiyor' : `~$${t.onbellekliUsd.toFixed(2)}`}`);
      hataYaz(`  önbellek hiç tutmazsa:      ${t.onbelleksizUsd === null ? 'fiyat bilinmiyor' : `~$${t.onbelleksizUsd.toFixed(2)}`}`);
      hataYaz('Kaba tahmindir (zorluğa göre sabit token varsayımı); gerçek tutar rapora yazılır. Tavan için --butce-usd kullanın.');
      return 3;
    }
    throw e;
  }
}

// ---------------------------------------------------------------- dogrula-set

async function dogrulaKomutu(a: Argumanlar): Promise<number> {
  const arac = await aracSeti(a);
  log(`Araçlar: ${aracOzeti(arac) || '—'}`);
  const set = path.resolve(a.str('set') ?? varsayilanSet());
  log(`Set: ${set}`);
  const sonuclar = await setiDogrula(set, a.list('filtre'), arac, { paralel: pozitifTam(a, 'paralel', 2), ayrinti: a.has('ayrinti'), sakla: a.has('sakla'), log });
  const say = (d: string) => sonuclar.filter((s) => s.durum === d).length;
  log('');
  log(`Özet: ${say('tamam')} tamam, ${say('bozuk')} bozuk, ${say('gecersiz')} geçersiz, ${say('atlandi')} atlandı (araç yok) — toplam ${sonuclar.length}`);
  const bozuk = sonuclar.filter((s) => s.durum === 'bozuk' || s.durum === 'gecersiz');
  if (bozuk.length) {
    log('Bozuk görevler:');
    for (const s of bozuk) log(`  - ${s.id}: ${s.sorunlar.join('; ')}`);
  }
  const cikti = a.str('cikti');
  if (cikti) {
    mkdirSync(path.dirname(path.resolve(cikti)), { recursive: true });
    writeFileSync(path.resolve(cikti), JSON.stringify({ arac: 'yonga-olcum dogrula-set', tarih: new Date().toISOString(), set, araclar: arac.surumler, sonuclar }, null, 2));
    log(`Yazıldı: ${path.resolve(cikti)}`);
  }
  return bozuk.length ? 1 : 0;
}

// ---------------------------------------------------------------- karsilastir

function karsilastirKomutu(a: Argumanlar): number {
  if (a.pos.length < 1) throw new ArgumanHatasi('karsilastir: en az bir koşu (kosu.json ya da koşu klasörü) verin.');
  const md = karsilastirMarkdown(a.pos.map((p) => kosuOku(path.resolve(p))));
  const cikti = a.str('cikti');
  if (cikti) {
    mkdirSync(path.dirname(path.resolve(cikti)), { recursive: true });
    writeFileSync(path.resolve(cikti), md);
    log(`Yazıldı: ${path.resolve(cikti)}`);
  } else log(md);
  return 0;
}

// ---------------------------------------------------------------- sahte-model

async function sahteKomutu(a: Argumanlar): Promise<number> {
  const f = a.str('senaryo');
  const senaryo = f ? (JSON.parse(readFileSync(path.resolve(f), 'utf8')) as SahteYanit[]) : undefined;
  if (senaryo && !Array.isArray(senaryo)) throw new ArgumanHatasi('--senaryo: yanıt dizisi içeren bir JSON dosyası olmalı.');
  const s = await sahteModelBaslat({
    port: a.num('port', 8899)!,
    ...(senaryo ? { senaryo } : {}),
    llama: a.has('llama'),
    parcaGecikmeMs: a.num('gecikme-ms', 0)!,
    ilkGecikmeMs: a.num('ilk-gecikme-ms', 0)!,
  });
  log(`Sahte model: ${s.url}/v1  (Ctrl+C ile durdur)`);
  await new Promise<void>((resolve) => {
    const dur = () => void s.kapat().then(resolve);
    process.once('SIGINT', dur);
    process.once('SIGTERM', dur);
  });
  log(`${s.istekler.length} istek alındı.`);
  return 0;
}

// ---------------------------------------------------------------- giriş

export async function main(argv: string[]): Promise<number> {
  let a: Argumanlar;
  try {
    a = argumanlariAyristir(argv, DEGERLI);
  } catch (e) {
    hataYaz((e as Error).message);
    return 2;
  }
  const komut = a.pos.shift();
  if (!komut || komut === 'yardim' || komut === 'help' || a.has('yardim') || a.has('help')) {
    log(YARDIM);
    return komut || a.has('yardim') || a.has('help') ? 0 : 2;
  }
  try {
    switch (komut) {
      case 'hiz':
        return await hizKomutu(a);
      case 'gorev':
        return await gorevKomutu(a);
      case 'dogrula-set':
        return await dogrulaKomutu(a);
      case 'karsilastir':
        return karsilastirKomutu(a);
      case 'sahte-model':
        return await sahteKomutu(a);
      default:
        hataYaz(`Bilinmeyen komut: ${komut}\n`);
        log(YARDIM);
        return 2;
    }
  } catch (e) {
    if (e instanceof ArgumanHatasi) {
      hataYaz(e.message);
      return 2;
    }
    hataYaz(`Hata: ${(e as Error).message}`);
    if (process.env.OLCUM_AYRINTI) hataYaz(String((e as Error).stack));
    return 1;
  }
}

const dogrudan = !!process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (dogrudan) process.exitCode = await main(process.argv.slice(2));
