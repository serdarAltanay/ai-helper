import { statSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AllowedIp, AllowedIpInput, AuditEntry, BackendInput, BackupItem, ProfileId, Role, SystemInfo } from '@yonga/protocol';
import { Install } from '@yonga/kurulum';
import type { Deps } from '../deps.ts';
import { nowIso, SCHEMA_VERSION } from '../db.ts';
import { audit } from '../audit.ts';
import { isLoopback, parseAddress } from '../ip.ts';
import { getSystemPrompt, setSystemPrompt, DEFAULT_SYSTEM_PROMPT } from '../prompts.ts';
import { applyAyarlar } from '../profil.ts';
import {
  adminCookie,
  adminTokenOf,
  checkAdminPassword,
  clearAdminCookie,
  createAdminSession,
  deleteAdminSession,
  deleteAllAdminSessions,
  isAdminPasswordSet,
  requireAdmin,
  setAdminPassword,
  validatePasswordStrength,
} from '../security.ts';

interface IpRow {
  id: number;
  address: string;
  label: string;
  role: Role;
  enabled: number;
  created_at: string;
}

const toIpDto = (r: IpRow): AllowedIp => ({
  id: r.id,
  address: r.address,
  label: r.label,
  role: r.role,
  enabled: r.enabled === 1,
  createdAt: r.created_at,
});

// Kaba kuvvet koruması: IP başına 5 hatalı denemeden sonra 5 dakika kilit.
const failures = new Map<string, { count: number; until: number }>();
function lockedOut(ip: string): boolean {
  const f = failures.get(ip);
  return !!f && f.count >= 5 && Date.now() < f.until;
}
function recordFailure(ip: string): void {
  const f = failures.get(ip) ?? { count: 0, until: 0 };
  if (Date.now() > f.until) f.count = 0;
  f.count++;
  f.until = Date.now() + 5 * 60_000;
  failures.set(ip, f);
}

/** maxConcurrent / contextLength (yılan_yazımı da kabul edilir). undefined: gövdede yok; string: hata. */
function readLimits(b: Record<string, unknown>): { maxConcurrent?: number; contextLength?: number | null } | string {
  const out: { maxConcurrent?: number; contextLength?: number | null } = {};
  const mc = b.maxConcurrent ?? b.max_concurrent;
  if (mc !== undefined && mc !== null) {
    if (typeof mc !== 'number' || !Number.isInteger(mc) || mc < 0 || mc > 1024) return 'Eşzamanlı istek sınırı 0 (sınırsız) ile 1024 arasında tam sayı olmalı.';
    out.maxConcurrent = mc;
  }
  const cl = 'contextLength' in b ? b.contextLength : b.context_length;
  if (cl !== undefined) {
    if (cl === null || cl === 0) out.contextLength = null;
    else if (typeof cl !== 'number' || !Number.isInteger(cl) || cl < 256 || cl > 16_777_216) return 'Bağlam uzunluğu boş (otomatik) ya da 256 ile 16777216 arasında tam sayı olmalı.';
    else out.contextLength = cl;
  }
  return out;
}

function validUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function adminRoutes(app: FastifyInstance, deps: Deps): void {
  const { db, cfg, access, registry } = deps;
  const guard = { preHandler: requireAdmin(db) };

  // ------------------------------------------------------------ oturum

  app.post<{ Body: { password?: string } }>('/api/admin/setup', async (req, reply) => {
    const { ip } = req.ctx;
    if (isAdminPasswordSet(db)) return reply.code(409).send({ error: 'Yönetici parolası zaten belirlenmiş.' });
    if (!isLoopback(ip)) return reply.code(403).send({ error: 'İlk kurulum yalnızca sunucunun kendisinden (localhost) yapılabilir.' });
    const password = req.body?.password ?? '';
    const weak = validatePasswordStrength(password);
    if (weak) return reply.code(400).send({ error: weak });
    setAdminPassword(db, password);
    const token = createAdminSession(db, ip, cfg.adminSessionHours);
    audit(db, ip, 'yonetici.kurulum');
    return reply.header('set-cookie', adminCookie(token, cfg.adminSessionHours)).send({ ok: true });
  });

  app.post<{ Body: { password?: string } }>('/api/admin/login', async (req, reply) => {
    const { ip, role } = req.ctx;
    if (role !== 'admin') return reply.code(403).send({ error: 'Bu IP adresi yönetici olarak tanımlı değil.' });
    if (!isAdminPasswordSet(db)) return reply.code(409).send({ error: 'Önce yönetici parolası belirlenmeli.' });
    if (lockedOut(ip)) return reply.code(429).send({ error: 'Çok fazla hatalı deneme. 5 dakika sonra tekrar deneyin.' });
    if (!checkAdminPassword(db, req.body?.password ?? '')) {
      recordFailure(ip);
      audit(db, ip, 'yonetici.giris.hatali');
      return reply.code(401).send({ error: 'Parola hatalı.' });
    }
    failures.delete(ip);
    const token = createAdminSession(db, ip, cfg.adminSessionHours);
    audit(db, ip, 'yonetici.giris');
    return reply.header('set-cookie', adminCookie(token, cfg.adminSessionHours)).send({ ok: true });
  });

  app.post('/api/admin/logout', async (req, reply) => {
    const token = adminTokenOf(req);
    if (token) deleteAdminSession(db, token);
    return reply.header('set-cookie', clearAdminCookie()).send({ ok: true });
  });

  app.post<{ Body: { current?: string; next?: string } }>('/api/admin/password', guard, async (req, reply) => {
    const { ip } = req.ctx;
    if (!checkAdminPassword(db, req.body?.current ?? '')) return reply.code(401).send({ error: 'Mevcut parola hatalı.' });
    const next = req.body?.next ?? '';
    const weak = validatePasswordStrength(next);
    if (weak) return reply.code(400).send({ error: weak });
    setAdminPassword(db, next);
    deleteAllAdminSessions(db);
    const token = createAdminSession(db, ip, cfg.adminSessionHours);
    audit(db, ip, 'yonetici.parola.degisti', 'tüm diğer oturumlar kapatıldı');
    return reply.header('set-cookie', adminCookie(token, cfg.adminSessionHours)).send({ ok: true });
  });

  // ------------------------------------------------------------ IP izin listesi

  app.get('/api/admin/ips', guard, async () => {
    const rows = db.prepare('SELECT * FROM allowed_ips ORDER BY role DESC, address').all() as unknown as IpRow[];
    return rows.map(toIpDto);
  });

  /** Değişikliği uygular; yöneticinin kendi erişimini kaybettirecekse geri alır. */
  function applyIpChange(ip: string, change: () => void): string | null {
    db.exec('BEGIN');
    try {
      change();
      access.reload();
      if (access.resolve(ip) !== 'admin') {
        db.exec('ROLLBACK');
        access.reload();
        return 'Bu değişiklik kendi yönetici erişiminizi kaldırır; uygulanmadı.';
      }
      db.exec('COMMIT');
      return null;
    } catch (err) {
      db.exec('ROLLBACK');
      access.reload();
      throw err;
    }
  }

  app.post<{ Body: AllowedIpInput }>('/api/admin/ips', guard, async (req, reply) => {
    const b = req.body;
    const parsed = parseAddress(b?.address ?? '');
    if (typeof parsed === 'string') return reply.code(400).send({ error: parsed });
    if (b.role !== 'user' && b.role !== 'admin') return reply.code(400).send({ error: 'Rol "user" veya "admin" olmalı.' });
    const exists = db.prepare('SELECT 1 FROM allowed_ips WHERE address = ?').get(parsed.canonical);
    if (exists) return reply.code(409).send({ error: `${parsed.canonical} zaten listede.` });
    db.prepare('INSERT INTO allowed_ips (address, label, role, enabled, created_at) VALUES (?, ?, ?, ?, ?)').run(
      parsed.canonical,
      (b.label ?? '').trim().slice(0, 120),
      b.role,
      b.enabled === false ? 0 : 1,
      nowIso(),
    );
    access.reload();
    audit(db, req.ctx.ip, 'ip.eklendi', `${parsed.canonical} (${b.role}) ${b.label ?? ''}`);
    return reply.code(201).send({ ok: true });
  });

  app.patch<{ Params: { id: string }; Body: Partial<AllowedIpInput> }>('/api/admin/ips/:id', guard, async (req, reply) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM allowed_ips WHERE id = ?').get(id) as IpRow | undefined;
    if (!row) return reply.code(404).send({ error: 'Kayıt bulunamadı.' });
    const b = req.body ?? {};
    let address = row.address;
    if (b.address !== undefined) {
      const parsed = parseAddress(b.address);
      if (typeof parsed === 'string') return reply.code(400).send({ error: parsed });
      address = parsed.canonical;
    }
    const role = b.role ?? row.role;
    if (role !== 'user' && role !== 'admin') return reply.code(400).send({ error: 'Geçersiz rol.' });
    const label = b.label !== undefined ? b.label.trim().slice(0, 120) : row.label;
    const enabled = b.enabled !== undefined ? (b.enabled ? 1 : 0) : row.enabled;
    const err = applyIpChange(req.ctx.ip, () => {
      db.prepare('UPDATE allowed_ips SET address = ?, label = ?, role = ?, enabled = ? WHERE id = ?').run(address, label, role, enabled, id);
    });
    if (err) return reply.code(409).send({ error: err });
    audit(db, req.ctx.ip, 'ip.guncellendi', `${row.address} -> ${address} (${role}, ${enabled ? 'etkin' : 'devre dışı'})`);
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/admin/ips/:id', guard, async (req, reply) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM allowed_ips WHERE id = ?').get(id) as IpRow | undefined;
    if (!row) return reply.code(404).send({ error: 'Kayıt bulunamadı.' });
    const err = applyIpChange(req.ctx.ip, () => {
      db.prepare('DELETE FROM allowed_ips WHERE id = ?').run(id);
    });
    if (err) return reply.code(409).send({ error: err });
    audit(db, req.ctx.ip, 'ip.silindi', `${row.address} (${row.role}) ${row.label}`);
    return { ok: true };
  });

  // ------------------------------------------------------------ model sunucuları

  app.get('/api/admin/backends', guard, async () => registry.list());

  app.post<{ Body: BackendInput }>('/api/admin/backends', guard, async (req, reply) => {
    const b = req.body;
    const name = (b?.name ?? '').trim();
    const baseUrl = (b?.baseUrl ?? '').trim().replace(/\/+$/, '');
    const model = (b?.model ?? '').trim();
    if (!name || !model) return reply.code(400).send({ error: 'Ad ve model adı zorunlu.' });
    if (!validUrl(baseUrl)) return reply.code(400).send({ error: 'Adres http:// veya https:// ile başlayan geçerli bir URL olmalı (ör. http://10.0.0.50:8000/v1).' });
    if (db.prepare('SELECT 1 FROM backends WHERE name = ?').get(name)) return reply.code(409).send({ error: `"${name}" adı kullanımda.` });
    const limits = readLimits(b as unknown as Record<string, unknown>);
    if (typeof limits === 'string') return reply.code(400).send({ error: limits });
    const etiket = typeof b.etiket === 'string' ? b.etiket.trim().slice(0, 80) : '';
    const res = db
      .prepare('INSERT INTO backends (name, base_url, model, api_key, enabled, created_at, max_concurrent, context_length, etiket) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(name, baseUrl, model, b.apiKey ?? '', b.enabled === false ? 0 : 1, nowIso(), limits.maxConcurrent ?? 0, limits.contextLength ?? null, etiket);
    const row = registry.row(Number(res.lastInsertRowid))!;
    audit(db, req.ctx.ip, 'model.eklendi', `${name} ${baseUrl} ${model}`);
    return reply.code(201).send(await registry.check(row));
  });

  app.patch<{ Params: { id: string }; Body: Partial<BackendInput> }>('/api/admin/backends/:id', guard, async (req, reply) => {
    const row = registry.row(Number(req.params.id));
    if (!row) return reply.code(404).send({ error: 'Sunucu bulunamadı.' });
    const b = req.body ?? {};
    const name = b.name !== undefined ? b.name.trim() : row.name;
    const baseUrl = b.baseUrl !== undefined ? b.baseUrl.trim().replace(/\/+$/, '') : row.base_url;
    const model = b.model !== undefined ? b.model.trim() : row.model;
    const apiKey = b.apiKey !== undefined ? b.apiKey : row.api_key;
    const enabled = b.enabled !== undefined ? (b.enabled ? 1 : 0) : row.enabled;
    if (!name || !model) return reply.code(400).send({ error: 'Ad ve model adı zorunlu.' });
    if (!validUrl(baseUrl)) return reply.code(400).send({ error: 'Geçerli bir URL girin.' });
    const clash = db.prepare('SELECT 1 FROM backends WHERE name = ? AND id <> ?').get(name, row.id);
    if (clash) return reply.code(409).send({ error: `"${name}" adı kullanımda.` });
    const limits = readLimits(b as unknown as Record<string, unknown>);
    if (typeof limits === 'string') return reply.code(400).send({ error: limits });
    const maxConcurrent = limits.maxConcurrent ?? row.max_concurrent;
    const contextLength = limits.contextLength !== undefined ? limits.contextLength : row.context_length;
    const etiket = typeof b.etiket === 'string' ? b.etiket.trim().slice(0, 80) : row.etiket;
    db.prepare('UPDATE backends SET name = ?, base_url = ?, model = ?, api_key = ?, enabled = ?, max_concurrent = ?, context_length = ?, etiket = ? WHERE id = ?').run(
      name,
      baseUrl,
      model,
      apiKey,
      enabled,
      maxConcurrent,
      contextLength,
      etiket,
      row.id,
    );
    const connChanged = baseUrl !== row.base_url || model !== row.model || apiKey !== row.api_key || enabled !== row.enabled;
    if (connChanged) registry.forget(row.id);
    registry.kuyruk.setLimit(row.id, maxConcurrent);
    const changes = [
      name !== row.name ? `ad ${row.name} → ${name}` : '',
      baseUrl !== row.base_url ? `adres ${baseUrl}` : '',
      model !== row.model ? `model ${model}` : '',
      apiKey !== row.api_key ? (apiKey ? 'anahtar değişti' : 'anahtar silindi') : '',
      enabled !== row.enabled ? (enabled ? 'etkin' : 'devre dışı') : '',
      maxConcurrent !== row.max_concurrent ? `eşzamanlı ${maxConcurrent || 'sınırsız'}` : '',
      contextLength !== row.context_length ? `bağlam ${contextLength ?? 'otomatik'}` : '',
      etiket !== row.etiket ? `etiket "${etiket}"` : '',
    ].filter(Boolean);
    audit(db, req.ctx.ip, 'model.guncellendi', `${row.name}: ${changes.join(', ') || 'değişiklik yok'}`);
    const updated = registry.row(row.id)!;
    return enabled && connChanged ? registry.check(updated) : registry.toDto(updated);
  });

  app.delete<{ Params: { id: string } }>('/api/admin/backends/:id', guard, async (req, reply) => {
    const row = registry.row(Number(req.params.id));
    if (!row) return reply.code(404).send({ error: 'Sunucu bulunamadı.' });
    db.prepare('DELETE FROM backends WHERE id = ?').run(row.id);
    registry.forget(row.id);
    audit(db, req.ctx.ip, 'model.silindi', `${row.name} ${row.base_url}`);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/admin/backends/:id/check', guard, async (req, reply) => {
    const row = registry.row(Number(req.params.id));
    if (!row) return reply.code(404).send({ error: 'Sunucu bulunamadı.' });
    return registry.check(row);
  });

  // ------------------------------------------------------------ profiller (yedek zinciri)

  app.get('/api/admin/profiles', guard, async () => registry.profiles());

  app.put<{ Params: { id: string }; Body: { chain?: number[] } }>('/api/admin/profiles/:id/chain', guard, async (req, reply) => {
    const id = req.params.id;
    if (!registry.profileExists(id)) return reply.code(404).send({ error: 'Profil bulunamadı.' });
    const chain = req.body?.chain;
    if (!Array.isArray(chain) || chain.some((x) => !Number.isInteger(x))) return reply.code(400).send({ error: 'Zincir bir sayı dizisi olmalı.' });
    if (new Set(chain).size !== chain.length) return reply.code(400).send({ error: 'Aynı sunucu zincirde iki kez olamaz.' });
    for (const bid of chain) if (!registry.row(bid)) return reply.code(400).send({ error: `Sunucu ${bid} bulunamadı.` });
    registry.setChain(id as ProfileId, chain);
    const names = chain.map((bid) => registry.row(bid)!.name).join(' → ');
    audit(db, req.ctx.ip, 'profil.zincir', `${id}: ${names || '(boş)'}`);
    return { ok: true };
  });

  /**
   * Profil ayarları (efor). Gövde: {varsayilan, yuksek, dusunmeButcesi, yuksekDusunmeButcesi, baslikZamanAsimiSn,
   * durmaZamanAsimiSn}. Gövdede olmayan alan değişmez; null temizler. Kurulum sihirbazı da bu ucu çağırır.
   */
  app.put<{ Params: { id: string }; Body: unknown }>('/api/admin/profiles/:id/ayarlar', guard, async (req, reply) => {
    const id = req.params.id;
    if (!registry.profileExists(id)) return reply.code(404).send({ error: 'Profil bulunamadı.' });
    const next = applyAyarlar(registry.settings(id), req.body);
    if (typeof next === 'string') return reply.code(400).send({ error: next });
    registry.setSettings(id, next);
    const parts = [
      `düşünme ${fmtBudget(next.dusunmeButcesi)}`,
      `yüksek ${fmtBudget(next.yuksekDusunmeButcesi ?? next.dusunmeButcesi)}`,
      `başlık ${next.baslikZamanAsimiSn ?? '-'} sn`,
      `durma ${next.durmaZamanAsimiSn ?? '-'} sn`,
      Object.keys(next.varsayilan).length ? `varsayılan: ${Object.keys(next.varsayilan).join(',')}` : '',
      Object.keys(next.yuksek).length ? `yüksek: ${Object.keys(next.yuksek).join(',')}` : '',
    ].filter(Boolean);
    audit(db, req.ctx.ip, 'profil.ayarlar', `${id}: ${parts.join('; ')}`);
    return { ok: true, ayarlar: next };
  });

  // ------------------------------------------------------------ sistem istemi

  app.get('/api/admin/prompt', guard, async () => ({ value: getSystemPrompt(db), defaultValue: DEFAULT_SYSTEM_PROMPT }));

  app.put<{ Body: { value?: string } }>('/api/admin/prompt', guard, async (req, reply) => {
    const value = req.body?.value;
    if (typeof value !== 'string' || !value.trim()) return reply.code(400).send({ error: 'Sistem istemi boş olamaz.' });
    setSystemPrompt(db, value);
    audit(db, req.ctx.ip, 'istem.guncellendi', `${value.length} karakter`);
    return { ok: true };
  });

  // ------------------------------------------------------------ denetim ve sistem

  app.get<{ Querystring: { limit?: string; q?: string } }>('/api/admin/audit', guard, async (req) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 300, 1), 2000);
    const q = (req.query.q ?? '').trim();
    const rows = q
      ? db
          .prepare('SELECT * FROM audit_log WHERE ip LIKE ? OR action LIKE ? OR detail LIKE ? ORDER BY id DESC LIMIT ?')
          .all(`%${q}%`, `%${q}%`, `%${q}%`, limit)
      : db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit);
    return rows as unknown as AuditEntry[];
  });

  app.get('/api/admin/system', guard, async (): Promise<SystemInfo> => {
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    let dbSizeBytes = 0;
    for (const f of ['yonga.db', 'yonga.db-wal']) {
      try {
        dbSizeBytes += statSync(join(cfg.dataDir, f)).size;
      } catch {
        /* dosya yok */
      }
    }
    return {
      version: deps.version,
      nodeVersion: process.versions.node,
      sqliteVersion: process.versions.sqlite ?? '?',
      dataDir: cfg.dataDir,
      dbSizeBytes,
      schemaVersion: SCHEMA_VERSION,
      uptimeSec: Math.round(process.uptime()),
      conversationCount: count('SELECT COUNT(*) AS n FROM conversations'),
      messageCount: count('SELECT COUNT(*) AS n FROM messages'),
      install: installSummary(),
      backups: {
        dir: cfg.backupDir,
        keepDays: cfg.backupKeepDays,
        items: deps.backups.list().slice(0, 30).map(({ name, sizeBytes, createdAt }) => ({ name, sizeBytes, createdAt })),
      },
    };
  });

  app.post('/api/admin/backup', guard, async (req): Promise<BackupItem> => {
    const b = await deps.backups.run('elle');
    audit(db, req.ctx.ip, 'yedek.alindi', b.name);
    return { name: b.name, sizeBytes: b.sizeBytes, createdAt: b.createdAt };
  });
}

function fmtBudget(b: number | null): string {
  if (b === null) return 'model varsayılanı';
  if (b === 0) return 'kapalı';
  if (b < 0) return 'sınırsız';
  return `${b} token`;
}

function installSummary(): SystemInfo['install'] {
  const inst = Install.current();
  if (!inst) return null;
  try {
    const info = inst.info();
    return {
      root: inst.root,
      role: info.rol,
      active: inst.active(),
      versions: inst.versions(),
      history: info.gecmis.slice(-10).reverse().map(({ tarih, islem, surum, onceki }) => ({ tarih, islem, surum, onceki })),
    };
  } catch {
    return null;
  }
}
