// Saf işlevler: komut satırı, yer tutucular, puanlama, inceleme F1, korunan glob, görev tanımı, hedef, maliyet.
import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { komutHazirla, kullanilanAraclar, yerTutuculariCoz, type AracSeti } from '../src/araclar.ts';
import { argumanlariAyristir, boyutListesi, sayiListesi } from '../src/argv.ts';
import { komutBol } from '../src/calistir.ts';
import { claudeEforu, maliyet, maliyetTahmini } from '../src/claude.ts';
import { filtreEslesir, globRegExp, korunanMi, setYukle, tanimDenetle, type GorevTanimi } from '../src/gorevSet.ts';
import { dosyaEtiketi, hedefCoz, ucretliMi } from '../src/hedef.ts';
import { kaynakDosyalari } from '../src/kalite.ts';
import { adimDegerlendir, adimlariPuanla, bulgulariPuanla, testSatirlari } from '../src/puan.ts';

const WIN = process.platform === 'win32';
const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const arac: AracSeti = {
  yollar: { clang: 'C:/LLVM/bin/clang.exe', 'clang++': 'C:/LLVM/bin/clang++.exe', python: 'C:/Program Files/Python314/python.exe', node: process.execPath },
  surumler: {},
  pathOnu: [],
};

describe('argv', () => {
  it('değerli bayraklar, = biçimi, tekrar ve virgül', () => {
    const a = argumanlariAyristir(['gorev', '--hedef', 'ollama:x', '--filtre=isr,dsp', '--filtre', 'z1', '--onay', '--arac', 'a=C:/x,y.exe'], ['hedef', 'filtre', 'arac']);
    assert.deepEqual(a.pos, ['gorev']);
    assert.equal(a.str('hedef'), 'ollama:x');
    assert.deepEqual(a.list('filtre'), ['isr', 'dsp', 'z1']);
    assert.deepEqual(a.list('arac', false), ['a=C:/x,y.exe']);
    assert.ok(a.has('onay'));
    assert.throws(() => argumanlariAyristir(['--hedef'], ['hedef']));
  });
  it('boyut ve sayı listeleri', () => {
    assert.deepEqual(boyutListesi('1k,8k, 32768'), [1024, 8192, 32768]);
    assert.deepEqual(sayiListesi('1,2,4'), [1, 2, 4]);
    assert.throws(() => boyutListesi('8x'));
    assert.throws(() => sayiListesi('0'));
  });
});

describe('komut ve yer tutucular', () => {
  it('komutBol tırnaklara uyar, ters bölü kaçış değildir', () => {
    assert.deepEqual(komutBol('{clang} -DX="a b" "C:\\Program Files\\x.c" -o t{exe}'), ['{clang}', '-DX=a b', 'C:\\Program Files\\x.c', '-o', 't{exe}']);
    assert.deepEqual(komutBol("a 'b c' d"), ['a', 'b c', 'd']);
  });
  it('argv kipi: yer tutucu belirteç içinde, tırnaksız tam yol', () => {
    const r = komutHazirla('{python} {ortak}/kontrol.py ./gizli_test{exe} --x', arac, { ortak: 'D:/set/_ortak' });
    assert.equal(r.kabuk, undefined);
    assert.deepEqual(r.argv, ['C:/Program Files/Python314/python.exe', 'D:/set/_ortak/kontrol.py', `./gizli_test${WIN ? '.exe' : ''}`, '--x']);
    assert.deepEqual(r.eksik, []);
    assert.match(r.gosterim, /^"C:\/Program Files\/Python314\/python.exe" /);
  });
  it('eksik araçlar ve _ortak', () => {
    const r = komutHazirla('{cppcheck} --enable=all {ortak}/x src', arac);
    assert.deepEqual(r.eksik.sort(), ['cppcheck', 'ortak']);
    assert.equal(r.argv![0], 'cppcheck');
  });
  it('kabuk işleci varsa kabuk kipi (yollar tırnaklı)', () => {
    const r = komutHazirla('{python} a.py && {clang} b.c', arac);
    assert.equal(r.argv, undefined);
    assert.equal(r.kabuk, `${WIN ? '"C:/Program Files/Python314/python.exe"' : "'C:/Program Files/Python314/python.exe'"} a.py && C:/LLVM/bin/clang.exe b.c`);
    // Tırnak içindeki && işleç sayılmaz.
    assert.ok(komutHazirla('{node} -e "1 && 2"', arac).argv);
  });
  it('yerTutuculariCoz ve kullanilanAraclar', () => {
    assert.equal(yerTutuculariCoz('{clang++} x.cpp -o y{exe} {bilinmeyen}', arac).komut, `C:/LLVM/bin/clang++.exe x.cpp -o y${WIN ? '.exe' : ''} {bilinmeyen}`);
    assert.deepEqual(kullanilanAraclar('{clang} a && {qemu-system-arm} -M x {exe} {clang}'), ['clang', 'qemu-system-arm']);
  });
});

