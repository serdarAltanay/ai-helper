import type { Db } from './db.ts';
import { nowIso } from './db.ts';

/** Denetim kaydı yazar. Asla hata fırlatmaz; denetim yazılamazsa servis durmamalı. */
export function audit(db: Db, ip: string, action: string, detail = ''): void {
  try {
    db.prepare('INSERT INTO audit_log (ts, ip, action, detail) VALUES (?, ?, ?, ?)').run(nowIso(), ip, action, detail.slice(0, 2000));
  } catch (err) {
    console.error('[denetim] yazılamadı:', (err as Error).message);
  }
}

/** Saklama süresini aşan kayıtları siler. */
export function pruneAudit(db: Db, retentionDays: number): number {
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
  const res = db.prepare('DELETE FROM audit_log WHERE ts < ?').run(cutoff);
  return Number(res.changes);
}

// Yetkisiz IP'lerin her isteği kaydı doldurmasın: IP başına saatte bir kayıt.
const deniedSeen = new Map<string, number>();
export function auditDenied(db: Db, ip: string, url: string): void {
  const now = Date.now();
  const last = deniedSeen.get(ip) ?? 0;
  if (now - last < 3_600_000) return;
  deniedSeen.set(ip, now);
  audit(db, ip, 'erisim.reddedildi', url);
}
