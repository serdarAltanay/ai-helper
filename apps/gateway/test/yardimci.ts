// Test yardımcıları: geçici klasörde Gateway + aynı süreçte sahte model sunucusu.
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeConfig, type GatewayConfig } from '../src/config.ts';
import { buildApp, type GatewayApp } from '../src/app.ts';
import { ADMIN_COOKIE, createAdminSession, setAdminPassword } from '../src/security.ts';
import type { ProfileId } from '@yonga/protocol';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(pred: () => boolean | Promise<boolean>, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await pred()) return;
    await sleep(20);
  }
  throw new Error(`zaman aşımı: ${what}`);
}

export interface TestGateway {
  gw: GatewayApp;
  url: string;
  dir: string;
  supervisorDir: string;
  /** Yönetici çerezli istek. */
  admin<T = unknown>(method: string, p: string, body?: unknown): Promise<{ status: number; json: T }>;
  addBackend(name: string, baseUrl: string, extra?: Record<string, unknown>): Promise<number>;
  setChain(profile: ProfileId, chain: number[]): Promise<void>;
  close(): Promise<void>;
}

export async function startGateway(over: Partial<GatewayConfig> = {}): Promise<TestGateway> {
  const dir = mkdtempSync(path.join(tmpdir(), 'yonga-gw-'));
  const supervisorDir = path.join(dir, 'sunucu');
  const cfg = makeConfig({
    host: '127.0.0.1',
    port: 0,
    dataDir: path.join(dir, 'veri'),
    webDist: path.join(dir, 'web-yok'),
    supervisorDir,
    nvidiaSmi: path.join(dir, 'nvidia-smi-yok.exe'),
    backupKeepDays: 0,
    healthIntervalSec: 3600,
    ...over,
  });
  const gw = await buildApp(cfg, { logger: false });
  await gw.app.listen({ host: '127.0.0.1', port: 0 });
  const port = (gw.app.server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}`;
  setAdminPassword(gw.deps.db, 'test-parolasi-123');
  const token = createAdminSession(gw.deps.db, '127.0.0.1', 1);
  const cookie = `${ADMIN_COOKIE}=${token}`;

  async function admin<T>(method: string, p: string, body?: unknown) {
    const res = await fetch(url + p, {
      method,
      headers: { cookie, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, json: json as T };
  }

  return {
    gw,
    url,
    dir,
    supervisorDir,
    admin,
    async addBackend(name, baseUrl, extra = {}) {
      const r = await admin<{ id: number }>('POST', '/api/admin/backends', { name, baseUrl, model: 'mock-model', ...extra });
      if (r.status !== 201) throw new Error(`backend eklenemedi: ${JSON.stringify(r.json)}`);
      return r.json.id;
    },
    async setChain(profile, chain) {
      const r = await admin('PUT', `/api/admin/profiles/${profile}/chain`, { chain });
      if (r.status !== 200) throw new Error(`zincir yazılamadı: ${JSON.stringify(r.json)}`);
    },
    async close() {
      await gw.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** /v1/chat/completions akışını sonuna kadar okur; data satırlarını döndürür. */
export async function chatStream(
  url: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<{ status: number; events: Record<string, unknown>[]; text: string; reasoning: string; done: boolean }> {
  const res = await fetch(`${url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ stream: true, ...body }),
    signal,
  });
  const raw = await res.text();
  const events: Record<string, unknown>[] = [];
  let done = false;
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data:')) continue;
    const p = line.slice(5).trim();
    if (p === '[DONE]') {
      done = true;
      continue;
    }
    try {
      events.push(JSON.parse(p) as Record<string, unknown>);
    } catch {
      /* atla */
    }
  }
  const deltas = events.map((e) => (e.choices as { delta?: { content?: string; reasoning_content?: string } }[] | undefined)?.[0]?.delta ?? {});
  return {
    status: res.status,
    events,
    text: deltas.map((d) => d.content ?? '').join(''),
    reasoning: deltas.map((d) => d.reasoning_content ?? '').join(''),
    done,
  };
}

export const user = (content: string) => [{ role: 'user', content }];
