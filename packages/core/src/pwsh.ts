// Windows PowerShell 5.1 uyarlamaları (run_command ve AJAN.md komutları bununla çalışır).
//
// 1. `a && b`, `a || b`: 5.1'de yok (ayrıştırma hatası, hiçbir şey çalışmaz). Modeller bash alışkanlığıyla sık yazar;
//    en üst düzeydeki zincirler `a; if ($?) { b }` biçimine çevrilir.
// 2. `"C:\yol\a.exe" arg`: PowerShell tırnaklı dizgiyi çalıştırmaz, yalnızca yazdırır (çıkış kodu 0). Tırnakla
//    başlayan ve .exe/.cmd/.bat/.com/.ps1 ile biten ilk sözcüğün önüne `& ` eklenir.
// 3. -EncodedCommand ile çalışan PowerShell hata akışını CLIXML olarak yazar; düz metne çevrilir.

const EXE_RE = /\.(exe|cmd|bat|com|ps1)$/i;

interface Piece {
  text: string;
  /** Bu parçadan önceki zincir işleci (ilk parça için null). */
  op: '&&' | '||' | null;
}

/** En üst düzeyde (tırnak/parantez dışında) `;` ve satır sonuyla ayrılmış ifadeler, her biri `&&`/`||` parçalarıyla. */
function split(command: string): { statements: { pieces: Piece[]; sep: string }[] } | null {
  const statements: { pieces: Piece[]; sep: string }[] = [];
  let pieces: Piece[] = [];
  let start = 0;
  let op: Piece['op'] = null;
  let depth = 0;
  let quote: '"' | "'" | null = null;
  const push = (end: number) => pieces.push({ text: command.slice(start, end), op });
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!;
    if (quote) {
      if (c === '`' && quote === '"') i++;
      else if (c === quote) {
        if (command[i + 1] === quote) i++; // '' ya da "" kaçışı
        else quote = null;
      }
      continue;
    }
    if (c === '`') {
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      if (command[i - 1] === '@') return null; // here-string: dokunma
      quote = c;
      continue;
    }
    if (c === '#' && (i === 0 || /\s/.test(command[i - 1]!))) return null; // yorum: dokunma
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') depth = Math.max(0, depth - 1);
    if (depth > 0) continue;
    if ((c === '&' || c === '|') && command[i + 1] === c) {
      push(i);
      op = c === '&' ? '&&' : '||';
      start = i + 2;
      i++;
      continue;
    }
    if (c === ';' || c === '\n') {
      push(i);
      statements.push({ pieces, sep: c });
      pieces = [];
      op = null;
      start = i + 1;
    }
  }
  if (quote) return null;
  push(command.length);
  statements.push({ pieces, sep: '' });
  return { statements };
}

/** Tırnaklı exe yoluyla başlayan parçaya çağrı işleci ekler. */
function callQuoted(text: string): string {
  const m = /^(\s*)(["'])(.*?)\2/.exec(text);
  if (!m || !EXE_RE.test(m[3]!)) return text;
  return `${m[1]}& ${text.slice(m[1]!.length)}`;
}

export interface Adapted {
  command: string;
  /** Yapılan uyarlamalar (modele not olarak gösterilir). */
  notes: string[];
}

export function adaptPowerShell(command: string): Adapted {
  const parsed = split(command);
  if (!parsed) return { command, notes: [] };
  const notes = new Set<string>();
  const out: string[] = [];
  for (const st of parsed.statements) {
    const pieces = st.pieces.map((p) => {
      const t = callQuoted(p.text);
      if (t !== p.text) notes.add('tırnaklı program yolu `& "yol"` ile çağrıldı');
      return { ...p, text: t };
    });
    const ops = new Set(pieces.slice(1).map((p) => p.op));
    let text: string;
    if (pieces.length === 1 || ops.size !== 1) {
      // Zincir yok ya da && ile || karışık (çevrilmez; PowerShell hatası modele gösterilir).
      text = pieces.map((p, i) => (i === 0 ? p.text : `${p.op}${p.text}`)).join('');
    } else {
      const and = pieces[1]!.op === '&&';
      const cond = and ? '$?' : '-not $?';
      // && zinciri koşul yüzünden durursa çıkış kodu başarısız olsun (cmdlet hatası $LASTEXITCODE'u değiştirmez).
      const close = and ? ' } else { if (-not $LASTEXITCODE) { $LASTEXITCODE = 1 } }' : ' }';
      text = pieces[0]!.text.trimEnd();
      for (const p of pieces.slice(1)) text += `; if (${cond}) { ${p.text.trim()}`;
      text += close.repeat(pieces.length - 1);
      notes.add(`PowerShell 5.1'de ${pieces[1]!.op} yok; \`a; if (${cond}) { b }\` olarak çalıştırıldı`);
    }
    out.push(text + st.sep);
  }
  return { command: out.join(''), notes: [...notes] };
}

// ---------------------------------------------------------------- CLIXML

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodeObjs(xml: string): string {
  let text = '';
  for (const m of xml.matchAll(/<S S="[^"]*">([\s\S]*?)<\/S>/g)) text += m[1];
  return text
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&(#x[0-9A-Fa-f]+|#\d+|[a-z]+);/g, (all, e: string) =>
      e[0] === '#' ? String.fromCharCode(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e] ?? all),
    );
}

/** Parça parça gelen hata akışındaki CLIXML belgelerini düz metne çevirir (ilerleme kayıtları atılır). */
export class ClixmlFilter {
  private buf = '';

  push(s: string): string {
    this.buf += s;
    let out = '';
    for (;;) {
      const starts = [this.buf.indexOf('#< CLIXML'), this.buf.indexOf('<Objs ')].filter((i) => i >= 0);
      if (!starts.length) {
        // Sonda yarım kalmış bir işaret olabilir: onu beklet.
        let keep = 0;
        for (let p = Math.max(0, this.buf.length - 9); p < this.buf.length; p++) {
          const tail = this.buf.slice(p);
          if ('#< CLIXML'.startsWith(tail) || '<Objs '.startsWith(tail)) {
            keep = tail.length;
            break;
          }
        }
        out += this.buf.slice(0, this.buf.length - keep);
        this.buf = this.buf.slice(this.buf.length - keep);
        return out;
      }
      const i = Math.min(...starts);
      out += this.buf.slice(0, i);
      this.buf = this.buf.slice(i);
      if (this.buf.startsWith('#< CLIXML')) {
        const nl = this.buf.indexOf('\n');
        if (nl < 0) return out;
        this.buf = this.buf.slice(nl + 1);
        continue;
      }
      const end = this.buf.indexOf('</Objs>');
      if (end < 0) return out;
      out += decodeObjs(this.buf.slice(0, end + 7));
      this.buf = this.buf.slice(end + 7);
    }
  }

  flush(): string {
    const rest = this.buf;
    this.buf = '';
    return rest;
  }
}
