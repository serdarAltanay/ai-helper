// Gateway uygulamasını kurar (rotalar, erişim denetimi, servisler). main.ts dinlemeyi ve süreç sinyallerini,
// testler ise kendi geçici yapılandırmalarıyla bu fonksiyonu kullanır.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import type { IstemciBilgisi, Me, Role } from '@yonga/protocol';
import type { GatewayConfig } from './config.ts';
import { openDb, nowIso } from './db.ts';
import { AccessControl, adminTokenOf, deniedHtml, isAdminPasswordSet, isAdminSessionValid, parseCookies } from './security.ts';
import { ISTEMCI_AD_BASLIGI, ISTEMCI_BASLIGI, ISTEMCI_CEREZI, istemciCerezi, IstemciDeposu, temizAd, type Sahip } from './istemci.ts';
import { BackendRegistry } from './backends.ts';
import { auditDenied, pruneAudit } from './audit.ts';
import { isLoopback, normalizeIp } from './ip.ts';
import { adminRoutes } from './routes/admin.ts';
import { chatRoutes } from './routes/chat.ts';
import { openaiRoutes } from './routes/openai.ts';
import { ragRoutes } from './routes/rag.ts';
import { kuyrukRoutes } from './routes/kuyruk.ts';
import { sunucuRoutes } from './routes/sunucu.ts';
import { RagService } from './rag.ts';
import { BackupService } from './backup.ts';
import { updateRoutes } from './routes/update.ts';
import { eklerRoutes } from './routes/ekler.ts';
import { gorselRoutes } from './routes/gorsel.ts';
import { EkDeposu } from './ekler.ts';
import { GorselUretici } from './gorsel-uretim.ts';
import type { Deps } from './deps.ts';

declare module 'fastify' {
  interface FastifyRequest {
    ctx: { ip: string; role: Role; sahip: Sahip };
  }
}

export const VERSION: string = (
  JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')) as { version: string }
).version;

export interface GatewayApp {
  app: FastifyInstance;
  deps: Deps;
  hasWeb: boolean;
  /** Sağlık kontrolü, RAG işleyicisi, yedek ve denetim temizliği zamanlayıcıları. */
  startServices(): void;
  /** Zamanlayıcıları durdurur, sunucuyu ve veritabanını kapatır. */
  close(): Promise<void>;
}

