// `yonga ui` — geliştirici makinesinde, YALNIZCA 127.0.0.1 üzerinde çalışan yerel sunucu.
//  - Web arayüzünün derlenmiş dosyalarını sunar (Sohbet + Ajan + Yönetim tek uygulama).
//  - /api ve /v1 isteklerini Gateway'e aktarır (Gateway istemcinin IP'sini görür; izin listesi aynen geçerli).
//  - /agent/api: klasör seçimi, yonga oturumları, olay akışı (SSE), izin yanıtları, geri alma.
//
// Güvenlik: ajan komut çalıştırabildiği için bu sunucuya yalnızca kullanıcının tarayıcısı erişebilmeli.
//  - Yalnızca loopback'e bağlanır.
//  - Host başlığı denetlenir (DNS rebinding'e karşı).
//  - Her API isteği `x-yonga-anahtar` başlığı ister (anahtar `yonga ui` açılırken adres çubuğuyla iletilir ve
//    tarayıcıda saklanır). Özel başlık, başka sitelerin tarayıcı üzerinden istek atmasını (CSRF) da engeller.
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import type {
  AgentEffort,
  AgentEnvelope,
  AgentEvent,
  AgentInfo,
  AgentMode,
  AgentSessionInfo,
  AgentSessionState,
  FolderInspection,
  JobState,
  PermissionDecision,
  PermissionRequest,
} from '@yonga/protocol';
import {
  AgentSession,
  deleteSessionFiles,
  isEffort,
  isSessionId,
  sessionInfoFromDisk,
  type AgentConfig,
  type AgentHost,
  type PermissionAnswer,
} from '@yonga/core';
import { Home, isMode, newerVersion, projectFolderProblem, VERSION } from './home.ts';
import { listFolders, pickFolderNative, PickerError } from './folders.ts';
import { docsHooks } from './docs.ts';
import { initYongaMd, InitError, inspectFolder } from './inspect.ts';
import { isActive, jobDir, parseDuration, readJob, readTail, resumeJob, startJob, stopJob } from './isler.ts';

const TRANSIENT = new Set<AgentEvent['t']>(['delta', 'reasoning', 'assistant_start', 'usage']);

interface Live {
  session: AgentSession;
  /** Çalışan bir arka plan işinin oturumuysa işin kimliği (salt okunur görüntüleme). */
  job: string | null;
  subs: Set<(env: AgentEnvelope) => void>;
  pending: Map<string, { req: PermissionRequest; resolve: (a: PermissionAnswer) => void }>;
}

export interface UiServerOptions {
  home: Home;
  cfg: AgentConfig;
  port: number;
  token: string;
  webDist: string | null;
  /** Geliştirmede Vite (5173) üzerinden gelen isteklere izin ver. */
  dev: boolean;
  defaultMode: AgentMode;
  defaultEffort: AgentEffort;
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function send(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(data);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 4 * 1024 * 1024) throw new HttpError(413, 'İstek çok büyük');
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    throw new HttpError(400, 'Geçersiz JSON');
  }
}

