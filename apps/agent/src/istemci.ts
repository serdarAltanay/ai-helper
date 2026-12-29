// Bu bilgisayarın Yonga'ya tanıtılması ve yerel ajanın arka planda çalışması.
//
//  - istemci.json  kalıcı istemci anahtarı. Gateway'e giden her isteğe başlık olarak eklenir; sohbet geçmişi bu
//                  anahtara bağlıdır (IP değişse de, sayfa hangi adresten açılsa da aynı geçmiş). Erişim izni vermez.
//  - haber verme   `yonga ui` çalışırken Gateway'e dakikada bir "bu bilgisayarda açığım" der; Gateway'den açılan
//                  sayfa Ajan bölümünü böylece yerel arayüze yönlendirir.
//  - arka plan     `yonga ui --arka`: penceresiz, ayrık süreç; zaten açıksa yalnızca tarayıcıyı açar.
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { request } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { fileURLToPath } from 'node:url';
import { getJson } from '@yonga/core';

export interface IstemciKimligi {
  kimlik: string;
  ad: string;
}

/** Anahtarı okur; yoksa bir kez üretir. Aynı anda iki süreç başlarsa ilk yazan kazanır. */
export function istemciKimligi(dir: string): IstemciKimligi {
  const file = path.join(dir, 'istemci.json');
  const oku = (): IstemciKimligi | null => {
    try {
      const j = JSON.parse(readFileSync(file, 'utf8')) as Partial<IstemciKimligi>;
      return typeof j.kimlik === 'string' && /^[0-9a-f]{64}$/.test(j.kimlik) ? { kimlik: j.kimlik, ad: typeof j.ad === 'string' && j.ad ? j.ad : hostname() } : null;
    } catch {
      return null;
    }
  };
  const var_ = oku();
  if (var_) return var_;
  const yeni = { kimlik: randomBytes(32).toString('hex'), ad: hostname() };
  const metin = `${JSON.stringify({ ...yeni, olusturma: new Date().toISOString() }, null, 2)}\n`;
  try {
    writeFileSync(file, metin, { flag: existsSync(file) ? 'w' : 'wx' });
    return yeni;
  } catch {
    return oku() ?? yeni;
  }
}

/** Gateway isteklerine eklenen başlıklar (ad ASCII dışı olabilir: yüzde kodlu). */
export function istemciBasliklari(k: IstemciKimligi): Record<string, string> {
  return { 'x-yonga-istemci': k.kimlik, 'x-yonga-istemci-ad': encodeURIComponent(k.ad) };
}

/**
 * Gateway'e yerel ajanın portunu ve bu bilgisayarda saklanan sohbet sayısını bildirir (Gateway'den açılan sayfa onlara
 * bağlantı gösterir). Gateway kapalıysa ya da eskiyse sessizce geçer.
 */
export function haberVer(server: string, basliklar: Record<string, string>, port: number, surum: string, sohbet: () => number = () => 0, araMs = 60_000): () => Promise<void> {
  // fetch değil node:http: kapanışta açık undici bağlantısı kalırsa process.exit() Windows'ta çökebiliyor.
  const gonder = (p: number | null): Promise<void> =>
    new Promise((resolve) => {
      try {
        const u = new URL(`${server}/api/istemci/ajan`);
        const govde = JSON.stringify({ port: p, surum, sohbet: p === null ? 0 : sohbet() });
        const r = (u.protocol === 'https:' ? httpsRequest : request)(
          u,
          { method: 'POST', agent: false, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(govde), ...basliklar }, timeout: p === null ? 1500 : 5000 },
          (res) => {
            res.resume();
            res.on('close', () => resolve());
          },
        );
        r.on('timeout', () => r.destroy());
        r.on('error', () => resolve()); // bir sonraki turda yeniden denenir
        r.end(govde);
      } catch {
        resolve();
      }
    });
  void gonder(port);
  const t = setInterval(() => void gonder(port), araMs);
  t.unref();
  return async () => {
    clearInterval(t);
    await gonder(null);
  };
}

// ---------------------------------------------------------------- çalışan yerel ajan

export interface CalisanAjan {
  surum: string;
  /** Ajan turu sürüyor: kapatılırsa iş yarıda kalır. */
  mesgul: boolean;
  /** Hangi kurulumdan çalışıyor (geliştirme kopyasında null). */
  kok: string | null;
}

