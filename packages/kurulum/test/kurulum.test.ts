import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  buildManifest,
  compareVersions,
  fingerprint,
  generateKeys,
  isSafeRelPath,
  manifestBytes,
  MANIFEST,
  PACKAGE_KEY,
  parseSignedManifest,
  readSignedManifest,
  signBytes,
  SIGNATURE,
  verifyFiles,
} from '../src/manifest.ts';
import { Install } from '../src/layout.ts';
import { install, rollback, update, verifyInstall } from '../src/install.ts';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'yonga-kurulum-'));
const quiet = () => {};

/** Sahte paket: node\node.exe (metin), app\..., imzalı manifest. */
async function makePackage(dir: string, version: string, keys: { publicPem: string; privatePem: string }, files: Record<string, string>) {
  mkdirSync(dir, { recursive: true });
  const all: Record<string, string> = { 'node/node.exe': 'sahte node', 'app/baslat.mjs': '// giriş', ...files };
  for (const [rel, content] of Object.entries(all)) {
    const f = path.join(dir, ...rel.split('/'));
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, content);
  }
  writeFileSync(path.join(dir, PACKAGE_KEY), keys.publicPem);
  const m = await buildManifest(dir, { urun: 'yonga', surum: version, anahtar: fingerprint(keys.publicPem) });
  const bytes = manifestBytes(m);
  writeFileSync(path.join(dir, MANIFEST), bytes);
  writeFileSync(path.join(dir, SIGNATURE), signBytes(bytes, keys.privatePem));
  return dir;
}

test('sürüm karşılaştırma ve güvenli yol denetimi', () => {
  assert.equal(compareVersions('0.5.10', '0.5.9'), 1);
  assert.equal(compareVersions('0.5.0', '0.5'), 0);
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
  for (const ok of ['app/x.ts', 'node/node.exe', 'app/node_modules/@fastify/static/index.js']) assert.ok(isSafeRelPath(ok), ok);
  for (const bad of ['../x', 'a/../b', '/etc/passwd', 'C:/Windows/x', 'a\\b', 'a//b', './a', 'aux:', 'a/b.', '']) assert.ok(!isSafeRelPath(bad), bad);
});

test('imzalı manifest: doğrulama, değiştirilmiş dosya ve sahte imza', async () => {
  const keys = generateKeys();
  const other = generateKeys();
  const dir = await makePackage(path.join(tmp(), 'p'), '1.0.0', keys, { 'app/a.ts': 'export {}' });
  const { manifest } = readSignedManifest(dir, keys.publicPem);
  assert.equal(manifest.surum, '1.0.0');
  assert.ok((await verifyFiles(dir, manifest)).ok);

  // Başka anahtar → reddedilir
  assert.throws(() => readSignedManifest(dir, other.publicPem), /imzası doğrulanamadı/);
  // Manifestte tek bayt değişirse imza bozulur
  const bytes = readFileSync(path.join(dir, MANIFEST));
  const tampered = Buffer.from(bytes.toString().replace('"1.0.0"', '"9.0.0"'));
  assert.throws(() => parseSignedManifest(tampered, readFileSync(path.join(dir, SIGNATURE), 'utf8'), keys.publicPem), /imzası/);
  // Dosya değişir / silinirse doğrulama yakalar
  appendFileSync(path.join(dir, 'app', 'a.ts'), '\n// eklendi');
  rmSync(path.join(dir, 'app', 'baslat.mjs'));
  const v = await verifyFiles(dir, manifest);
  assert.deepEqual(v.changed, ['app/a.ts']);
  assert.deepEqual(v.missing, ['app/baslat.mjs']);
});

