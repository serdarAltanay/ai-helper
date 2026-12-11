// En küçük LSP (Language Server Protocol) istemcisi: stdio üzerinden JSON-RPC 2.0, "Content-Length" çerçeveleme.
// Yalnızca clangd için gereken kadarı: istek/yanıt, bildirim, sunucudan gelen istekler (boş yanıtla), kapanış.
import { spawn, type ChildProcess } from 'node:child_process';

export class LspError extends Error {
  readonly code: number | null;
  constructor(message: string, code: number | null = null) {
    super(message);
    this.code = code;
  }
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout | null;
  method: string;
}

type Handler = (params: unknown) => void;
type RequestHandler = (params: unknown) => unknown;

/** Gelen bayt akışını çerçevelere böler (UTF-8 bayt sayısıyla; metin uzunluğuyla değil). */
export class FrameReader {
  private buf: Buffer = Buffer.alloc(0);
  private readonly onMessage: (msg: unknown) => void;
  constructor(onMessage: (msg: unknown) => void) {
    this.onMessage = onMessage;
  }

  push(chunk: Buffer): void {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const sep = this.buf.indexOf('\r\n\r\n');
      if (sep < 0) return;
      const header = this.buf.subarray(0, sep).toString('ascii');
      const m = /content-length:\s*(\d+)/i.exec(header);
      if (!m) {
        // Bozuk başlık: bir sonraki başlığa kadar at.
        this.buf = this.buf.subarray(sep + 4);
        continue;
      }
      const len = Number(m[1]);
      if (this.buf.length < sep + 4 + len) return;
      const body = this.buf.subarray(sep + 4, sep + 4 + len).toString('utf8');
      this.buf = this.buf.subarray(sep + 4 + len);
      try {
        this.onMessage(JSON.parse(body));
      } catch {
        /* ayrıştırılamayan ileti: yok say */
      }
    }
  }
}

export function frame(msg: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii'), body]);
}

export class LspConnection {
  private readonly child: ChildProcess;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly handlers = new Map<string, Handler[]>();
  private readonly requestHandlers = new Map<string, RequestHandler>();
  private stderrTail = '';
  private exitInfo: string | null = null;
  readonly exited: Promise<void>;

  constructor(command: string, args: string[], opts: { cwd: string; env?: NodeJS.ProcessEnv }) {
    this.child = spawn(command, args, { cwd: opts.cwd, env: opts.env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const reader = new FrameReader((m) => this.dispatch(m as Record<string, unknown>));
    this.child.stdout!.on('data', (c: Buffer) => reader.push(c));
    this.child.stderr!.on('data', (c: Buffer) => {
      this.stderrTail = (this.stderrTail + c.toString('utf8')).slice(-8000);
    });
    this.child.stdin!.on('error', () => {
      /* süreç kapandı; bekleyen istekler aşağıda reddedilir */
    });
    this.exited = new Promise((resolve) => {
      const done = (why: string) => {
        if (this.exitInfo !== null) return;
        this.exitInfo = why;
        for (const [, p] of this.pending) {
          if (p.timer) clearTimeout(p.timer);
          p.reject(new LspError(`${command} kapandı (${why}) — ${p.method} yanıtlanmadı.${this.lastLog()}`));
        }
        this.pending.clear();
        resolve();
      };
      this.child.on('error', (err) => done(err.message));
      this.child.on('exit', (code, signal) => done(signal ? `sinyal ${signal}` : `çıkış ${code}`));
    });
  }

  get alive(): boolean {
    return this.exitInfo === null;
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  /** Sunucunun stderr günlüğünün son satırları (hata iletilerine eklenir). */
  lastLog(lines = 6): string {
    const t = this.stderrTail.trim().split(/\r?\n/).slice(-lines).join('\n');
    return t ? `\n${t}` : '';
  }

  on(method: string, h: Handler): void {
    const list = this.handlers.get(method) ?? [];
    list.push(h);
    this.handlers.set(method, list);
  }

  /** Sunucudan gelen istek (ör. window/workDoneProgress/create) için yanıt üretici. Tanımsızsa null döner. */
  onRequest(method: string, h: RequestHandler): void {
    this.requestHandlers.set(method, h);
  }

  private write(msg: unknown): void {
    if (!this.alive) throw new LspError(`Dil sunucusu kapalı (${this.exitInfo}).${this.lastLog()}`);
    this.child.stdin!.write(frame(msg));
  }

  notify(method: string, params: unknown): void {
    this.write({ jsonrpc: '2.0', method, params });
  }

  request<T>(method: string, params: unknown, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timeoutMs = opts.timeoutMs ?? 60_000;
      const p: Pending = {
        resolve: resolve as (v: unknown) => void,
        reject,
        method,
        timer: setTimeout(() => {
          this.pending.delete(id);
          this.cancel(id);
          reject(new LspError(`${method} ${Math.round(timeoutMs / 1000)} sn içinde yanıtlanmadı.`));
        }, timeoutMs),
      };
      this.pending.set(id, p);
      if (opts.signal) {
        const onAbort = () => {
          if (!this.pending.delete(id)) return;
          if (p.timer) clearTimeout(p.timer);
          this.cancel(id);
          reject(new LspError('İptal edildi.'));
        };
        if (opts.signal.aborted) return onAbort();
        opts.signal.addEventListener('abort', onAbort, { once: true });
      }
      try {
        this.write({ jsonrpc: '2.0', id, method, params });
      } catch (err) {
        this.pending.delete(id);
        if (p.timer) clearTimeout(p.timer);
        reject(err as Error);
      }
    });
  }

  private cancel(id: number): void {
    try {
      if (this.alive) this.notify('$/cancelRequest', { id });
    } catch {
      /* önemli değil */
    }
  }

  private dispatch(m: Record<string, unknown>): void {
    const hasId = m.id !== undefined && m.id !== null;
    if (hasId && typeof m.method === 'string') {
      // Sunucudan istek: bilinmeyenlere de yanıt verilir, yoksa sunucu bekler.
      const h = this.requestHandlers.get(m.method);
      let result: unknown = null;
      try {
        result = h ? (h(m.params) ?? null) : null;
      } catch {
        result = null;
      }
      try {
        this.write({ jsonrpc: '2.0', id: m.id, result });
      } catch {
        /* kapandı */
      }
      return;
    }
    if (hasId) {
      const p = this.pending.get(m.id as number);
      if (!p) return;
      this.pending.delete(m.id as number);
      if (p.timer) clearTimeout(p.timer);
      const err = m.error as { code?: number; message?: string } | undefined;
      if (err) p.reject(new LspError(`${p.method}: ${err.message ?? 'hata'}`, err.code ?? null));
      else p.resolve(m.result ?? null);
      return;
    }
    if (typeof m.method === 'string') for (const h of this.handlers.get(m.method) ?? []) h(m.params);
  }

  /** Düzgün kapanış (shutdown + exit); yanıt gelmezse süreci öldürür. */
  async close(timeoutMs = 3000): Promise<void> {
    if (!this.alive) return;
    try {
      await this.request('shutdown', null, { timeoutMs });
      this.notify('exit', null);
    } catch {
      /* zorla kapatılacak */
    }
    const t = setTimeout(() => this.kill(), timeoutMs);
    await this.exited;
    clearTimeout(t);
  }

  kill(): void {
    try {
      this.child.kill();
    } catch {
      /* zaten kapalı */
    }
  }
}
