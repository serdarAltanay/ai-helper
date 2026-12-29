// `--json` çıktısı: satır başına bir JSON. Bu biçim ölçüm düzeneğinin (yonga-olcum, P4) sözleşmesidir — değiştirmeyin.
//
//   Olay satırları: oturum olayları (AgentEvent) olduğu gibi, `t` alanıyla. Akış parçaları (delta, reasoning)
//   yazılmaz; yanıtın tamamı `assistant` olayında gelir. Eklerin modele verilen metni (`baglam`) de yazılmaz.
//   Son satır:
//   {"tur":"ozet","basari":bool,"adim":n,"token":{"istem":n,"uretim":n},"sureMs":n,"degisenDosyalar":[...],"oturum":"<id>","hata":"..."?}
import type { AgentEvent } from '@yonga/protocol';

const SKIP = new Set<AgentEvent['t']>(['delta', 'reasoning', 'baglam']);

export function jsonEventLine(ev: AgentEvent): string | null {
  if (SKIP.has(ev.t)) return null;
  return JSON.stringify(ev);
}

export interface SummaryInput {
  ok: boolean;
  steps: number;
  tokens: { prompt: number; completion: number };
  durationMs: number;
  files: string[];
  session: string;
  error?: string;
}

export interface SummaryJson {
  tur: 'ozet';
  basari: boolean;
  adim: number;
  token: { istem: number; uretim: number };
  sureMs: number;
  degisenDosyalar: string[];
  oturum: string;
  hata?: string;
}

export function summaryJson(s: SummaryInput): SummaryJson {
  const o: SummaryJson = {
    tur: 'ozet',
    basari: s.ok,
    adim: s.steps,
    token: { istem: s.tokens.prompt, uretim: s.tokens.completion },
    sureMs: s.durationMs,
    degisenDosyalar: s.files,
    oturum: s.session,
  };
  if (s.error) o.hata = s.error;
  return o;
}

export const summaryLine = (s: SummaryInput) => JSON.stringify(summaryJson(s));