describe('puanlama', () => {
  const adim = (ad: string, komut = 'x') => ({ ad, komut, zamanAsimiSn: 10 });
  const sonuc = (cikis: number, cikti: string) => ({ cikis, cikti, sureMs: 5, zamanAsimi: false });

  it('TEST/SONUC satırları (son SONUC geçerli, ANSI ve CRLF temizlenir)', () => {
    const t = testSatirlari('TEST a GECTI\r\n\x1b[32mTEST b KALDI\x1b[0m\nSONUC 0/9\nSONUC 1/2\n');
    assert.deepEqual(t, { gecen: 1, toplam: 2, testler: [{ ad: 'a', gecti: true }, { ad: 'b', gecti: false }] });
    assert.deepEqual(testSatirlari('çıktı yok'), { gecen: null, toplam: null, testler: [] });
  });
  it('kısmi puan = Σgeçen/Σtoplam; test adımı 1 ile çıksa da sayılır', () => {
    const p = adimlariPuanla([
      adimDegerlendir(adim('derle'), 'derle', sonuc(0, '')),
      adimDegerlendir(adim('test1'), 't1', sonuc(1, 'TEST a GECTI\nTEST b KALDI\nSONUC 1/2')),
      adimDegerlendir(adim('test2'), 't2', sonuc(0, 'SONUC 3/3')),
    ]);
    assert.equal(p.gecen, 4);
    assert.equal(p.toplam, 5);
    assert.equal(p.puan, 0.8);
    assert.equal(p.basari, false);
    assert.match(p.neden!, /1 test kaldı/);
  });
  it('derleme başarısızsa puan 0; SONUC yazmadan çöken test de 0', () => {
    const derlemeYok = adimlariPuanla([adimDegerlendir(adim('derle'), 'd', sonuc(1, 'error: x')), adimDegerlendir(adim('test'), 't', sonuc(0, 'SONUC 3/3'))]);
    assert.equal(derlemeYok.puan, 0);
    const cokme = adimlariPuanla([adimDegerlendir(adim('test'), 't', sonuc(3221225477, 'TEST a GECTI\n'))]);
    assert.equal(cokme.puan, 0);
    assert.match(cokme.neden!, /çökme/);
  });
  it('ciktiIcerir: SONUC yoksa 1 test sayılır; SONUC 0/0 başarısız', () => {
    const qemu = adimDegerlendir({ ...adim('qemu'), ciktiIcerir: ['HAZIR', 'BITTI'] }, 'q', sonuc(0, 'HAZIR\n'));
    const p = adimlariPuanla([adimDegerlendir(adim('test'), 't', sonuc(0, 'SONUC 2/2')), qemu]);
    assert.equal(p.toplam, 3);
    assert.equal(p.gecen, 2);
    assert.match(p.neden!, /BITTI/);
    assert.equal(adimlariPuanla([adimDegerlendir(adim('t'), 't', sonuc(0, 'SONUC 0/0'))]).basari, false);
  });
  it('beklenenCikis', () => {
    const a = adimDegerlendir({ ...adim('ters'), beklenenCikis: 1 }, 'x', sonuc(1, ''));
    assert.equal(a.tamam, true);
    assert.equal(adimlariPuanla([a]).puan, 1);
  });
});