export async function buildApp(cfg: GatewayConfig, opts: { logger?: boolean; devSeed?: boolean } = {}): Promise<GatewayApp> {
  const db = openDb(cfg.dataDir);
  const access = new AccessControl(db, cfg.trustLocalhost);
  const registry = new BackendRegistry(db, cfg.upstreamTimeoutSec, cfg.upstreamIdleTimeoutSec);

  const app = Fastify({
    logger: opts.logger === false ? false : { level: 'info' },
    disableRequestLogging: true,
    bodyLimit: 64 * 1024 * 1024, // ajan istekleri uzun bağlam taşır
    trustProxy: false, // IP doğrudan soketten okunur; araya proxy konursa bilinçli olarak açılmalı
  });

  const rag = new RagService(db, registry, cfg.dataDir, (msg) => app.log.info(`[rag] ${msg}`));
  const backups = new BackupService(db, cfg.backupDir, cfg.backupKeepDays, (msg) => app.log.info(`[yedek] ${msg}`));
  const istemciler = new IstemciDeposu(db);
  const ekler = new EkDeposu(db, cfg.dataDir, istemciler);
  const gorsel = new GorselUretici(cfg, registry, (msg) => app.log.info(`[gorsel] ${msg}`));
  const deps: Deps = { db, cfg, access, registry, rag, backups, ekler, gorsel, istemciler, version: VERSION };

  if (opts.devSeed) devSeed(deps);

  app.decorateRequest('ctx', null as unknown as { ip: string; role: Role; sahip: Sahip });

  // Her istek: IP -> rol. Listede olmayan IP hiçbir uca erişemez.
  app.addHook('onRequest', async (req, reply) => {
    const ip = normalizeIp(req.socket.remoteAddress);
    const role = access.resolve(ip);
    if (!role) {
      auditDenied(db, ip, `${req.method} ${req.url}`);
      const wantsHtml = (req.headers.accept ?? '').includes('text/html');
      if (wantsHtml) return reply.code(403).type('text/html; charset=utf-8').send(deniedHtml(ip, cfg.appName));
      return reply.code(403).send({ error: `Bu bilgisayarın (${ip}) erişim izni yok. IP adresini yöneticiye iletin.`, ip });
    }
    // Geçmişin sahibi (istemci anahtarı); yalnızca API isteklerinde gerekir.
    const api = req.url.startsWith('/api/') || req.url.startsWith('/v1/');
    const sahip = api
      ? istemciler.tani(ip, { baslik: baslik(req.headers[ISTEMCI_BASLIGI]), ad: adBasligi(req.headers[ISTEMCI_AD_BASLIGI]), cerez: parseCookies(req.headers.cookie)[ISTEMCI_CEREZI] })
      : { ip, istemciId: null, ad: null };
    req.ctx = { ip, role, sahip };
  });

  app.get('/api/me', async (req, reply): Promise<Me> => {
    const setupRequired = !isAdminPasswordSet(db);
    // Sayfa doğrudan Gateway'den açıldı (yerel ajan üzerinden değil): tarayıcıya kalıcı istemci anahtarı verilir.
    if (!req.headers[ISTEMCI_BASLIGI] && /Mozilla\//.test(req.headers['user-agent'] ?? '')) {
      let anahtar = parseCookies(req.headers.cookie)[ISTEMCI_CEREZI];
      if (!istemciler.bilinenAnahtar(anahtar)) {
        const v = istemciler.tarayiciyaVer(req.ctx.ip);
        anahtar = v.anahtar;
        req.ctx.sahip = v.sahip;
      }
      reply.header('set-cookie', istemciCerezi(anahtar!));
    }
    return {
      ip: req.ctx.ip,
      role: req.ctx.role,
      admin: {
        setupRequired,
        canSetup: setupRequired && isLoopback(req.ctx.ip),
        loggedIn: req.ctx.role === 'admin' && isAdminSessionValid(db, adminTokenOf(req), req.ctx.ip),
      },
      appName: cfg.appName,
      version: VERSION,
      istemci: istemciBilgisi(req.ctx.sahip),
    };
  });

  const istemciBilgisi = (s: Sahip): IstemciBilgisi => ({ ad: s.ad, ajan: istemciler.ajan(s) });

  /** Bu bilgisayarda yerel ajan çalışıyor mu? Gateway'den açılan sayfa Ajan bölümünü oraya yönlendirir. */
  app.get('/api/istemci', async (req): Promise<IstemciBilgisi> => istemciBilgisi(req.ctx.sahip));

  /** Yerel ajan açılışta ve dakikada bir haber verir; kapanırken port null gelir. */
  app.post<{ Body: { port?: unknown; surum?: unknown; sohbet?: unknown } }>('/api/istemci/ajan', async (req, reply) => {
    const id = req.ctx.sahip.istemciId;
    if (!req.headers[ISTEMCI_BASLIGI] || id === null) return reply.code(400).send({ error: 'İstemci anahtarı gerekli.' });
    const port = req.body?.port ?? null;
    if (port !== null && (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535)) return reply.code(400).send({ error: 'Geçersiz port.' });
    const sohbet = req.body?.sohbet;
    istemciler.ajanBildir(id, port, temizAd(req.body?.surum) || null, typeof sohbet === 'number' && Number.isInteger(sohbet) && sohbet > 0 ? sohbet : 0);
    return { ok: true };
  });

  app.get('/api/health', async () => ({ ok: true, version: VERSION, time: nowIso() }));

  adminRoutes(app, deps);
  chatRoutes(app, deps);
  openaiRoutes(app, deps);
  ragRoutes(app, deps);
  kuyrukRoutes(app, deps);
  sunucuRoutes(app, deps);
  eklerRoutes(app, deps);
  gorselRoutes(app, deps);
  updateRoutes(app);

  // Derlenmiş web arayüzü
  const hasWeb = existsSync(join(cfg.webDist, 'index.html'));
  if (hasWeb) {
    await app.register(fastifyStatic, { root: cfg.webDist, index: ['index.html'] });
  }
  app.setNotFoundHandler((req, reply) => {
    const isApi = req.url.startsWith('/api/') || req.url.startsWith('/v1/');
    if (hasWeb && req.method === 'GET' && !isApi) return reply.sendFile('index.html');
    return reply.code(404).send({ error: 'Bulunamadı.' });
  });

  let auditTimer: NodeJS.Timeout | null = null;
  let started = false;
  return {
    app,
    deps,
    hasWeb,
    startServices() {
      started = true;
      // Denetim kaydı temizliği: açılışta ve günde bir.
      const pruned = pruneAudit(db, cfg.auditRetentionDays);
      if (pruned) app.log.info(`${pruned} eski denetim kaydı silindi`);
      // Gönderilmeden bırakılan ekler de günde bir temizlenir.
      const eski = ekler.temizle();
      if (eski) app.log.info(`${eski} gönderilmemiş ek silindi`);
      istemciler.temizle();
      auditTimer = setInterval(() => {
        pruneAudit(db, cfg.auditRetentionDays);
        ekler.temizle();
        istemciler.temizle();
      }, 86_400_000);
      auditTimer.unref();
      registry.start(cfg.healthIntervalSec);
      rag.start();
      backups.start();
    },
    async close() {
      if (auditTimer) clearInterval(auditTimer);
      gorsel.kapat();
      registry.stop();
      if (started) {
        rag.stop();
        backups.stop();
      }
      await app.close();
      db.close();
    },
  };
}

