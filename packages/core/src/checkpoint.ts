// Checkpoint ve geri alma. Git olmadan da çalışır.
// Her turda bir dosya İLK KEZ değiştirilmeden önce özgün içeriği `.yonga/objects` altına kopyalanır.
// Geri alırken, seçilen turdan itibaren dokunulan her dosya o turdan önceki hâline döner.
// Ajanın son yazdığı içerik `after` olarak saklanır: dosya sonradan elle değiştirildiyse bu bir
// çakışmadır ve zorlanmadıkça o dosyaya dokunulmaz.
// Not: run_command ile yapılan değişiklikler (derleme çıktıları vb.) checkpoint'e girmez.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { UndoResult } from '@yonga/protocol';
import { ajanDir } from './store.ts';

interface Entry {
  turn: number;
  /** Köke göre, `/` ayraçlı. */
  path: string;
  /** Değişiklikten önce dosya var mıydı ve içeriği (hash). */
  before: string | null;
  /** Ajanın bu turda yazdığı son içerik (hash); dosya silindiyse null. */
  after: string | null;
}

const sha = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');

export class Checkpoints {
  private readonly root: string;
  private readonly file: string;
  private readonly objects: string;
  private entries: Entry[];

  constructor(root: string, sessionId: string) {
    this.root = root;
    const dir = ajanDir(root);
    this.file = path.join(dir, 'checkpoints', `${sessionId}.json`);
    this.objects = path.join(dir, 'objects');
    this.entries = existsSync(this.file) ? (JSON.parse(readFileSync(this.file, 'utf8')) as Entry[]) : [];
  }

  private save(): void {
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(this.entries, null, 1));
  }

  private put(buf: Buffer): string {
    const h = sha(buf);
    const p = path.join(this.objects, h.slice(0, 2), h.slice(2));
    if (!existsSync(p)) {
      mkdirSync(path.dirname(p), { recursive: true });
      writeFileSync(p, buf);
    }
    return h;
  }

  private get(h: string): Buffer {
    return readFileSync(path.join(this.objects, h.slice(0, 2), h.slice(2)));
  }

  private abs(rel: string): string {
    return path.join(this.root, ...rel.split('/'));
  }

  /** Değişiklikten ÖNCE çağrılır. */
  before(turn: number, rel: string): void {
    if (this.entries.some((e) => e.turn === turn && e.path === rel)) return;
    const abs = this.abs(rel);
    const before = existsSync(abs) ? this.put(readFileSync(abs)) : null;
    this.entries.push({ turn, path: rel, before, after: before });
    this.save();
  }

  /** Değişiklikten SONRA çağrılır. */
  after(turn: number, rel: string): void {
    const e = this.entries.find((x) => x.turn === turn && x.path === rel);
    if (!e) return;
    const abs = this.abs(rel);
    e.after = existsSync(abs) ? this.put(readFileSync(abs)) : null;
    this.save();
  }

  /** Bu turda dokunulan dosyalar: turdan önceki ve ajanın tur sonunda bıraktığı içerik. */
  turnFiles(turn: number): { path: string; before: Buffer | null; after: Buffer | null }[] {
    return this.entries
      .filter((e) => e.turn === turn)
      .map((e) => ({ path: e.path, before: e.before ? this.get(e.before) : null, after: e.after ? this.get(e.after) : null }));
  }

  /** Geri alınabilecek turlar (en yeni önce). */
  turns(): number[] {
    return [...new Set(this.entries.map((e) => e.turn))].sort((a, b) => b - a);
  }

  /** Bu oturumda değiştirilmiş (geri alınmamış) dosyalar; silinmiş olanlar hariç. */
  paths(): string[] {
    return [...new Set(this.entries.filter((e) => e.after !== null).map((e) => e.path))];
  }

  /** `fromTurn` ve sonrasındaki tüm ajan değişikliklerini geri alır. */
  undo(fromTurn: number, force = false): UndoResult {
    const affected = this.entries.filter((e) => e.turn >= fromTurn);
    const byPath = new Map<string, { first: Entry; last: Entry }>();
    for (const e of affected) {
      const cur = byPath.get(e.path);
      if (!cur) byPath.set(e.path, { first: e, last: e });
      else {
        if (e.turn < cur.first.turn) cur.first = e;
        if (e.turn > cur.last.turn) cur.last = e;
      }
    }
    const restored: string[] = [];
    const conflicts: string[] = [];
    for (const [rel, { first, last }] of byPath) {
      const abs = this.abs(rel);
      const current = existsSync(abs) ? sha(readFileSync(abs)) : null;
      if (current !== last.after && !force) {
        conflicts.push(rel);
        continue;
      }
      if (first.before === null) {
        if (existsSync(abs)) rmSync(abs, { force: true });
      } else {
        mkdirSync(path.dirname(abs), { recursive: true });
        writeFileSync(abs, this.get(first.before));
      }
      restored.push(rel);
    }
    const restoredSet = new Set(restored);
    this.entries = this.entries.filter((e) => e.turn < fromTurn || !restoredSet.has(e.path));
    this.save();
    return { restored: restored.sort(), conflicts: conflicts.sort() };
  }

  dispose(): void {
    if (existsSync(this.file)) unlinkSync(this.file);
  }
}
