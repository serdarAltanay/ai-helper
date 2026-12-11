// Satır tabanlı diff (Myers O(ND)) ve birleşik (unified) diff çıktısı. Bağımlılık yok.
// Ortak baş/son satırlar önce kırpılır; ajan değişiklikleri genelde küçük olduğu için kalan bölge kısadır.
// Çok büyük farklarda (D > MAX_D) "tamamı değişti" kabul edilir.

type Op = { t: ' ' | '-' | '+'; line: string };

const MAX_D = 3000;

function myers(a: string[], b: string[]): Op[] | null {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  outer: for (let d = 0; d <= Math.min(max, MAX_D); d++) {
    trace.push(v.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)) x = v[offset + k + 1]!;
      else x = v[offset + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break outer;
      }
    }
  }
  if (found < 0) return null;

  const ops: Op[] = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const prev = trace[d]!;
    const get = (k: number) => prev[k + d + 1]!;
    const k = x - y;
    const prevK = k === -d || (k !== d && get(k - 1) < get(k + 1)) ? k + 1 : k - 1;
    const prevX = get(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      ops.push({ t: ' ', line: a[x - 1]! });
      x--;
      y--;
    }
    if (x === prevX) ops.push({ t: '+', line: b[y - 1]! });
    else ops.push({ t: '-', line: a[x - 1]! });
    x = prevX;
    y = prevY;
  }
  while (x > 0 && y > 0) {
    ops.push({ t: ' ', line: a[x - 1]! });
    x--;
    y--;
  }
  return ops.reverse();
}

function splitLines(s: string): string[] {
  if (s === '') return [];
  const lines = s.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export interface DiffResult {
  /** Birleşik diff metni (başlıksız `@@` blokları). Fark yoksa boş. */
  diff: string;
  added: number;
  removed: number;
}

export function diffLines(oldText: string, newText: string, context = 3): DiffResult {
  const a = splitLines(oldText);
  const b = splitLines(newText);

  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;

  const midA = a.slice(pre, a.length - suf);
  const midB = b.slice(pre, b.length - suf);
  const mid = myers(midA, midB) ?? [
    ...midA.map((line): Op => ({ t: '-', line })),
    ...midB.map((line): Op => ({ t: '+', line })),
  ];
  const ops: Op[] = [
    ...a.slice(0, pre).map((line): Op => ({ t: ' ', line })),
    ...mid,
    ...a.slice(a.length - suf).map((line): Op => ({ t: ' ', line })),
  ];

  let added = 0;
  let removed = 0;
  for (const op of ops) {
    if (op.t === '+') added++;
    else if (op.t === '-') removed++;
  }
  if (added === 0 && removed === 0) return { diff: '', added, removed };

  // Değişikliklerin çevresinde `context` satır bağlamla bloklar oluştur.
  const out: string[] = [];
  let i = 0;
  const posA: number[] = [];
  const posB: number[] = [];
  let la = 1;
  let lb = 1;
  for (const op of ops) {
    posA.push(la);
    posB.push(lb);
    if (op.t !== '+') la++;
    if (op.t !== '-') lb++;
  }
  while (i < ops.length) {
    while (i < ops.length && ops[i]!.t === ' ') i++;
    if (i >= ops.length) break;
    const start = Math.max(0, i - context);
    let end = i;
    let lastChange = i;
    while (end < ops.length) {
      if (ops[end]!.t !== ' ') lastChange = end;
      else if (end - lastChange > context * 2) break;
      end++;
    }
    end = Math.min(ops.length, lastChange + context + 1);
    const chunk = ops.slice(start, end);
    const aCount = chunk.filter((o) => o.t !== '+').length;
    const bCount = chunk.filter((o) => o.t !== '-').length;
    const aStart = aCount ? posA[start]! : posA[start]! - 1;
    const bStart = bCount ? posB[start]! : posB[start]! - 1;
    out.push(`@@ -${aStart},${aCount} +${bStart},${bCount} @@`);
    for (const o of chunk) out.push(o.t + o.line);
    i = end;
  }
  return { diff: out.join('\n'), added, removed };
}

/** Dosya başlıklı birleşik diff. */
export function unifiedDiff(relPath: string, oldText: string | null, newText: string | null): DiffResult {
  const r = diffLines(oldText ?? '', newText ?? '');
  if (!r.diff) return r;
  const from = oldText === null ? '/dev/null' : `a/${relPath}`;
  const to = newText === null ? '/dev/null' : `b/${relPath}`;
  return { ...r, diff: `--- ${from}\n+++ ${to}\n${r.diff}` };
}