const baslik = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

/** Bilgisayar adı başlığı yüzde kodlu gelir (ASCII dışı ad olabilir). */
function adBasligi(v: string | string[] | undefined): string | undefined {
  const s = baslik(v);
  if (!s) return undefined;
  try {
    return decodeURIComponent(s);
  } catch {
    return undefined;
  }
}

/** Geliştirme ortamı: model sunucusu tanımlı değilse sahte (mock) sunucuları ekle. */
function devSeed({ db, registry }: Deps): void {
  const count = (db.prepare('SELECT COUNT(*) AS n FROM backends').get() as { n: number }).n;
  if (count === 0) {
    const ins = db.prepare('INSERT INTO backends (name, base_url, model, enabled, created_at) VALUES (?, ?, ?, 1, ?)');
    const a = Number(ins.run('mock-gpu-01', 'http://127.0.0.1:8790/v1', 'mock-model', nowIso()).lastInsertRowid);
    const b = Number(ins.run('mock-gpu-02', 'http://127.0.0.1:8791/v1', 'mock-model', nowIso()).lastInsertRowid);
    registry.setChain('sohbet', [a, b]);
    registry.setChain('ajan', [a, b]);
    registry.setChain('hizli', [a]);
    console.log('[geliştirme] sahte model sunucuları eklendi: mock-gpu-01 (8790), mock-gpu-02 (8791)');
  }
  // Sahte embedding / rerank sunucuları (aynı mock süreç; ayrı model adlarıyla).
  const hasEmb = db.prepare("SELECT 1 FROM backends WHERE name = 'mock-embed'").get();
  if (!hasEmb) {
    const ins = db.prepare('INSERT INTO backends (name, base_url, model, enabled, created_at) VALUES (?, ?, ?, 1, ?)');
    const e = Number(ins.run('mock-embed', 'http://127.0.0.1:8790/v1', 'mock-embed-256', nowIso()).lastInsertRowid);
    const r = Number(ins.run('mock-rerank', 'http://127.0.0.1:8790/v1', 'mock-reranker', nowIso()).lastInsertRowid);
    registry.setChain('embedding', [e]);
    registry.setChain('rerank', [r]);
    console.log('[geliştirme] sahte embedding ve rerank sunucuları eklendi');
  }
  // Derin profili (şema 3) sonradan geldi: zinciri boşsa ilk sahte sunucuya bağla.
  const derin = registry.profiles().find((p) => p.id === 'derin');
  const mock = db.prepare("SELECT id FROM backends WHERE name = 'mock-gpu-01'").get() as { id: number } | undefined;
  if (derin && derin.chain.length === 0 && mock) {
    registry.setChain('derin', [mock.id]);
    console.log('[geliştirme] derin profili mock-gpu-01 sunucusuna bağlandı');
  }
  // Yüksek profili (şema 4): zinciri boşsa ajan profilininkiyle aynı.
  const profiller = registry.profiles();
  const yuksek = profiller.find((p) => p.id === 'yuksek');
  const ajan = profiller.find((p) => p.id === 'ajan');
  if (yuksek && yuksek.chain.length === 0 && ajan && ajan.chain.length > 0) {
    registry.setChain('yuksek', ajan.chain);
    console.log('[geliştirme] yüksek profili ajan zincirine bağlandı');
  }
}