test('istemci: kurulum → güncelleme → geri alma; kurcalanmış paket reddedilir', async () => {
  const keys = generateKeys();
  const base = tmp();
  const p1 = await makePackage(path.join(base, 'p1'), '1.0.0', keys, { 'app/a.ts': 'bir', 'app/sabit.ts': 'değişmeyen' });
  const p2 = await makePackage(path.join(base, 'p2'), '1.1.0', keys, { 'app/a.ts': 'iki', 'app/sabit.ts': 'değişmeyen', 'app/yeni.ts': 'yeni' });
  const root = path.join(base, 'kurulum');
  process.env.YONGA_HOME = path.join(base, 'home');

  const inst = await install({ packageDir: p1, role: 'istemci', root, server: 'http://10.0.0.5:8780/', addPath: false, shortcut: false, log: quiet });
  assert.equal(inst.active(), '1.0.0');
  assert.ok(existsSync(path.join(root, 'yonga.cmd')));
  assert.match(readFileSync(path.join(root, 'yonga.cmd'), 'utf8'), /baslat\.mjs" yonga %\* & call exit \/b %%ERRORLEVEL%%\r\n$/);
  assert.equal(JSON.parse(readFileSync(path.join(base, 'home', 'config.json'), 'utf8')).sunucu, 'http://10.0.0.5:8780');
  await assert.rejects(install({ packageDir: p1, role: 'istemci', root, addPath: false, shortcut: false, log: quiet }), /zaten kurulum var/);

  const lines: string[] = [];
  const r = await update({ inst, source: p2, log: (s) => lines.push(s) });
  assert.deepEqual([r.from, r.to, inst.active()], ['1.0.0', '1.1.0', '1.1.0']);
  assert.equal(readFileSync(path.join(inst.versionDir('1.1.0'), 'app', 'yeni.ts'), 'utf8'), 'yeni');
  // Yalnızca a.ts ve yeni.ts kaynaktan; değişmeyen 4 dosya etkin sürümden kopyalanır.
  assert.ok(lines.some((l) => /hazır: 6 dosya \(2 tanesi kaynaktan/.test(l)), lines.join('\n'));
  assert.ok(await verifyInstall(inst, quiet));
  assert.equal((await update({ inst, source: p2, log: quiet })).changed, false);
  await assert.rejects(update({ inst, source: p1, log: quiet }), /eski/);

  const back = await rollback({ inst, log: quiet });
  assert.deepEqual([back.from, back.to, inst.active()], ['1.1.0', '1.0.0', '1.0.0']);
  await rollback({ inst, target: '1.1.0', log: quiet });
  assert.equal(inst.active(), '1.1.0');

  // Kurcalanmış paket: imza geçerli ama dosya değişmiş → kopyalama sırasında yakalanır, etkin sürüm değişmez
  const p3 = await makePackage(path.join(base, 'p3'), '1.2.0', keys, { 'app/a.ts': 'üç' });
  writeFileSync(path.join(p3, 'app', 'a.ts'), 'kötü niyetli');
  await assert.rejects(update({ inst, source: p3, log: quiet }), /özet tutmuyor/);
  assert.equal(inst.active(), '1.1.0');
  assert.ok(!existsSync(inst.versionDir('1.2.0')));
  assert.deepEqual(inst.versions(), ['1.1.0', '1.0.0']);

  // Başka anahtarla imzalanmış paket reddedilir
  const p4 = await makePackage(path.join(base, 'p4'), '2.0.0', generateKeys(), {});
  await assert.rejects(update({ inst, source: p4, log: quiet }), /imzası doğrulanamadı/);

  // Eski sürümler: en fazla üç tutulur
  for (const v of ['1.3.0', '1.4.0']) await update({ inst, source: await makePackage(path.join(base, v), v, keys, { 'app/a.ts': v }), log: quiet });
  assert.deepEqual(inst.versions(), ['1.4.0', '1.3.0', '1.1.0']);
  assert.deepEqual(
    inst.info().gecmis.map((e) => `${e.islem}:${e.surum}`),
    ['kur:1.0.0', 'guncelle:1.1.0', 'geri-al:1.0.0', 'geri-al:1.1.0', 'guncelle:1.3.0', 'guncelle:1.4.0'],
  );
  rmSync(base, { recursive: true, force: true });
  delete process.env.YONGA_HOME;
});

test('Install.current yalnızca kurulu kopyada dolu', () => {
  const saved = process.env.YONGA_KURULUM_KOKU;
  delete process.env.YONGA_KURULUM_KOKU;
  assert.equal(Install.current(), null);
  if (saved) process.env.YONGA_KURULUM_KOKU = saved;
});
