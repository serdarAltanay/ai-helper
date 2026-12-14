import { loadConfig } from './config.ts';
import { SCHEMA_VERSION } from './db.ts';
import { buildApp, VERSION } from './app.ts';

/** --dene: veritabanını açar (şema yükseltmesi dahil), rotaları yükler ve dinlemeye geçmeden çıkar. Güncellemede kullanılır. */
const SELF_TEST = process.argv.includes('--dene');

const cfg = loadConfig();
const gw = await buildApp(cfg, { devSeed: process.env.YONGA_DEV_SEED === '1' });
const { app } = gw;

if (SELF_TEST) {
  await app.ready();
  const packaged = !!process.env.YONGA_PAKET_DIZINI;
  console.log(`dene: Gateway ${VERSION}, veritabanı şeması ${SCHEMA_VERSION}, arayüz ${gw.hasWeb ? 'var' : 'YOK'}`);
  gw.deps.db.close();
  process.exit(gw.hasWeb || !packaged ? 0 : 1);
}

gw.startServices();

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  app.log.info(`${signal} alındı, kapanıyor`);
  await gw.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
// Denetleyici altında çalışırken (kurulum paketi): kapatma komutu IPC ile gelir; denetleyici ölürse Gateway de kapanır.
if (process.send) {
  process.on('message', (m: { komut?: string }) => {
    if (m?.komut === 'kapat') void shutdown('denetleyici');
  });
  process.on('disconnect', () => void shutdown('denetleyici bağlantısı koptu'));
}

await app.listen({ host: cfg.host, port: cfg.port });
app.log.info(`Gateway hazır: http://${cfg.host}:${cfg.port}  veri: ${cfg.dataDir}  arayüz: ${gw.hasWeb ? cfg.webDist : '(derlenmemiş)'}`);
process.send?.({ olay: 'hazir', surum: VERSION, port: cfg.port });
