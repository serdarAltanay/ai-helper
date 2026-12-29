// Tek rollü dallar (client, server): rol denetimi, paketin kur.cmd'si, vendor listelerinin ayrılması ve depodaki
// dalın kendi rolüyle tutarlılığı.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { birlestirCmd, listeOku, type ParcaListesi } from '../src/parcalar.ts';
import { kurCmd } from '../src/paket.ts';
import { installWizard } from '../src/sihirbaz.ts';
import { depoRolu, rolUyusmazligi, TEK_ROL, tekRol } from '../src/tek-rol.ts';
import { rolVendoru } from '../../../scripts/dal-hazirla.ts';
import { dalSecenekleriniDenetle, secenekler } from '../../../scripts/kur.ts';
import type { Surumler } from '../../../scripts/vendor-hazirla.ts';

const KOK = path.resolve(import.meta.dirname, '..', '..', '..');
const bayraklar = (o: Record<string, string>) => ({ str: (k: string) => o[k] ?? null, has: (k: string) => k in o || k === 'evet', all: (k: string) => (o[k] ? [o[k]!] : []) });

test('tek rol: geçerli değerler, uyuşmazlık metni öteki dalı söyler', () => {
  assert.equal(tekRol(undefined), null);
  assert.equal(tekRol(''), null);
  assert.equal(tekRol('istemci'), 'istemci');
  assert.throws(() => tekRol('tek'), /Geçersiz tek rol/);
  assert.equal(rolUyusmazligi(null, 'tek'), null);
  assert.equal(rolUyusmazligi('sunucu', null), null);
  assert.equal(rolUyusmazligi('sunucu', 'sunucu'), null);
  assert.match(rolUyusmazligi('istemci', 'sunucu')!, /"client" dalı.*"server" dalını/);
  assert.match(rolUyusmazligi('sunucu', 'istemci')!, /"server" dalı.*"client" dalını/);
  assert.match(rolUyusmazligi('sunucu', 'tek')!, /"main"/);
});

test('tek rol: paketin kur.cmd dosyası rolü kendisi verir, bütün rolleri kuran pakette rol yoktur', () => {
  assert.match(kurCmd('istemci'), /kurulum kur --yalniz-rol istemci %\*/);
  assert.match(kurCmd('sunucu'), /kurulum kur --yalniz-rol sunucu %\*/);
  assert.match(kurCmd(null), /kurulum kur %\*/);
  for (const r of ['istemci', 'sunucu', null] as const) assert.match(kurCmd(r), /^[\x00-\x7f]*$/, 'kur.cmd yalnızca ASCII olmalı');
});

