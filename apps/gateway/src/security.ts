import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '@yonga/protocol';
import type { Db } from './db.ts';
import { getSetting, setSetting } from './db.ts';
import { IpMatcher, isLoopback } from './ip.ts';

export const ADMIN_COOKIE = 'yonga_admin';
const PASSWORD_KEY = 'admin_password_hash';

// ---------------------------------------------------------------- IP erişimi

export class AccessControl {
  private matcher = new IpMatcher();
  private readonly db: Db;
  private readonly trustLocalhost: boolean;

  constructor(db: Db, trustLocalhost: boolean) {
    this.db = db;
    this.trustLocalhost = trustLocalhost;
    this.reload();
  }

  /** İzin listesi değiştiğinde çağrılır. */
  reload(): void {
    const rows = this.db.prepare('SELECT address, role FROM allowed_ips WHERE enabled = 1').all() as { address: string; role: Role }[];
    this.matcher.load(rows);
  }

  resolve(ip: string): Role | null {
    if (this.trustLocalhost && isLoopback(ip)) return 'admin';
    return this.matcher.resolve(ip);
  }
}

// ---------------------------------------------------------------- Parola

const SCRYPT = { N: 1 << 15, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: SCRYPT.maxmem });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

export function verifyPassword(password: string, stored: string): boolean {
  const [algo, n, r, p, saltB64, hashB64] = stored.split('$');
  if (algo !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT.maxmem,
  });
  return timingSafeEqual(expected, actual);
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 10) return 'Parola en az 10 karakter olmalı.';
  return null;
}

export function isAdminPasswordSet(db: Db): boolean {
  return getSetting(db, PASSWORD_KEY) !== null;
}

export function setAdminPassword(db: Db, password: string): void {
  setSetting(db, PASSWORD_KEY, hashPassword(password));
}

export function checkAdminPassword(db: Db, password: string): boolean {
  const stored = getSetting(db, PASSWORD_KEY);
  return stored !== null && verifyPassword(password, stored);
}

// ---------------------------------------------------------------- Yönetici oturumu

export function createAdminSession(db: Db, ip: string, hours: number): string {
  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO admin_sessions (token, ip, expires_at) VALUES (?, ?, ?)').run(token, ip, Date.now() + hours * 3_600_000);
  return token;
}

export function deleteAdminSession(db: Db, token: string): void {
  db.prepare('DELETE FROM admin_sessions WHERE token = ?').run(token);
}

export function deleteAllAdminSessions(db: Db): void {
  db.prepare('DELETE FROM admin_sessions').run();
}

/** Oturum geçerli mi? Oturum, açıldığı IP'ye bağlıdır. */
export function isAdminSessionValid(db: Db, token: string | undefined, ip: string): boolean {
  if (!token) return false;
  db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(Date.now());
  const row = db.prepare('SELECT ip FROM admin_sessions WHERE token = ?').get(token) as { ip: string } | undefined;
  return row !== undefined && row.ip === ip;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function adminCookie(token: string, hours: number): string {
  return `${ADMIN_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(hours * 3600)}`;
}

export function clearAdminCookie(): string {
  return `${ADMIN_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
}

export function adminTokenOf(req: FastifyRequest): string | undefined {
  return parseCookies(req.headers.cookie)[ADMIN_COOKIE];
}

/** Yönetim uçları için ön kontrol: admin rolü + geçerli oturum. */
export function requireAdmin(db: Db) {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (req.ctx.role !== 'admin') {
      await reply.code(403).send({ error: 'Bu işlem için yönetici IP adresi gerekir.' });
      return;
    }
    if (!isAdminSessionValid(db, adminTokenOf(req), req.ctx.ip)) {
      await reply.code(401).send({ error: 'Yönetici oturumu gerekli.' });
    }
  };
}

// ---------------------------------------------------------------- Yetkisiz sayfası

export function deniedHtml(ip: string, appName: string): string {
  const esc = ip.replace(/[^0-9a-f.:]/gi, '');
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${appName} — Erişim yok</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#161513;color:#e8e4dc;font:15px/1.6 system-ui,sans-serif}
main{border:1px solid #3a3733;background:#1d1c1a;padding:32px 36px;max-width:460px}
h1{font-size:17px;font-weight:600;margin:0 0 12px}
code{font:14px ui-monospace,Consolas,monospace;background:#26241f;border:1px solid #3a3733;padding:2px 8px;color:#e8a27a}
p{color:#b3ada2;margin:8px 0}
</style></head><body><main>
<h1>Bu bilgisayarın erişim izni yok</h1>
<p>IP adresiniz: <code>${esc}</code></p>
<p>Erişim için bu adresi sistem yöneticisine iletin. Yönetici, adresi yönetim panelindeki <b>Erişim</b> listesine ekledikten sonra sayfayı yenileyin.</p>
</main></body></html>`;
}
