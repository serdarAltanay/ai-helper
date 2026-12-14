import { BlockList, isIPv4, isIPv6 } from 'node:net';
import type { Role } from '@yonga/protocol';

/** Soketten gelen adresi karşılaştırılabilir hale getirir (::ffff:10.0.0.5 -> 10.0.0.5). */
export function normalizeIp(raw: string | undefined | null): string {
  if (!raw) return '';
  let ip = raw.trim().toLowerCase();
  const zone = ip.indexOf('%');
  if (zone >= 0) ip = ip.slice(0, zone);
  if (ip.startsWith('::ffff:') && isIPv4(ip.slice(7))) ip = ip.slice(7);
  return ip;
}

export function isLoopback(ip: string): boolean {
  return ip === '::1' || ip.startsWith('127.');
}

export interface ParsedAddress {
  /** Kaydedilecek kanonik biçim. */
  canonical: string;
  family: 'ipv4' | 'ipv6';
  base: string;
  prefix: number | null;
}

/** "10.0.0.12", "10.0.0.0/24", "fd00::/64" biçimlerini doğrular. Geçersizse hata mesajı döner. */
export function parseAddress(input: string): ParsedAddress | string {
  const s = input.trim().toLowerCase();
  if (!s) return 'Adres boş olamaz.';
  const [rawBase, rawPrefix, extra] = s.split('/');
  if (extra !== undefined) return 'Geçersiz biçim.';
  const base = normalizeIp(rawBase);
  const family = isIPv4(base) ? 'ipv4' : isIPv6(base) ? 'ipv6' : null;
  if (!family) return `Geçerli bir IPv4/IPv6 adresi değil: ${rawBase}`;
  if (rawPrefix === undefined) return { canonical: base, family, base, prefix: null };
  if (!/^\d{1,3}$/.test(rawPrefix)) return 'CIDR ön eki sayı olmalı.';
  const prefix = Number(rawPrefix);
  const max = family === 'ipv4' ? 32 : 128;
  if (prefix < 0 || prefix > max) return `CIDR ön eki 0-${max} arasında olmalı.`;
  if (prefix === 0) return 'Tüm adresleri açan /0 kabul edilmez.';
  return { canonical: `${base}/${prefix}`, family, base, prefix };
}

interface Entry {
  address: string;
  role: Role;
}

/**
 * İzin listesi eşleştirici. Bir IP birden fazla kayda uyarsa en yetkili rol kazanır (admin > user).
 * Veritabanı değiştiğinde `load` yeniden çağrılır.
 */
export class IpMatcher {
  private admins = new BlockList();
  private users = new BlockList();

  load(entries: Entry[]): void {
    const admins = new BlockList();
    const users = new BlockList();
    for (const e of entries) {
      const p = parseAddress(e.address);
      if (typeof p === 'string') continue; // bozuk kayıt sessizce atlanır; panelde zaten doğrulanıyor
      const list = e.role === 'admin' ? admins : users;
      if (p.prefix === null) list.addAddress(p.base, p.family);
      else list.addSubnet(p.base, p.prefix, p.family);
    }
    this.admins = admins;
    this.users = users;
  }

  resolve(ip: string): Role | null {
    const family = isIPv4(ip) ? 'ipv4' : isIPv6(ip) ? 'ipv6' : null;
    if (!family) return null;
    if (this.admins.check(ip, family)) return 'admin';
    if (this.users.check(ip, family)) return 'user';
    return null;
  }
}
