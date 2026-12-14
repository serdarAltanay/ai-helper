/**
 * Geliştirme ortamını tek komutla başlatır:  npm run dev
 *
 *   mock-llm   :8790   sahte model sunucusu (GPU gerekmez)
 *   gateway    :8780   YONGA_DEV_SEED=1 ile; veri: apps/gateway/data
 *   yonga-ui    :8781   yerel ajan sunucusu (yonga ui); ayarlar apps/agent/.dev-home (gerçek ~/.yonga'a dokunmaz)
 *   web (vite) :5173   /api ve /v1 → gateway, /agent → yonga-ui
 *
 * Seçenek:  npm run dev -- --yedek   ikinci sahte sunucuyu (:8791) da başlatır (yedeğe geçişi denemek için).
 * Ctrl+C hepsini kapatır.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const node = process.execPath;
const withBackup = process.argv.includes('--yedek');
/** Yalnızca geliştirme: sabit yerel ajan anahtarı (tarayıcıda saklanan anahtar her çalıştırmada geçerli kalsın). */
const DEV_TOKEN = 'gelistirme-anahtari-0123456789abcdef';

interface Proc {
  name: string;
  color: number;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
}

const procs: Proc[] = [
  { name: 'mock-1', color: 35, args: [join(root, 'apps/gateway/dev/mock-llm.ts'), '8790'], cwd: root },
  ...(withBackup ? [{ name: 'mock-2', color: 34, args: [join(root, 'apps/gateway/dev/mock-llm.ts'), '8791'], cwd: root }] : []),
  {
    name: 'gateway',
    color: 33,
    args: ['--watch', '--disable-warning=ExperimentalWarning', 'src/main.ts'],
    cwd: join(root, 'apps/gateway'),
    env: { YONGA_DEV_SEED: '1' },
  },
  {
    name: 'yonga-ui',
    color: 32,
    args: ['--watch-path=apps/agent/src', '--watch-path=packages/core/src', join(root, 'apps/agent/src/main.ts'), 'ui', '--acma'],
    cwd: root,
    env: {
      YONGA_SUNUCU: 'http://127.0.0.1:8780',
      YONGA_HOME: join(root, 'apps/agent/.dev-home'),
      YONGA_GELISTIRME: '1',
      YONGA_UI_ANAHTAR: DEV_TOKEN,
    },
  },
  { name: 'web', color: 36, args: [join(root, 'node_modules/vite/bin/vite.js')], cwd: join(root, 'apps/web') },
];

const children: ChildProcess[] = [];

function prefix(p: Proc, data: Buffer) {
  const tag = `\x1b[${p.color}m${p.name.padEnd(7)}\x1b[0m │ `;
  for (const line of data.toString().split(/\r?\n/)) if (line.trim()) process.stdout.write(tag + line + '\n');
}

for (const p of procs) {
  const child = spawn(node, p.args, { cwd: p.cwd, env: { ...process.env, ...p.env }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d: Buffer) => prefix(p, d));
  child.stderr.on('data', (d: Buffer) => prefix(p, d));
  child.on('exit', (code) => prefix(p, Buffer.from(`çıktı (kod ${code})`)));
  children.push(child);
}

console.log('\nArayüz: http://localhost:5173   Gateway: http://localhost:8780   (Ctrl+C ile kapat)');
console.log(`Ajan modu (yerel anahtarla): http://localhost:5173/?anahtar=${DEV_TOKEN}#/ajan\n`);

function stopAll() {
  for (const c of children) if (!c.killed) c.kill();
  setTimeout(() => process.exit(0), 300);
}
process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);