/** Bu portta bir yonga yerel ajanı mı çalışıyor? Port boşsa ya da başka program tutuyorsa null. */
export async function calisanAjan(port: number, token: string): Promise<CalisanAjan | null> {
  const baslik = { 'x-yonga-anahtar': token };
  const j = (await getJson(`http://127.0.0.1:${port}/agent/api/durum`, 2000, baslik)) as { surum?: unknown; mesgul?: unknown; kok?: unknown } | null;
  if (typeof j?.surum === 'string') return { surum: j.surum, mesgul: j.mesgul === true, kok: typeof j.kok === 'string' ? j.kok : null };
  // 0.6.x yerel ajanında /durum yoktur; kapatma ucu da olmadığından yalnızca tanınır.
  const eski = (await getJson(`http://127.0.0.1:${port}/agent/api/info`, 6000, baslik)) as { version?: unknown } | null;
  return typeof eski?.version === 'string' ? { surum: eski.version, mesgul: true, kok: null } : null;
}

/** Çalışan yerel ajanı düzgünce kapatır; kapandıysa true. */
export async function ajaniKapat(port: number, token: string, beklemeMs = 8000): Promise<boolean> {
  await new Promise<void>((resolve) => {
    const r = request(`http://127.0.0.1:${port}/agent/api/kapat`, { method: 'POST', headers: { 'x-yonga-anahtar': token }, timeout: 3000 }, (res) => {
      res.resume();
      res.on('close', () => resolve());
    });
    r.on('timeout', () => r.destroy());
    r.on('error', () => resolve()); // kapanırken bağlantı kopabilir
    r.end();
  });
  const son = Date.now() + beklemeMs;
  while (Date.now() < son) {
    if (!(await calisanAjan(port, token))) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

/** Yerel ajanı penceresiz, ayrık süreç olarak başlatır. Çıktısı <ayar klasörü>\yerel-ajan.log dosyasına gider. */
export function arkadaBaslat(dir: string, args: string[]): number | null {
  const main = fileURLToPath(new URL('./main.ts', import.meta.url));
  // Kurulu pakette @yonga/* adları yalnızca app\baslat.mjs'nin çözücüsüyle bulunur (bkz. isler.ts spawnRunner).
  const paket = process.env.YONGA_PAKET_DIZINI;
  const baslat = paket ? path.join(paket, 'app', 'baslat.mjs') : null;
  const on = baslat && existsSync(baslat) ? ['--disable-warning=ExperimentalWarning', baslat, 'yonga'] : [...process.execArgv.filter((a) => !a.startsWith('--watch')), main];
  const fd = openSync(path.join(dir, 'yerel-ajan.log'), 'w');
  try {
    const child = spawn(process.execPath, [...on, 'ui', '--acma', ...args], { cwd: dir, detached: true, windowsHide: true, stdio: ['ignore', fd, fd], env: process.env });
    child.unref();
    return child.pid ?? null;
  } finally {
    closeSync(fd);
  }
}

// ---------------------------------------------------------------- bağlanan süreç

/**
 * 127.0.0.1'e bağlanan süreç bu Windows kullanıcısına mı ait? Anahtarsız açılan yerel arayüze anahtar yalnızca o
 * zaman verilir: aynı bilgisayardaki başka bir kullanıcı (ya da hizmet) anahtarı alamaz.
 */
export async function ayniKullanici(peerPort: number, localPort: number): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  const netstat = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'NETSTAT.EXE');
  const pid = netstatPid(await cikti(netstat, ['-ano', '-p', 'TCP'], 5000), peerPort, localPort);
  if (pid === null) return false;
  const kim = "[Security.Principal.WindowsIdentity]::GetCurrent().User.Value";
  // Tek WMI çağrısı ~0,6 sn sürer (Get-NetTCPConnection + CIM ~1,5 sn): tarayıcı ilk açılışta bunu bekler.
  const r = await cikti(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `$o = ([wmi]"Win32_Process.Handle='${pid}'").GetOwnerSid(); if ($o.Sid -and $o.Sid -eq ${kim}) { 'EVET' } else { 'HAYIR' }`],
    20_000,
  );
  return r.trim() === 'EVET';
}

function cikti(komut: string, args: string[], sureMs: number): Promise<string> {
  return new Promise((resolve) => {
    execFile(komut, args, { windowsHide: true, timeout: sureMs, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => resolve(err ? '' : stdout));
  });
}

/** `netstat -ano` çıktısında 127.0.0.1:peer → 127.0.0.1:local bağlantısının süreci (durum adı dile göre değişebilir, bakılmaz). */
export function netstatPid(metin: string, peerPort: number, localPort: number): number | null {
  for (const satir of metin.split('\n')) {
    const p = satir.trim().split(/\s+/);
    if (p[0] !== 'TCP' || p[1] !== `127.0.0.1:${peerPort}` || p[2] !== `127.0.0.1:${localPort}`) continue;
    const pid = Number(p.at(-1));
    if (Number.isInteger(pid) && pid > 0) return pid;
  }
  return null;
}
