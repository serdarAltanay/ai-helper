// Araç kataloğu: çekirdek araçlar + gömülü araçlar. Mod ve yeteneklere göre modele sunulacak araçlar.
import type { AgentMode } from '@yonga/protocol';
import { CORE_TOOLS, type Capability, type ToolDef } from './tools.ts';
import { EMBEDDED_TOOLS } from './embedded-tools.ts';
import { reportFindingTool } from './review-tool.ts';

export const TOOLS: ToolDef[] = [...CORE_TOOLS, ...EMBEDDED_TOOLS, reportFindingTool];

const BY_NAME = new Map(TOOLS.map((t) => [t.spec.function.name, t]));

export type Caps = Partial<Record<Capability, boolean>>;

const allowed = (t: ToolDef, mode: AgentMode, caps: Caps) => (mode !== 'plan' || t.readonly) && (!t.requires || !!caps[t.requires]);

export function toolsFor(mode: AgentMode, caps: Caps = {}): ToolDef[] {
  return TOOLS.filter((t) => allowed(t, mode, caps));
}

export function findTool(name: string, mode: AgentMode, caps: Caps = {}): ToolDef | undefined {
  const t = BY_NAME.get(name);
  return t && allowed(t, mode, caps) ? t : undefined;
}
