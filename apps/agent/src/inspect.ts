// Klasör incelemesi (`yonga araclar`, arayüzdeki proje kartı) ve YONGA.md taslağı (`yonga init`).
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AgentConfig } from '@yonga/core';
import type { FolderInspection } from '@yonga/protocol';
import { detectProject, discoverTools, draftYongaMd, inferCommands, isCProject, pickLinkerScript, projectNotesPath, TOOL_NAMES } from '@yonga/embedded';

export async function inspectFolder(root: string, cfg: AgentConfig): Promise<FolderInspection> {
  const tools = await discoverTools({ overrides: cfg.tools, bundledDirs: cfg.bundledToolDirs });
  const project = detectProject(root);
  return {
    project,
    cpp: isCProject(project),
    tools,
    missing: Object.keys(TOOL_NAMES).filter((id) => !tools.some((t) => t.id === id)),
    inferred: inferCommands(project, tools),
    linker: pickLinkerScript(project),
  };
}

export class InitError extends Error {}

/** YONGA.md taslağını yazar; dosya varsa dokunmaz. */
export async function initYongaMd(root: string, cfg: AgentConfig): Promise<{ file: string; content: string }> {
  const file = path.join(root, 'YONGA.md');
  const existing = projectNotesPath(root);
  if (existing) throw new InitError(`${path.basename(existing)} zaten var; üzerine yazılmadı.`);
  const tools = await discoverTools({ overrides: cfg.tools, bundledDirs: cfg.bundledToolDirs });
  const content = draftYongaMd(detectProject(root), tools);
  writeFileSync(file, content.replace(/\n/g, process.platform === 'win32' ? '\r\n' : '\n'));
  return { file, content };
}

/** Eksikliği bir özelliği kapatan araçlar: ne işe yaradıkları. */
const PURPOSE: Record<string, string> = {
  clangd: 'kod gezinme',
  'clang-tidy': 'statik analiz',
  cppcheck: 'statik analiz, MISRA',
  'qemu-system-arm': 'simülasyon',
  renode: 'simülasyon',
  python: 'cppcheck MISRA eklentisi',
};

export function formatInspection(i: FolderInspection): string {
  const p = i.project;
  const lines: string[] = [];
  lines.push(`Proje: ${p.root}`);
  lines.push(`  derleme sistemi : ${p.buildSystems.join(', ') || '—'}`);
  if (p.buildDirs.length) lines.push(`  derleme klasörü : ${p.buildDirs.join(', ')}`);
  lines.push(`  derleyici       : ${p.compiler ?? '—'}`);
  lines.push(`  hedef           : ${[p.mcu, p.cpu].filter(Boolean).join(' / ') || '—'}`);
  if (p.rtos) lines.push(`  RTOS            : ${p.rtos}`);
  if (p.sdk) lines.push(`  SDK             : ${p.sdk}`);
  lines.push(`  linker script   : ${i.linker ?? '—'}`);
  lines.push(`  ELF             : ${p.elf ?? '—'}`);
  lines.push(`  compile_commands: ${p.compileCommands ?? '— (clang-tidy için gerekli)'}`);
  lines.push(`  dosyalar        : ${p.files.c} .c · ${p.files.cpp} .cpp · ${p.files.h} başlık · ${p.files.asm} asm`);
  lines.push(`  YONGA.md         : ${p.hasYongaMd ? 'var' : 'yok (yonga init ile taslak oluşturun)'}`);
  const cmds = Object.entries(p.commands);
  lines.push('');
  lines.push(cmds.length ? 'YONGA.md komutları:' : 'Komutlar (YONGA.md\'de tanımlı değil; tahmin):');
  if (cmds.length) for (const [k, v] of cmds) lines.push(`  ${k.padEnd(16)}: ${v}`);
  else {
    lines.push(`  derleme         : ${i.inferred.derleme ?? '— (tahmin edilemedi)'}${i.inferred.why ? `   [${i.inferred.why}]` : ''}`);
    lines.push(`  test            : ${i.inferred.test ?? '—'}`);
  }
  lines.push('');
  lines.push('Araçlar:');
  for (const t of i.tools) lines.push(`  ${t.id.padEnd(18)} ${(t.version ?? '?').padEnd(10)} ${t.source.padEnd(8)} ${t.path}`);
  if (i.missing.length) lines.push(`  bulunamadı: ${i.missing.map((m) => (PURPOSE[m] ? `${m} (${PURPOSE[m]})` : m)).join(', ')}`);
  lines.push('');
  lines.push('Yolu bilinen ama bulunamayan bir araç için %USERPROFILE%\\.yonga\\config.json → "araclar": { "<kimlik>": "<tam yol>" }');
  return lines.join('\n');
}
