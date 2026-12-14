// Kurulum paketinin giriş noktası (paket içinde app\baslat.mjs olarak bulunur):
//
//   node baslat.mjs yonga [...]       yonga komutu
//   node baslat.mjs gateway           Gateway
//   node baslat.mjs kurulum [...]     kurulum / güncelleme / denetleyici
//   node baslat.mjs olcum [...]       ölçüm düzeneği (hız, görev seti)
//
// Geliştirme ortamında npm, @yonga/* paketleri için node_modules altında bağlantı (junction) oluşturur.
// Pakette bağlantı yoktur (zip ve USB kopyalarında bozulabilir); @yonga/* adları burada doğrudan
// app\packages\<ad> ve app\apps\<ad> klasörlerine çözülür. Yalnızca node: modülleri kullanılır.
import { registerHooks } from 'node:module';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const app = import.meta.dirname;

const map = new Map();
for (const group of ['packages', 'apps']) {
  const dir = path.join(app, group);
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir)) {
    const pj = path.join(dir, name, 'package.json');
    if (!existsSync(pj)) continue;
    const p = JSON.parse(readFileSync(pj, 'utf8'));
    const entry = typeof p.exports === 'string' ? p.exports : p.exports?.['.'];
    if (p.name && entry) map.set(p.name, pathToFileURL(path.join(dir, name, entry)).href);
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    const url = map.get(specifier);
    if (url) return { url, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

// Paket / kurulum konumu. Alt süreçlerden miras kalan değerler her zaman yeniden hesaplanır.
const versionDir = path.dirname(app);
delete process.env.YONGA_PAKET_DIZINI;
delete process.env.YONGA_KURULUM_KOKU;
if (existsSync(path.join(versionDir, 'MANIFEST.json'))) {
  process.env.YONGA_PAKET_DIZINI = versionDir;
  process.env.YONGA_WEB_DIST = path.join(app, 'apps', 'web', 'dist');
  const root = path.dirname(path.dirname(versionDir));
  if (path.basename(path.dirname(versionDir)) === 'surumler' && existsSync(path.join(root, 'aktif'))) {
    process.env.YONGA_KURULUM_KOKU = root;
    process.env.YONGA_ARACLAR = path.join(root, 'araclar');
  }
}

const targets = {
  yonga: 'apps/agent/src/main.ts',
  gateway: 'apps/gateway/src/main.ts',
  kurulum: 'packages/kurulum/src/cli.ts',
  olcum: 'packages/olcum/src/bin.ts',
};
const target = process.argv[2];
if (!Object.hasOwn(targets, target)) {
  console.error(`Kullanım: node baslat.mjs ${Object.keys(targets).join('|')} [argümanlar]`);
  process.exit(2);
}
process.argv.splice(2, 1);
await import(pathToFileURL(path.join(app, targets[target])).href);