export function startUiServer(o: UiServerOptions): Promise<{ url: string; close: () => void }> {
  const { home, cfg } = o;
  const live = new Map<string, Live>();
  const tokenBuf = Buffer.from(o.token);
  const allowedHosts = new Set([`127.0.0.1:${o.port}`, `localhost:${o.port}`, `[::1]:${o.port}`]);

  // ---------------------------------------------------------- oturumlar

  const docs = docsHooks(cfg.server);
  function hostFor(getLive: () => Live | undefined): AgentHost {
    return {
      docs,
      emit(ev) {
        const l = getLive();
        if (!l) return;
        const env: AgentEnvelope = { seq: TRANSIENT.has(ev.t) ? 0 : l.session.events.length, ev };
        for (const fn of l.subs) fn(env);
      },
      askPermission(req, signal) {
        return new Promise((resolve) => {
          const l = getLive();
          if (!l) return resolve({ decision: 'hayir', note: 'Oturum kapalı' });
          l.pending.set(req.reqId, { req, resolve });
          signal.addEventListener(
            'abort',
            () => {
              if (l.pending.delete(req.reqId)) resolve({ decision: 'hayir', note: 'Kullanıcı ajanı durdurdu.' });
            },
            { once: true },
          );
        });
      },
    };
  }

  // ---------------------------------------------------------- arka plan işleri

  function allJobs(): JobState[] {
    const out: JobState[] = [];
    for (const [id, root] of Object.entries(home.jobIndex())) {
      try {
        const st = readJob(root, id);
        if (st) out.push(st);
      } catch {
        /* klasör kaldırılmış olabilir */
      }
    }
    return out.sort((a, b) => b.id.localeCompare(a.id));
  }

  function jobById(id: string): JobState {
    const root = home.jobIndex()[id];
    const st = root ? readJob(root, id) : null;
    if (!st) throw new HttpError(404, 'İş bulunamadı');
    return st;
  }

  /** Oturum çalışan bir arka plan işine aitse o iş (oturum dosyasına başka süreç yazıyor). */
  function runningJobOf(sessionId: string): JobState | null {
    for (const j of allJobs()) if (j.oturum === sessionId && isActive(j)) return j;
    return null;
  }

  function jobOfSession(sessionId: string): string | null {
    return allJobs().find((j) => j.oturum === sessionId)?.id ?? null;
  }

  function openSession(id: string): Live {
    if (!isSessionId(id)) throw new HttpError(400, 'Geçersiz oturum kimliği');
    const job = runningJobOf(id);
    if (job) {
      // Çalışan işin oturumu: her istekte diskten taze yüklenir, önbelleğe alınmaz (yazan başka süreç).
      live.delete(id);
      let l: Live | undefined;
      const session = AgentSession.load(job.kok, id, cfg, hostFor(() => l));
      l = { session, subs: new Set(), pending: new Map(), job: job.id };
      return l;
    }
    const existing = live.get(id);
    if (existing) return existing;
    const root = home.sessionRoot(id);
    if (!root) throw new HttpError(404, 'Oturum bulunamadı');
    let l: Live | undefined;
    const session = AgentSession.load(root, id, cfg, hostFor(() => l));
    l = { session, subs: new Set(), pending: new Map(), job: null };
    live.set(id, l);
    return l;
  }

  function createSession(root: string, mode: AgentMode, effort: AgentEffort): Live {
    let l: Live | undefined;
    const session = AgentSession.create(root, mode, cfg, hostFor(() => l), effort);
    l = { session, subs: new Set(), pending: new Map(), job: null };
    live.set(session.id, l);
    home.indexSession(session.id, session.root);
    home.touchFolder(session.root);
    return l;
  }

  function listSessions(): AgentSessionInfo[] {
    const out: AgentSessionInfo[] = [];
    const jobs = allJobs();
    const running = new Set(jobs.filter(isActive).map((j) => j.oturum));
    const jobOf = new Map(jobs.map((j) => [j.oturum, j.id]));
    for (const [id, root] of Object.entries(home.sessionIndex())) {
      const l = live.get(id);
      if (l) {
        out.push({ ...l.session.info(), job: jobOf.get(id) ?? null });
        continue;
      }
      try {
        const info = sessionInfoFromDisk(root, id);
        if (info) out.push({ ...info, busy: running.has(id), job: jobOf.get(id) ?? null });
      } catch {
        /* klasör kaldırılmış olabilir */
      }
    }
    return out.sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, 200);
  }

  function state(l: Live): AgentSessionState {
    return {
      info: { ...l.session.info(), job: l.job ?? jobOfSession(l.session.id), busy: l.session.busy || !!l.job },
      events: l.session.events.map((ev, i) => ({ seq: i + 1, ev })),
      partial: l.session.partial ? { ...l.session.partial } : null,
    };
  }

  async function gatewayHealth(): Promise<{ ok: boolean; error: string | null; version: string | null }> {
    try {
      const r = await fetch(`${cfg.server}/api/health`, { signal: AbortSignal.timeout(2500) });
      if (r.status === 403) return { ok: false, error: 'Gateway bu bilgisayarın IP adresine izin vermiyor.', version: null };
      if (!r.ok) return { ok: false, error: `HTTP ${r.status}`, version: null };
      const body = (await r.json().catch(() => ({}))) as { version?: string };
      return { ok: true, error: null, version: typeof body.version === 'string' ? body.version : null };
    } catch (err) {
      const c = (err as { cause?: { code?: string } }).cause;
      return { ok: false, error: c?.code ?? (err as Error).message, version: null };
    }
  }

  // ---------------------------------------------------------- yönlendirme

  async function agentApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const p = url.pathname.replace(/^\/agent\/api/, '');
    const m = req.method ?? 'GET';
    const seg = p.split('/').filter(Boolean);

    if (m === 'GET' && p === '/info') {
      const g = await gatewayHealth();
      const info: AgentInfo = {
        version: VERSION,
        gateway: cfg.server,
        gatewayOk: g.ok,
        gatewayError: g.error,
        gatewayVersion: g.version,
        updateAvailable: newerVersion(g.version),
        platform: process.platform,
        defaultMode: o.defaultMode,
        defaultEffort: o.defaultEffort,
        home: home.dir,
      };
      return send(res, 200, info);
    }

    // ---- klasörler
    if (seg[0] === 'folders') {
      if (m === 'GET' && seg[1] === 'recent') return send(res, 200, home.recentFolders());
      if (m === 'DELETE' && seg[1] === 'recent') {
        home.forgetFolder(String((await readJson(req)).path ?? ''));
        return send(res, 200, { ok: true });
      }
      if (m === 'GET' && seg[1] === 'list') {
        const dir = url.searchParams.get('path');
        try {
          return send(res, 200, await listFolders(dir || null));
        } catch (err) {
          throw new HttpError(400, `Klasör okunamadı: ${(err as NodeJS.ErrnoException).code ?? (err as Error).message}`);
        }
      }
      if (m === 'POST' && seg[1] === 'pick') {
        const body = await readJson(req);
        try {
          const picked = await pickFolderNative(typeof body.start === 'string' ? body.start : (home.recentFolders()[0]?.path ?? null));
          if (picked === null) return send(res, 200, { path: null });
          const problem = projectFolderProblem(picked);
          return send(res, 200, { path: picked, problem });
        } catch (err) {
          if (err instanceof PickerError) return send(res, 501, { error: err.message, fallback: true });
          throw err;
        }
      }
      if (m === 'POST' && seg[1] === 'check') {
        const p2 = String((await readJson(req)).path ?? '').trim();
        const problem = projectFolderProblem(p2);
        const ok = !problem && statSync(p2).isDirectory();
        return send(res, 200, { ok, problem: problem ?? (ok ? null : 'Bu bir klasör değil.'), path: ok ? path.resolve(p2) : null });
      }
      // Proje kartı: derleme sistemi, hedef, araç zinciri, YONGA.md durumu.
      if (m === 'GET' && seg[1] === 'inspect') {
        const dir = url.searchParams.get('path') ?? '';
        const problem = projectFolderProblem(dir);
        if (problem) throw new HttpError(400, problem);
        const i = await inspectFolder(path.resolve(dir), cfg);
        return send(res, 200, {
          project: i.project,
          cpp: i.cpp,
          tools: i.tools,
          missing: i.missing,
          inferred: i.inferred,
          linker: i.linker,
        } satisfies FolderInspection);
      }
      // YONGA.md taslağı (yalnızca yoksa; kullanıcı düğmeye basınca).
      if (m === 'POST' && seg[1] === 'init') {
        const dir = String((await readJson(req)).path ?? '').trim();
        const problem = projectFolderProblem(dir);
        if (problem) throw new HttpError(400, problem);
        try {
          const r = await initYongaMd(path.resolve(dir), cfg);
          return send(res, 201, { file: r.file, content: r.content });
        } catch (err) {
          if (err instanceof InitError) throw new HttpError(409, err.message);
          throw err;
        }
      }
    }

    // ---- oturumlar
    if (seg[0] === 'sessions') {
      if (seg.length === 1) {
        if (m === 'GET') return send(res, 200, listSessions());
        if (m === 'POST') {
          const body = await readJson(req);
          const root = String(body.root ?? '').trim();
          const mode = isMode(body.mode) ? body.mode : o.defaultMode;
          const effort = isEffort(body.effort) ? body.effort : o.defaultEffort;
          const problem = projectFolderProblem(root);
          if (problem) throw new HttpError(400, problem);
          if (!statSync(root).isDirectory()) throw new HttpError(400, 'Bu bir klasör değil.');
          const l = createSession(path.resolve(root), mode, effort);
          if (typeof body.model === 'string') l.session.setModel(body.model);
          return send(res, 200, l.session.info());
        }
      }
      const id = seg[1]!;
      const l = openSession(id);
      const s = l.session;
      const action = seg[2];
      if (l.job && m !== 'GET') throw new HttpError(409, 'Bu oturum çalışan bir arka plan işine ait; iş bitene ya da durdurulana kadar yalnızca görüntülenebilir.');

      if (!action) {
        if (m === 'GET') return send(res, 200, state(l));
        if (m === 'DELETE') {
          if (s.busy) throw new HttpError(409, 'Ajan çalışırken oturum silinemez.');
          deleteSessionFiles(s.root, s.id);
          live.delete(s.id);
          home.unindexSession(s.id);
          return send(res, 200, { ok: true });
        }
      }
      if (action === 'events' && m === 'GET') return streamEvents(req, res, l, Number(url.searchParams.get('since') ?? 0));
      if (action === 'messages' && m === 'POST') {
        const text = String((await readJson(req)).text ?? '').trim();
        if (!text) throw new HttpError(400, 'Mesaj boş.');
        if (s.busy) throw new HttpError(409, 'Ajan zaten çalışıyor. Durdurun veya bitmesini bekleyin.');
        home.touchFolder(s.root);
        void s.send(text).catch(() => {});
        return send(res, 202, { ok: true });
      }
      if (action === 'stop' && m === 'POST') {
        s.stop();
        return send(res, 200, { ok: true });
      }
      if (action === 'effort' && m === 'PUT') {
        const effort = (await readJson(req)).effort;
        if (!isEffort(effort)) throw new HttpError(400, 'Geçersiz efor');
        s.setEffort(effort);
        return send(res, 200, s.info());
      }
      if (action === 'model' && m === 'PUT') {
        const model = (await readJson(req)).model;
        if (model !== null && typeof model !== 'string') throw new HttpError(400, 'Geçersiz model');
        s.setModel(model);
        return send(res, 200, s.info());
      }
      if (action === 'mode' && m === 'PUT') {
        const mode = (await readJson(req)).mode;
        if (!isMode(mode)) throw new HttpError(400, 'Geçersiz mod');
        s.setMode(mode);
        return send(res, 200, s.info());
      }
      if (action === 'permission' && m === 'POST') {
        const body = await readJson(req);
        const reqId = String(body.reqId ?? '');
        const decision = body.decision as PermissionDecision;
        if (!['evet', 'hayir', 'oturum', 'hepsi'].includes(decision)) throw new HttpError(400, 'Geçersiz karar');
        const pend = l.pending.get(reqId);
        if (!pend) throw new HttpError(404, 'Bu izin isteği artık geçerli değil.');
        if (decision === 'oturum' && !pend.req.allowSession) throw new HttpError(400, 'Bu işlem için oturum boyu izin verilemez.');
        l.pending.delete(reqId);
        const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 2000) : undefined;
        pend.resolve({ decision, note });
        return send(res, 200, { ok: true });
      }
      if (action === 'undo' && m === 'POST') {
        const body = await readJson(req);
        const turn = typeof body.turn === 'number' ? body.turn : undefined;
        try {
          return send(res, 200, s.undo(turn, body.force === true));
        } catch (err) {
          throw new HttpError(409, (err as Error).message);
        }
      }
    }
    // ---- arka plan işleri
    if (seg[0] === 'jobs') {
      if (seg.length === 1 && m === 'GET') return send(res, 200, allJobs());
      if (seg.length === 1 && m === 'POST') {
        const body = await readJson(req);
        const root = String(body.root ?? '').trim();
        const problem = projectFolderProblem(root);
        if (problem) throw new HttpError(400, problem);
        const dur = parseDuration(typeof body.sure === 'string' ? body.sure : home.config.isSuresi);
        if (!dur) throw new HttpError(400, 'Geçersiz süre (ör. 12sa, 90dk)');
        try {
          const st = startJob({
            home,
            root: path.resolve(root),
            task: String(body.text ?? ''),
            effort: isEffort(body.effort) ? body.effort : o.defaultEffort,
            mode: isMode(body.mode) ? body.mode : 'otomatik',
            durationMs: dur,
            ...(typeof body.model === 'string' && body.model ? { model: body.model } : {}),
            // `yonga ui --sunucu …` ile açıldıysa iş de aynı Gateway'e gitsin
            ...(o.cfg.server !== home.config.sunucu.replace(/\/+$/, '') ? { server: o.cfg.server } : {}),
          });
          return send(res, 201, st);
        } catch (err) {
          throw new HttpError(400, (err as Error).message);
        }
      }
      const st = jobById(seg[1] ?? '');
      const action = seg[2];
      if (!action && m === 'GET') return send(res, 200, st);
      if (action === 'stop' && m === 'POST') return send(res, 200, await stopJob(st.kok, st.id));
      if (action === 'resume' && m === 'POST') {
        const body = await readJson(req);
        const dur = typeof body.sure === 'string' ? parseDuration(body.sure) : null;
        try {
          return send(res, 200, resumeJob(home, st.kok, st.id, dur));
        } catch (err) {
          throw new HttpError(409, (err as Error).message);
        }
      }
      if ((action === 'report' || action === 'log') && m === 'GET') {
        const file = path.join(jobDir(st.kok, st.id), action === 'report' ? 'rapor.md' : 'gunluk.txt');
        const text = action === 'report' ? (existsSync(file) ? readTail(file, 512 * 1024) : null) : readTail(file, 48 * 1024);
        return send(res, 200, { text });
      }
    }
    throw new HttpError(404, 'Bulunamadı');
  }

  function streamEvents(req: IncomingMessage, res: ServerResponse, l: Live, since: number): void {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const write = (env: AgentEnvelope) => res.write(`data: ${JSON.stringify(env)}\n\n`);
    // Kaçırılan kalıcı olaylar, sonra (varsa) yarım yanıt, sonra canlı akış — arada await yok (yarış olmaz).
    l.session.events.forEach((ev, i) => {
      if (i + 1 > since) write({ seq: i + 1, ev });
    });
    const partial = l.session.partial;
    if (partial) {
      write({ seq: 0, ev: { t: 'assistant_start', turn: l.session.turn } });
      if (partial.reasoning) write({ seq: 0, ev: { t: 'reasoning', text: partial.reasoning } });
      if (partial.content) write({ seq: 0, ev: { t: 'delta', text: partial.content } });
    }
    l.subs.add(write);
    const ping = setInterval(() => res.write(': canli\n\n'), 20_000);
    req.on('close', () => {
      clearInterval(ping);
      l.subs.delete(write);
    });
  }

  function proxy(req: IncomingMessage, res: ServerResponse): void {
    const target = new URL(req.url ?? '/', cfg.server);
    const headers = { ...req.headers };
    delete headers.host;
    delete headers['x-yonga-anahtar'];
    delete headers.origin;
    delete headers.referer;
    const fn = target.protocol === 'https:' ? httpsRequest : httpRequest;
    const up = fn(target, { method: req.method, headers }, (ur) => {
      res.writeHead(ur.statusCode ?? 502, ur.headers);
      ur.pipe(res);
    });
    up.on('error', (err) => {
      if (!res.headersSent) send(res, 502, { error: `Gateway'e ulaşılamadı (${cfg.server}): ${(err as NodeJS.ErrnoException).code ?? err.message}` });
      else res.destroy();
    });
    req.on('aborted', () => up.destroy());
    req.pipe(up);
  }

  function serveStatic(res: ServerResponse, pathname: string): void {
    if (!o.webDist || !existsSync(path.join(o.webDist, 'index.html'))) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><meta charset="utf-8"><title>Yonga</title><body style="font:15px sans-serif;background:#141413;color:#e8e6e3;padding:40px">' +
        'Arayüz dosyaları bulunamadı. Depo kökünde <code>npm run build</code> çalıştırın.</body>');
      return;
    }
    let file = path.join(o.webDist, path.normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, ''));
    if (!file.startsWith(o.webDist) || !existsSync(file) || statSync(file).isDirectory()) file = path.join(o.webDist, 'index.html');
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': ext === '.html' ? 'no-store' : 'public, max-age=31536000, immutable',
    });
    createReadStream(file).pipe(res);
  }

  function authorized(req: IncomingMessage): boolean {
    const h = req.headers['x-yonga-anahtar'];
    if (typeof h !== 'string') return false;
    const b = Buffer.from(h);
    return b.length === tokenBuf.length && timingSafeEqual(b, tokenBuf);
  }

  const server = createServer((req, res) => {
    void (async () => {
      try {
        const host = req.headers.host ?? '';
        if (!allowedHosts.has(host) && !(o.dev && /^(localhost|127\.0\.0\.1):\d+$/.test(host))) {
          throw new HttpError(403, 'Geçersiz Host başlığı');
        }
        const origin = req.headers.origin;
        if (origin && !allowedHosts.has(origin.replace(/^https?:\/\//, '')) && !(o.dev && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin))) {
          throw new HttpError(403, 'Bu kaynaktan erişim yok');
        }
        const url = new URL(req.url ?? '/', `http://${host || '127.0.0.1'}`);
        const p = url.pathname;
        const isApi = p.startsWith('/agent/api/') || p.startsWith('/api/') || p.startsWith('/v1/');
        if (isApi && !authorized(req)) {
          throw new HttpError(401, 'Yerel ajan anahtarı eksik veya hatalı. Arayüzü `yonga ui` komutunun açtığı adresten açın.');
        }
        if (p.startsWith('/agent/api/')) return await agentApi(req, res, url);
        if (p.startsWith('/api/') || p.startsWith('/v1/')) return proxy(req, res);
        if (req.method === 'GET') return serveStatic(res, p);
        throw new HttpError(404, 'Bulunamadı');
      } catch (err) {
        const status = err instanceof HttpError ? err.status : 500;
        if (!res.headersSent) send(res, status, { error: (err as Error).message });
        else res.end();
      }
    })();
  });

  return new Promise((resolve, reject) => {
    server.once('error', (err: NodeJS.ErrnoException) => {
      reject(err.code === 'EADDRINUSE' ? new Error(`${o.port} portu kullanımda. Başka bir "yonga ui" açık olabilir; --port ile farklı port verin.`) : err);
    });
    server.listen(o.port, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${o.port}`,
        close: () => {
          for (const l of live.values()) l.session.stop();
          server.close();
        },
      });
    });
  });
}
