import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  BIRLESTIR_CMD,
  birlestir,
  birlestirCmd,
  bol,
  buyukDosyalar,
  eksikleriBirlestir,
  LISTE_DOSYASI,
  npmTar,
  PARCA_KLASORU,
  parcalariDogrula,
  parcaYolu,
  type ParcaListesi,
} from '../src/parcalar.ts';
const VENDOR = path.resolve(import.meta.dirname, '..', '..', '..', 'vendor');

import { digerModelVar, modellerSecenegiDuzelt, secenekler } from '../../../scripts/kur.ts';
import { qemuGerekli } from '../../../scripts/vendor-hazirla.ts';

function vendorKur(): { kok: string; liste: ParcaListesi; icerik: Map<string, Buffer> } {
  const kok = mkdtempSync(path.join(tmpdir(), 'parcalar-'));
  const icerik = new Map<string, Buffer>([
    ['motor/llama/ggml-cuda.dll', randomBytes(2500)],
    ['araclar/llvm/bin/clang++.exe', randomBytes(1000)], // '+' adı copy /b'yi şaşırtmamalı
    ['node/node.exe', randomBytes(1201)],
    ['node/kucuk.txt', randomBytes(100)],
  ]);
  for (const [yol, b] of icerik) {
    mkdirSync(path.dirname(path.join(kok, yol)), { recursive: true });
    writeFileSync(path.join(kok, yol), b);
  }
  const liste: ParcaListesi = { bicim: 1, parcaBoyutu: 500, dosyalar: buyukDosyalar(kok, 500).map((y) => bol(kok, y, 500)) };
  writeFileSync(path.join(kok, PARCA_KLASORU, LISTE_DOSYASI), JSON.stringify(liste));
  writeFileSync(path.join(kok, PARCA_KLASORU, BIRLESTIR_CMD), birlestirCmd(liste));
  return { kok, liste, icerik };
}