describe('inceleme F1', () => {
  const beklenen = [
    { dosya: 'src/a.c', satir: 10 },
    { dosya: 'src/a.c', satir: 30 },
    { dosya: 'src/b.c', satir: 5 },
  ];
  it('tam eşleşme ve ±2 satır toleransı, yol biçimi farkları', () => {
    const p = bulgulariPuanla([{ dosya: '.\\src\\A.c', satir: 12 }, { dosya: 'src/a.c', satir: 29 }, { dosya: 'proje/src/b.c', satir: 5 }], beklenen);
    assert.equal(p.f1, 1);
  });
  it('yanlış ve kaçan bulgular', () => {
    const p = bulgulariPuanla([{ dosya: 'src/a.c', satir: 10 }, { dosya: 'src/a.c', satir: 13 }, { dosya: 'src/c.c', satir: 5 }], beklenen);
    assert.equal(p.dogru, 1);
    assert.equal(p.yanlis, 2);
    assert.equal(p.kacan, 2);
    assert.ok(Math.abs(p.f1 - 1 / 3) < 1e-9);
  });
  it('bir beklenen bulgu yalnız bir kez eşleşir', () => {
    const p = bulgulariPuanla([{ dosya: 'src/b.c', satir: 4 }, { dosya: 'src/b.c', satir: 6 }], [{ dosya: 'src/b.c', satir: 5 }]);
    assert.equal(p.dogru, 1);
    assert.equal(p.yanlis, 1);
  });
  it('boş listeler', () => {
    assert.equal(bulgulariPuanla([], beklenen).f1, 0);
    assert.equal(bulgulariPuanla([], []).f1, 1);
  });
});

describe('görev seti', () => {
  it('korunan glob: ** alt klasörler, klasör glob alt ağacı korur', () => {
    assert.ok(korunanMi('testler/a/b.c', ['testler/**']));
    assert.ok(korunanMi('include/hal.h', ['include']));
    assert.ok(korunanMi('include/alt/x.h', ['include']));
    assert.ok(korunanMi('src/a.h', ['src/*.{h,hpp}']));
    assert.ok(!korunanMi('src/a.c', ['src/*.{h,hpp}', 'testler/**']));
    assert.ok(!korunanMi('src/alt/a.h', ['src/*.h']));
    assert.ok(globRegExp('dsp-*').test('dsp-fir'));
  });
  it('kalite ölçümü korunan yolları (testler) dışarıda bırakır', () => {
    const kok = path.join(FIX, 'set-c', 'c-topla');
    assert.deepEqual(kaynakDosyalari(kok, 'c').sort(), ['baslangic/src/topla.c', 'cozum/src/topla.c', 'gizli-testler/testler/gizli_test.c']);
    assert.deepEqual(kaynakDosyalari(kok, 'c', ['gizli-testler/**', 'cozum']), ['baslangic/src/topla.c']);
  });
  it('tanım denetimi', () => {
    assert.deepEqual(tanimDenetle({ id: 'x', baslik: 'b', alan: 'isr', zorluk: 2, tur: 'incele', dil: 'cpp', araclar: [], sureSn: 10, efor: 'derin', adimlar: [], korunan: [] }, 'x'), []);
    const h = tanimDenetle({ id: 'X y', alan: 'uzay', zorluk: 4, tur: 'yaz', dil: 'go', araclar: [1], sureSn: 0, efor: 'cok', adimlar: [{ ad: 'a' }], korunan: 'x' });
    for (const p of ['id yalnızca', 'baslik', 'alan', 'zorluk', 'dil', 'araclar', 'sureSn', 'efor', 'korunan', 'komut eksik', 'zamanAsimiSn']) assert.ok(h.some((x) => x.includes(p)), p);
  });
  it('filtre: alan, kimlik, tür, zorluk, önek, glob', () => {
    const t = { id: 'dsp-fir-q15', alan: 'dsp', tur: 'yaz', zorluk: 2 } as GorevTanimi;
    for (const f of [['dsp'], ['dsp-fir-q15'], ['yaz'], ['z2'], ['dsp-f'], ['*q15'], ['isr', 'z2']]) assert.ok(filtreEslesir(t, f), f.join());
    for (const f of [['isr'], ['z1'], ['incele'], ['fir']]) assert.ok(!filtreEslesir(t, f), f.join());
    assert.ok(filtreEslesir(t, []));
  });
  it('set yükleme: geçersiz görev raporlanır, _ klasörleri atlanır', () => {
    const r = setYukle(path.join(FIX, 'set-bozuk'));
    assert.deepEqual(r.gorevler.map((g) => g.tanim.id), ['hep-gecen']);
    assert.equal(r.hatali.length, 1);
    assert.ok(r.hatali[0]!.hatalar.some((h) => h.includes('alan geçersiz')));
    const s = setYukle(path.join(FIX, 'set'), ['inceleme']);
    assert.deepEqual(s.gorevler.map((g) => g.tanim.id), ['node-incele']);
  });
});