test('tek rol: sihirbaz başka rolü hiçbir şey yazmadan reddeder', async () => {
  const d = mkdtempSync(path.join(tmpdir(), 'yonga-rol-'));
  try {
    const hedef = path.join(d, 'hedef');
    for (const [yalniz, istenen] of [['istemci', 'sunucu'], ['istemci', 'tek'], ['sunucu', 'istemci'], ['sunucu', 'tek']] as const) {
      await assert.rejects(installWizard(bayraklar({ 'yalniz-rol': yalniz, rol: istenen, hedef }), d, () => {}), new RegExp(`--rol ${istenen}`));
    }
    assert.ok(!existsSync(hedef));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test('tek rol: kur.bat uymayan seçenekte paket üretmeden durur', () => {
  const dene = (rol: 'istemci' | 'sunucu' | null, ...a: string[]) => dalSecenekleriniDenetle(secenekler(a), rol);
  dene(null, '--rol', 'tek', '--model-yolu', 'D:\\m');
  dene('istemci', '--sunucu', 'http://10.0.0.5:8780', '--evet');
  dene('istemci', '--rol', 'istemci');
  dene('sunucu', '--model-yolu', 'D:\\m', '--katman', 'K1.5', '--rol=sunucu');
  assert.throws(() => dene('istemci', '--rol', 'sunucu'), /"server" dalını/);
  assert.throws(() => dene('istemci', '--rol=tek'), /"main"/);
  assert.throws(() => dene('sunucu', '--rol', 'istemci'), /"client" dalını/);
  for (const a of [['--model-yolu', 'D:\\m'], ['--modeller', 'D:\\m'], ['--katman=K0'], ['--motor', 'x']]) assert.throws(() => dene('istemci', ...a), /model ve motor kurmaz/, a.join(' '));
});

test('dal-hazirla: her rolün listesinde yalnızca kendi bağımlılıkları kalır', () => {
  const dosya = (yol: string) => ({ yol, boyut: 1, sha256: 'x', parca: 1 });
  const liste: ParcaListesi = { bicim: 1, parcaBoyutu: 1, dosyalar: ['araclar/llvm/bin/clang.exe', 'motor/l/ggml-cuda.dll', 'node/node.exe', 'npm.tar'].map(dosya) };
  const surumler: Surumler = { node: 'v24', motor: { klasor: 'motor/l', llama: 'b1', cuda: '12.4' }, gorsel: { klasor: 'motor/sd', surum: 's' }, araclar: '1', bagimliliklar: '1' };
  const c = rolVendoru(liste, surumler, 'istemci');
  assert.deepEqual(c.liste.dosyalar.map((d) => d.yol), ['araclar/llvm/bin/clang.exe', 'node/node.exe', 'npm.tar']);
  assert.deepEqual(c.surumler, { node: 'v24', araclar: '1', bagimliliklar: '1', rol: 'istemci' });
  assert.deepEqual(c.cikan, ['motor/l/ggml-cuda.dll']);
  const s = rolVendoru(liste, surumler, 'sunucu');
  assert.deepEqual(s.liste.dosyalar.map((d) => d.yol), ['motor/l/ggml-cuda.dll', 'node/node.exe', 'npm.tar']);
  assert.equal(s.surumler.araclar, undefined);
  assert.equal(s.surumler.motor?.llama, 'b1');
  // Yeniden çalıştırmak sonucu değiştirmez; girdi bozulmaz
  assert.deepEqual(rolVendoru(c.liste, c.surumler, 'istemci'), { ...c, cikan: [] });
  assert.equal(liste.dosyalar.length, 4);
  assert.equal(surumler.araclar, '1');
});

test('depo: dalın rolü, vendor listesi, birleştirme betiği ve izlenen dosyalar birbirini tutar', { skip: !existsSync(path.join(KOK, 'vendor', 'surumler.json')) }, () => {
  const rol = depoRolu(KOK);
  const vendor = path.join(KOK, 'vendor');
  const surum = JSON.parse(readFileSync(path.join(vendor, 'surumler.json'), 'utf8')) as Surumler;
  const liste = listeOku(vendor);
  assert.equal(!!surum.motor, rol !== 'istemci');
  assert.equal(!!surum.araclar, rol !== 'sunucu');
  assert.equal(readFileSync(path.join(vendor, 'parcalar', 'birlestir.cmd'), 'utf8').replace(/\r\n/g, '\n'), birlestirCmd(liste).replace(/\r\n/g, '\n'));
  const ignore = readFileSync(path.join(KOK, '.gitignore'), 'utf8').split(/\r?\n/).filter((l) => /^\/vendor\//.test(l));
  assert.deepEqual(ignore, liste.dosyalar.map((d) => `/vendor/${d.yol}`));
  if (!rol) return;
  // Bütün rolleri taşıyan dal birleştirilince (git merge main) silinen bağımlılıklar geri gelmesin
  const g = spawnSync('git', ['ls-files', '--', ...TEK_ROL[rol].gerekmeyen], { cwd: KOK, encoding: 'utf8' });
  if (g.status === 0) assert.equal(g.stdout.trim(), '', `"${TEK_ROL[rol].dal}" dalında olmamalı; node scripts/dal-hazirla.ts --rol ${rol} çalıştırın`);
  assert.ok(liste.dosyalar.every((d) => !TEK_ROL[rol].gerekmeyen.some((x) => `vendor/${d.yol}`.startsWith(`${x}/`))));
});