test('parçalar: sınırı aşanlar bölünür, Node ile birleştirilir ve doğrulanır', () => {
  const { kok, liste, icerik } = vendorKur();
  try {
    assert.deepEqual(liste.dosyalar.map((d) => d.yol), ['araclar/llvm/bin/clang++.exe', 'motor/llama/ggml-cuda.dll', 'node/node.exe']);
    const cuda = liste.dosyalar.find((d) => d.yol.endsWith('ggml-cuda.dll'))!;
    assert.equal(cuda.parca, 5);
    assert.equal(statSync(path.join(kok, PARCA_KLASORU, ...parcaYolu(cuda.yol, 4).split('/'))).size, 500);
    assert.deepEqual(parcalariDogrula(kok, liste), []);
    for (const d of liste.dosyalar) rmSync(path.join(kok, d.yol));
    assert.equal(parcalariDogrula(kok, liste).length, 3);
    for (const d of liste.dosyalar) birlestir(kok, d);
    assert.deepEqual(parcalariDogrula(kok, liste), []);
    for (const d of liste.dosyalar) assert.ok(readFileSync(path.join(kok, d.yol)).equals(icerik.get(d.yol)!));
    // Bozuk içerik (boyut aynı) yakalanır
    const f = path.join(kok, 'node/node.exe');
    const b = readFileSync(f);
    b[10] = b[10]! ^ 0xff;
    writeFileSync(f, b);
    assert.match(parcalariDogrula(kok, liste)[0]!, /SHA-256/);
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test('parçalar: kaynaktan bölme, başka köke eksikleri birleştirme (depodaki modeller)', () => {
  const kok = mkdtempSync(path.join(tmpdir(), 'parcalar-'));
  const disari = mkdtempSync(path.join(tmpdir(), 'parcalar-hedef-'));
  try {
    const kaynak = path.join(disari, 'kaynak.gguf');
    const b = randomBytes(1700);
    writeFileSync(kaynak, b);
    const d = bol(kok, 'model-a/a.gguf', 500, kaynak);
    assert.deepEqual([d.boyut, d.parca], [1700, 4]);
    assert.ok(!existsSync(path.join(kok, 'model-a', 'a.gguf')), 'bütün hâli köke kopyalanmaz');
    const liste: ParcaListesi = { bicim: 1, parcaBoyutu: 500, dosyalar: [d] };
    const hedef = path.join(disari, 'hedef');
    assert.deepEqual(eksikleriBirlestir(kok, liste, hedef), ['model-a/a.gguf']);
    assert.ok(readFileSync(path.join(hedef, 'model-a', 'a.gguf')).equals(b));
    assert.deepEqual(parcalariDogrula(kok, liste, hedef), []);
    assert.ok(!existsSync(path.join(hedef, 'model-a', 'a.gguf.birlesiyor')), 'geçici dosya kalmaz');
    // Boyutu doğru dosyaya dokunulmaz; yarım kalanı yeniden birleştirilir
    assert.deepEqual(eksikleriBirlestir(kok, liste, hedef), []);
    writeFileSync(path.join(hedef, 'model-a', 'a.gguf'), 'yarım');
    assert.deepEqual(eksikleriBirlestir(kok, liste, hedef), ['model-a/a.gguf']);
    assert.ok(readFileSync(path.join(hedef, 'model-a', 'a.gguf')).equals(b));
  } finally {
    rmSync(kok, { recursive: true, force: true });
    rmSync(disari, { recursive: true, force: true });
  }
});

test('kur.bat: depodaki modeller\\ klasöründe küçük modeller dışında model var mı', () => {
  const d = mkdtempSync(path.join(tmpdir(), 'depo-modeller-'));
  try {
    const liste: ParcaListesi = { bicim: 1, parcaBoyutu: 1, dosyalar: [{ yol: 'qwen3-embedding-0.6b-q8/Qwen3-Embedding-0.6B-Q8_0.gguf', boyut: 1, sha256: 'a', parca: 1 }] };
    const yaz = (rel: string) => {
      mkdirSync(path.dirname(path.join(d, rel)), { recursive: true });
      writeFileSync(path.join(d, rel), 'x');
    };
    yaz('parcalar/qwen3-embedding-0.6b-q8/Qwen3-Embedding-0.6B-Q8_0.gguf.001');
    yaz('qwen3-embedding-0.6b-q8/Qwen3-Embedding-0.6B-Q8_0.gguf');
    yaz('BENIOKU.md');
    assert.equal(digerModelVar(d, liste), false);
    yaz('qwen3.5-9b-q4km/Qwen3.5-9B-Q4_K_M.gguf.part');
    assert.equal(digerModelVar(d, liste), false, 'yarım indirme sayılmaz');
    yaz('qwen3.5-9b-q4km/Qwen3.5-9B-Q4_K_M.gguf');
    assert.equal(digerModelVar(d, liste), true);
    assert.equal(digerModelVar(path.join(d, 'yok'), liste), false);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test('parçalar: birlestir.cmd Node olmadan birleştirir, yarım dosyayı yeniler, sağlamı atlar', { skip: process.platform !== 'win32' }, () => {
  const { kok, liste, icerik } = vendorKur();
  try {
    for (const d of liste.dosyalar) rmSync(path.join(kok, d.yol));
    writeFileSync(path.join(kok, 'node/node.exe'), 'yarım'); // kesilmiş birleştirme
    const cmd = path.join(kok, PARCA_KLASORU, BIRLESTIR_CMD);
    const calis = () => spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', cmd], { encoding: 'utf8' });
    const r = calis();
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.deepEqual(parcalariDogrula(kok, liste), []);
    for (const d of liste.dosyalar) assert.ok(readFileSync(path.join(kok, d.yol)).equals(icerik.get(d.yol)!), d.yol);
    const once = statSync(path.join(kok, 'motor/llama/ggml-cuda.dll')).mtimeMs;
    assert.equal(calis().status, 0);
    assert.equal(statSync(path.join(kok, 'motor/llama/ggml-cuda.dll')).mtimeMs, once, 'boyutu doğru dosyaya dokunulmaz');
    // Parça eksikse hata kodu
    rmSync(path.join(kok, PARCA_KLASORU, ...parcaYolu('node/node.exe', 1).split('/')));
    rmSync(path.join(kok, 'node/node.exe'));
    assert.notEqual(calis().status, 0);
    assert.ok(!existsSync(path.join(kok, 'node/node.exe')) || statSync(path.join(kok, 'node/node.exe')).size !== 1201);
  } finally {
    rmSync(kok, { recursive: true, force: true });
  }
});

test('kur.bat seçenekleri: kendi bayrakları ayıklanır, gerisi sihirbaza iletilir', () => {
  const s = secenekler(['--rol', 'tek', '--model-yolu', 'D:\\m1;D:\\m2', '--hizmet-yok', '--yalniz-paket', '--teslim=E:\\T', '--model-yolu=F:\\x']);
  assert.deepEqual(s.modelYollari, ['D:\\m1', 'D:\\m2', 'F:\\x']);
  assert.deepEqual(s.ilet, ['--rol', 'tek', '--hizmet-yok']);
  assert.equal(s.yalnizPaket, true);
  assert.equal(s.teslim, 'E:\\T');
  assert.throws(() => secenekler(['--model-yolu']), /değer/);
});

test('kur.bat: --modeller ile verilen hazır model klasörü --model-yolu sayılır; gerçek paket ve model olmayan klasör sihirbaza gider', () => {
  const d = mkdtempSync(path.join(tmpdir(), 'yonga-modeller-'));
  try {
    const gguf = path.join(d, 'qwen4');
    const paket = path.join(d, 'yonga-modeller-K0');
    const bos = path.join(d, 'bos');
    mkdirSync(path.join(gguf, 'alt'), { recursive: true });
    writeFileSync(path.join(gguf, 'alt', 'Qwen4-35B-A3B-UD-Q4_K_M-00001-of-00002.gguf'), 'x');
    mkdirSync(paket);
    writeFileSync(path.join(paket, 'MANIFEST.json'), '{}');
    writeFileSync(path.join(paket, 'model.gguf'), 'x');
    mkdirSync(bos);
    const s = secenekler(['--rol', 'tek', '--modeller', gguf, `--modeller=${paket}`, '--MODELLER', bos, '--hizmet-yok']);
    assert.deepEqual(modellerSecenegiDuzelt(s), [gguf]);
    assert.deepEqual(s.modelYollari, [gguf]);
    assert.deepEqual(s.ilet, ['--rol', 'tek', `--modeller=${paket}`, '--MODELLER', bos, '--hizmet-yok']);
    const s2 = secenekler([`--modeller=${gguf}`]);
    assert.deepEqual([modellerSecenegiDuzelt(s2), s2.ilet], [[gguf], []]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test('vendor QEMU: yalnızca Arm/RISC-V sistemleri kalır, UEFI firmware ve belgeler atılır', () => {
  for (const x of ['qemu-system-arm.exe', 'qemu-system-riscv32.exe', 'qemu-img.exe', 'SDL2.dll', 'share/keymaps/tr', 'share/dtb/a.dtb', 'COPYING']) {
    assert.equal(qemuGerekli(x), true, x);
  }
  for (const x of ['qemu-system-armw.exe', 'qemu-system-x86_64.exe', 'qemu-ga.exe', 'share/edk2-arm-code.fd', 'share/doc/index.html']) {
    assert.equal(qemuGerekli(x), false, x);
  }
});

test('npm önbelleği arşivi: depodaki npm ile gelen tar modülüyle paketlenir ve açılır', { skip: !existsSync(path.join(VENDOR, 'node', 'node_modules', 'npm')) }, () => {
  const d = mkdtempSync(path.join(tmpdir(), 'yonga-tar-'));
  try {
    const uzun = path.join(d, 'kaynak', '_cacache', 'content-v2', 'sha512', 'ab', 'cd');
    mkdirSync(uzun, { recursive: true });
    const veri = randomBytes(70_000);
    writeFileSync(path.join(uzun, 'e'.repeat(124)), veri);
    writeFileSync(path.join(d, 'kaynak', '_cacache', 'index'), 'a\r\nb\n');
    const tar = npmTar(VENDOR);
    const arsiv = path.join(d, 'npm.tar');
    tar.c({ file: arsiv, cwd: path.join(d, 'kaynak'), sync: true, portable: true }, ['_cacache']);
    mkdirSync(path.join(d, 'acik'));
    tar.x({ file: arsiv, cwd: path.join(d, 'acik'), sync: true });
    const acik = path.join(d, 'acik', '_cacache');
    assert.deepEqual(readFileSync(path.join(acik, 'content-v2', 'sha512', 'ab', 'cd', 'e'.repeat(124))), veri);
    assert.equal(readFileSync(path.join(acik, 'index'), 'utf8'), 'a\r\nb\n', 'satır sonları korunmalı');
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