describe('hedef ve maliyet', () => {
  it('hedef çözümü', () => {
    assert.deepEqual(hedefCoz('profil:otomatik', { gateway: 'http://h:8780/' }), { tur: 'profil', ad: null, sunucu: 'http://h:8780', etiket: 'profil:otomatik' });
    assert.equal(hedefCoz('ollama:qwen3.5:9b').tur, 'ollama');
    assert.equal((hedefCoz('ollama:qwen3.5:9b') as { model: string }).model, 'qwen3.5:9b');
    const o = hedefCoz('openai:http://127.0.0.1:8800/v1/#qwen');
    assert.equal(o.tur === 'openai' && o.url, 'http://127.0.0.1:8800/v1');
    assert.equal(hedefCoz('claude:claude-sonnet-5-5', { anthropicUrl: 'http://x' }).tur, 'claude');
    assert.equal(hedefCoz('claude-code').tur, 'claude-code');
    assert.throws(() => hedefCoz('openai:http://x'));
    assert.throws(() => hedefCoz('claude:gpt-5'));
    assert.throws(() => hedefCoz('bilinmez:x'));
    assert.ok(ucretliMi(hedefCoz('claude:claude-opus-5-5')) && ucretliMi(hedefCoz('claude-code')) && !ucretliMi(hedefCoz('ollama:x')));
    assert.equal(dosyaEtiketi(hedefCoz('ollama:qwen3.5:9b')), 'ollama-qwen3.5-9b');
  });
  it('maliyet ve tahmin', () => {
    // opus-5-5: girdi 4, çıktı 20, önbellek okuma 0.2 $/M; yazma 1.25×girdi
    assert.ok(Math.abs(maliyet('claude-opus-5-5', { girdi: 1e6, onbellekYazma: 1e6, onbellekOkuma: 1e6, cikti: 1e6 })! - 29.2) < 1e-9);
    assert.equal(maliyet('claude-bilinmez-9', { girdi: 1, onbellekYazma: 0, onbellekOkuma: 0, cikti: 0 }), null);
    const t = maliyetTahmini('claude-opus-5-5', [1, 2], 2);
    assert.equal(t.kosuSayisi, 4);
    assert.ok(t.onbellekliUsd! < t.onbelleksizUsd!);
  });
  it('efor eşlemesi', () => {
    assert.equal(claudeEforu('hizli', 'claude-opus-5-5'), 'low');
    assert.equal(claudeEforu('derin', 'claude-opus-5-5'), 'xhigh');
    assert.equal(claudeEforu('normal', 'claude-haiku-4-5'), null);
  });
});
