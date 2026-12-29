// Ajan ekranına özel ek uçlar (efor ve arka plan işleri). Yerel ajan anahtarı api.ts ile aynı yerden okunur.
import type { AgentEffort, AgentMode, AgentSessionInfo, JobState } from '@yonga/protocol';

const KEY_STORE = 'ajan.yerelAnahtar';
const A = '/agent/api';

function headers(json: boolean): Record<string, string> {
  const h: Record<string, string> = {};
  if (json) h['content-type'] = 'application/json';
  try {
    const k = localStorage.getItem(KEY_STORE);
    if (k) h['x-yonga-anahtar'] = k;
  } catch {
    /* depolama kapalı */
  }
  return h;
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: headers(body !== undefined),
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const e = (data as { error?: unknown } | null)?.error;
    throw new Error(typeof e === 'string' ? e : `İstek başarısız (HTTP ${res.status})`);
  }
  return data as T;
}

export const agentExtra = {
  createSession: (root: string, mode: AgentMode, effort: AgentEffort, model: string | null = null) =>
    call<AgentSessionInfo>('POST', `${A}/sessions`, { root, mode, effort, ...(model ? { model } : {}) }),
  setEffort: (id: string, effort: AgentEffort) => call<AgentSessionInfo>('PUT', `${A}/sessions/${id}/effort`, { effort }),
  /** null: efora göre. */
  setModel: (id: string, model: string | null) => call<AgentSessionInfo>('PUT', `${A}/sessions/${id}/model`, { model }),
  jobs: () => call<JobState[]>('GET', `${A}/jobs`),
  startJob: (root: string, text: string, effort: AgentEffort, mode: AgentMode, sure: string, model: string | null = null, ekler: string[] = []) =>
    call<JobState>('POST', `${A}/jobs`, { root, text, effort, mode, sure, ...(model ? { model } : {}), ...(ekler.length ? { ekler } : {}) }),
  stopJob: (id: string) => call<JobState>('POST', `${A}/jobs/${id}/stop`, {}),
  resumeJob: (id: string, sure?: string) => call<JobState>('POST', `${A}/jobs/${id}/resume`, sure ? { sure } : {}),
  report: (id: string) => call<{ text: string | null }>('GET', `${A}/jobs/${id}/report`),
  log: (id: string) => call<{ text: string }>('GET', `${A}/jobs/${id}/log`),
};
