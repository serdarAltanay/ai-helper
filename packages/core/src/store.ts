// Proje içindeki `.yonga/` klasörü: oturum kayıtları, checkpoint'ler, denetim kaydı.
//   .yonga/sessions/<id>.jsonl     oturum olayları (satır başına bir JSON)
//   .yonga/checkpoints/<id>.json   değişiklik öncesi anlık görüntü listesi
//   .yonga/objects/ab/cdef…        içerik adresli dosya kopyaları (sha256)
//   .yonga/ekler/<id>/             mesajlara eklenen dosyaların kopyaları (oturum silinince silinir)
//   .yonga/audit.jsonl             her araç çağrısı
//   .yonga/.gitignore              "*" — klasörü git'ten gizler, kullanıcının .gitignore'una dokunmaz
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import type { AgentEvent, AgentMode, AgentSessionInfo } from '@yonga/protocol';

/** Eski adla (.ajan) oluşturulmuş durum klasörünü bir kez .yonga'ya taşır (oturumlar, checkpoint'ler, işler korunur). */
export function migrateStateDir(root: string): void {
  const old = path.join(root, '.ajan');
  const dir = path.join(root, '.yonga');
  if (!existsSync(dir) && existsSync(old)) {
    try {
      renameSync(old, dir);
    } catch {
      /* klasör kullanımda: yeni .yonga açılır, eski kayıtlar yerinde kalır */
    }
  }
}

export function ajanDir(root: string): string {
  migrateStateDir(root);
  const dir = path.join(root, '.yonga');
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, '.gitignore'), '*\n');
  }
  return dir;
}

export function newSessionId(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${randomBytes(3).toString('hex')}`;
}

const ID_RE = /^\d{8}-\d{6}-[0-9a-f]{6}$/;
export const isSessionId = (s: string) => ID_RE.test(s);

export function sessionFile(root: string, id: string): string {
  if (!isSessionId(id)) throw new Error('Geçersiz oturum kimliği');
  return path.join(ajanDir(root), 'sessions', `${id}.jsonl`);
}

export class SessionLog {
  readonly file: string;
  constructor(root: string, id: string) {
    this.file = sessionFile(root, id);
    mkdirSync(path.dirname(this.file), { recursive: true });
  }
  append(ev: AgentEvent): void {
    appendFileSync(this.file, JSON.stringify(ev) + '\n');
  }
}

export function readSessionEvents(root: string, id: string): AgentEvent[] {
  const file = sessionFile(root, id);
  if (!existsSync(file)) throw new Error('Oturum bulunamadı');
  const out: AgentEvent[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as AgentEvent);
    } catch {
      /* yarım yazılmış son satır: atla */
    }
  }
  return out;
}

function readHead(file: string, bytes: number): string {
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const n = readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, n).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

/** Oturum özetini dosyanın başından ve son değiştirilme zamanından çıkarır (tam okuma yapmaz). */
export function sessionInfoFromDisk(root: string, id: string): AgentSessionInfo | null {
  const file = sessionFile(root, id);
  if (!existsSync(file)) return null;
  const st = statSync(file);
  let mode: AgentMode = 'sor';
  let created = st.birthtime.toISOString();
  let title = '';
  for (const line of readHead(file, 64 * 1024).split('\n')) {
    try {
      const ev = JSON.parse(line) as AgentEvent;
      if (ev.t === 'session') {
        mode = ev.mode;
        created = ev.created;
      } else if (ev.t === 'mode') mode = ev.mode;
      else if (ev.t === 'user' && !title) title = ev.text;
    } catch {
      /* yarım satır */
    }
  }
  return {
    id,
    root,
    title: titleFrom(title),
    mode,
    created,
    updated: st.mtime.toISOString(),
    turns: 0,
    busy: false,
  };
}

export function titleFrom(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return 'Yeni oturum';
  return t.length > 70 ? `${t.slice(0, 67)}…` : t;
}

export function listSessionIds(root: string): string[] {
  migrateStateDir(root);
  const dir = path.join(root, '.yonga', 'sessions');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.jsonl'))
    .map((f) => f.slice(0, -6))
    .filter(isSessionId)
    .sort()
    .reverse();
}

export function deleteSessionFiles(root: string, id: string): void {
  for (const f of [sessionFile(root, id), path.join(root, '.yonga', 'checkpoints', `${id}.json`)]) {
    if (existsSync(f)) unlinkSync(f);
  }
  // Mesajlara eklenmiş dosyaların kopyaları (id biçimi yukarıda doğrulandı)
  rmSync(path.join(root, '.yonga', 'ekler', id), { recursive: true, force: true });
}

export interface AuditRecord {
  at: string;
  session: string;
  tool: string;
  target: string;
  verdict: string;
  ok: boolean;
}

export function auditAppend(root: string, rec: AuditRecord): void {
  try {
    appendFileSync(path.join(ajanDir(root), 'audit.jsonl'), JSON.stringify(rec) + '\n');
  } catch {
    /* denetim kaydı ajanı durdurmamalı */
  }
}
