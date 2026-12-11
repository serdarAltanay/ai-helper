// Testlerde llama-server yerine geçen küçük HTTP sunucusu: /health 503 (yükleniyor) → 200.
//
//   node sahte-motor.mjs --port N [--gecikme ms] [--coksun ms] [--donsun ms] [--bir-kez dosya] [--cocuk port]
//
// --coksun / --donsun: o kadar ms sonra çık (kod 3) / yanıt vermeyi bırak (takılma).
// --bir-kez dosya:     coksun/donsun yalnızca dosya yokken uygulanır (dosya oluşturulur) → yeniden başlatınca düzelir.
// --cocuk port:        router gibi bir alt süreç açar (alt süreç ağacı sonlandırma testi).
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const a = process.argv.slice(2);
const opt = (k) => {
  const i = a.indexOf(`--${k}`);
  return i >= 0 ? a[i + 1] : undefined;
};
const port = Number(opt('port'));
const gecikme = Number(opt('gecikme') ?? 0);
const once = opt('bir-kez');
const fault = !once || !existsSync(once);
if (once && fault) writeFileSync(once, 'x');
const coksun = fault ? Number(opt('coksun') ?? 0) : 0;
const donsun = fault ? Number(opt('donsun') ?? 0) : 0;
const cocuk = opt('cocuk');

const t0 = Date.now();
let frozen = false;
const srv = http.createServer((req, res) => {
  if (frozen) return; // bağlantı açık kalır, yanıt gelmez
  if (req.url === '/health') {
    if (Date.now() - t0 < gecikme) {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end('{"error":{"code":503,"message":"Loading model"}}');
    } else {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"status":"ok"}');
    }
    return;
  }
  res.writeHead(404);
  res.end();
});
srv.listen(port, '127.0.0.1', () => console.log(`sahte motor dinliyor: ${port} (pid ${process.pid})`));
if (coksun) setTimeout(() => process.exit(3), coksun);
if (donsun)
  setTimeout(() => {
    frozen = true;
    console.log('takıldı');
  }, donsun);
if (cocuk) {
  const c = spawn(process.execPath, [fileURLToPath(import.meta.url), '--port', cocuk], { stdio: 'ignore', windowsHide: true });
  console.log(`alt süreç: ${c.pid}`);
}
