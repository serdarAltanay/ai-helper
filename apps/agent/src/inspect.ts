// Klasör incelemesi (`ajan araclar`, arayüzdeki proje kartı) ve AJAN.md taslağı (`ajan init`).
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AgentConfig } from '@ajan/core';
import type { FolderInspection } from '@ajan/protocol';
import { detectProject, discoverTools, draftAjanMd, inferCommands, isCProject, pickLinkerScript, TOOL_NAMES } from '@ajan/embedded';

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

/** AJAN.md taslağını yazar; dosya varsa dokunmaz. */
export async function initAjanMd(root: string, cfg: AgentConfig): Promise<{ file: string; content: string }> {
  const file = path.join(root, 'AJAN.md');
  if (existsSync(file)) throw new InitError('AJAN.md zaten var; üzerine yazılmadı.');
  const tools = await discoverTools({ overrides: cfg.tools, bundledDirs: cfg.bundledToolDirs });
  const content = draftAjanMd(detectProject(root), tools);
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
  lines.push(`  AJAN.md         : ${p.hasAjanMd ? 'var' : 'yok (ajan init ile taslak oluşturun)'}`);
  const cmds = Object.entries(p.commands);
  lines.push('');
  lines.push(cmds.length ? 'AJAN.md komutları:' : 'Komutlar (AJAN.md\'de tanımlı değil; tahmin):');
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
  lines.push('Yolu bilinen ama bulunamayan bir araç için %USERPROFILE%\\.ajan\\config.json → "araclar": { "<kimlik>": "<tam yol>" }');
  return lines.join('\n');
}
