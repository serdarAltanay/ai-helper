// İzin motoru: hangi işlem serbest, hangisi sorulur, hangisi reddedilir.
// Komut sınıflandırması bir GÜVENLİK AĞIDIR, kum havuzu (sandbox) değildir: komutlar kullanıcının
// yetkileriyle çalışır. Belirsiz durumda "sor" tarafında kalınır.
import type { AgentMode } from '@yonga/protocol';

export type Verdict = 'izin' | 'sor' | 'red';

/** Salt okunur sayılan komutlar (bileşik komutun HER parçası bunlardan biri olmalı). */
const READONLY: RegExp[] = [
  /^git\s+(status|diff|log|show|branch|rev-parse|ls-files|blame|describe|tag|shortlog|grep)(\s|$)/i,
  /^git\s+--no-pager\s+(status|diff|log|show|branch|blame)(\s|$)/i,
  /^git\s+remote\s+-v$/i,
  /^(dir|ls|type|cat|more|where|which|pwd|echo|tree|findstr|rg|grep|head|tail|wc|whoami|hostname)(\s|$)/i,
  /^(get-childitem|gci|get-content|gc|get-item|gi|get-location|gl|select-string|sls|test-path|resolve-path|get-command|gcm|measure-object|measure|sort-object|sort|select-object|select|get-filehash|get-date|format-table|ft|format-list|fl|out-string|get-itemproperty|split-path|join-path)(\s|$)/i,
  /^[\w.-]+(\.exe)?\s+(--version|-version|-v|-V|--help|-h|\/\?)$/,
];

/**
 * Her modda sorulan (otomatik modda bile) tehlikeli komutlar. Bileşik komutun her parçasında, parçanın başındaki
 * komuta bakılır (yol, tırnak ve .exe atılır): dosya adlarında ve arama metinlerinde geçen sözcükler tehlike sayılmaz
 * (`clang -c src/format.c`, `rg shutdown src`, `Get-ChildItem | Format-Table`). cmd /c, powershell -Command gibi
 * sarmalayıcıların içindeki komut da denetlenir; betik bloğu ya da alt ifade varsa (`{ }`, `$( )`) bütün metin taranır.
 */
const DANGEROUS: { re: RegExp; why: string }[] = [
  { re: /^rm\s+(-\w*\s+)*-\w*[rRf]/, why: 'özyinelemeli/zorla silme' },
  { re: /^(remove-item|ri|del|erase|rm|rmdir|rd)\b[^|;]*\s-(recurse|r)\b/i, why: 'özyinelemeli silme' },
  { re: /^(rd|rmdir)\b[^|;]*\/s\b/i, why: 'klasör ağacı silme' },
  { re: /^(del|erase)\b[^|;]*\/[sq]\b/i, why: 'toplu silme' },
  { re: /^(format|format-volume|clear-disk|initialize-disk|diskpart|mkfs(\.\w+)?|fdisk)(\s|$)/i, why: 'disk biçimlendirme' },
  { re: /^dd\s[^|;]*\bif=/i, why: 'ham disk yazma' },
  { re: /^(bcdedit|bootrec|vssadmin|wbadmin)(\s|$)|^cipher\s+\/w/i, why: 'sistem/önyükleme ayarı' },
  { re: /^(shutdown|stop-computer|restart-computer|logoff)(\s|$)/i, why: 'bilgisayarı kapatma/yeniden başlatma' },
  { re: /^reg\s+(add|delete|import|load|unload)\b|^(set|remove|new)-itemproperty\b[^|;]*hk(lm|cu)/i, why: 'kayıt defteri değişikliği' },
  { re: /^(set-executionpolicy|takeown|icacls|cacls)(\s|$)|^net\s+(user|localgroup|share)\b|^sc\s+(delete|config|create|stop)\b/i, why: 'güvenlik/servis ayarı' },
  { re: /^git(\s+-C\s+\S+)?\s+push\b/i, why: 'uzak depoya gönderme' },
  {
    re: /^git(\s+-C\s+\S+)?\s+(reset\s+--hard\b|clean\b[^|;]*-\w*[fdx]|checkout\s+(--\s+)?\.(\s|$)|restore\s+\.(\s|$)|branch\s+-D\b|stash\s+(drop|clear)\b)/i,
    why: 'geri alınamaz git işlemi',
  },
  { re: /^(invoke-webrequest|invoke-restmethod|iwr|irm|curl|wget|start-bitstransfer|ssh|scp|sftp|ftp|telnet|nc|ncat)(\s|$)/i, why: 'ağ erişimi' },
  { re: /^(stop-process|spps|taskkill|kill|pkill)(\s|$)/i, why: 'süreç sonlandırma' },
  { re: /^(invoke-expression|iex)(\s|$)/i, why: 'dinamik kod çalıştırma' },
];

/** Betik bloğu/alt ifade içeren karmaşık komutlarda bütün metin taranır (eski, sözcük bazlı ve temkinli kurallar). */
const DANGEROUS_ANYWHERE: { re: RegExp; why: string }[] = [
  { re: /\brm\s+(-\w*\s+)*-\w*[rRf]/, why: 'özyinelemeli/zorla silme' },
  { re: /\b(remove-item|ri)\b[^|;]*-(recurse|r)\b/i, why: 'özyinelemeli silme' },
  { re: /(?<![\w-])(format|format-volume|clear-disk|initialize-disk|diskpart|fdisk)(?![\w-])/i, why: 'disk biçimlendirme' },
  { re: /\b(shutdown|stop-computer|restart-computer)(?![\w.-])/i, why: 'bilgisayarı kapatma/yeniden başlatma' },
  { re: /\b(invoke-webrequest|invoke-restmethod|iwr|irm|curl|wget|start-bitstransfer)\b/i, why: 'ağ erişimi' },
  { re: /\b(stop-process|taskkill)\b/i, why: 'süreç sonlandırma' },
  { re: /\b(invoke-expression|iex)\b/i, why: 'dinamik kod çalıştırma' },
  { re: /\bgit\s+push\b/i, why: 'uzak depoya gönderme' },
];

/** İçindeki komutu çalıştıran sarmalayıcılar: argümanları da komut olarak denetlenir. */
const WRAPPERS = /^(cmd|powershell|pwsh|bash|sh|wsl|start-process|saps|start|call|invoke-command|icm|runas|sudo|nohup|xargs)$/i;

/** Parçanın komut adı (tırnak, yol ve .exe/.com/.cmd/.bat atılmış) ve geri kalanı. */
function commandWord(part: string): { name: string; rest: string } {
  const m = /^\s*(?:&\s*)?(?:"([^"]*)"|'([^']*)'|(\S+))\s*([\s\S]*)$/.exec(part);
  if (!m) return { name: '', rest: '' };
  const raw = m[1] ?? m[2] ?? m[3] ?? '';
  return { name: raw.replace(/^.*[\\/]/, '').replace(/\.(exe|com|cmd|bat)$/i, ''), rest: m[4] ?? '' };
}

function dangerOf(command: string, depth = 0): string | null {
  if (/(^|\s)-(encodedcommand|enc|ec)\s/i.test(command)) return 'dinamik kod çalıştırma';
  const { parts, complex } = splitTopLevel(command);
  if (complex) {
    const d = DANGEROUS_ANYWHERE.find((x) => x.re.test(command));
    if (d) return d.why;
  }
  for (const p of parts) {
    const { name, rest } = commandWord(p);
    if (!name) continue;
    const line = rest ? `${name} ${rest}` : name;
    const d = DANGEROUS.find((x) => x.re.test(line));
    if (d) return d.why;
    if (depth < 3 && WRAPPERS.test(name)) {
      // Sarmalayıcının seçenekleri (/c, -NoProfile, -Command …) atılır, kalan komut tırnaksız denetlenir.
      const inner = rest.replace(/^(\s*[-/][^\s"']*)*\s*/, '').replace(/^"([\s\S]*)"$|^'([\s\S]*)'$/, '$1$2');
      const r = inner ? dangerOf(inner, depth + 1) : null;
      if (r) return r;
    }
  }
  return null;
}

/** Bileşik komutu üst düzey ayraçlardan böl (tırnak içleri hariç). */
function splitTopLevel(cmd: string): { parts: string[]; redirect: boolean; complex: boolean } {
  const parts: string[] = [];
  let cur = '';
  let quote: string | null = null;
  let redirect = false;
  let complex = false;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i]!;
    if (quote) {
      if (c === quote) quote = null;
      else if (quote === '"' && c === '$' && cmd[i + 1] === '(') complex = true;
      cur += c;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      cur += c;
      continue;
    }
    if (c === '{' || c === '`' || (c === '$' && cmd[i + 1] === '(') || (c === '@' && cmd[i + 1] === '(')) complex = true;
    if (c === '>' || (c === '<' && cmd[i + 1] !== '<')) redirect = true;
    if (c === ';' || c === '|' || c === '&' || c === '\n') {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
      if ((c === '|' || c === '&') && cmd[i + 1] === c) i++;
      continue;
    }
    cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return { parts, redirect, complex };
}

export interface CommandClass {
  readonly: boolean;
  dangerous: string | null;
}

export function classifyCommand(command: string): CommandClass {
  const { parts, redirect, complex } = splitTopLevel(command);
  const readonly = !redirect && !complex && parts.length > 0 && parts.every((p) => READONLY.some((re) => re.test(p)));
  return { readonly, dangerous: dangerOf(command) };
}

export type ActionKind =
  | { kind: 'okuma'; inside: boolean }
  | { kind: 'dosya'; path: string }
  | { kind: 'komut'; command: string; cls: CommandClass };

export interface Grants {
  files: Set<string>;
  commands: Set<string>;
}

export function decide(mode: AgentMode, action: ActionKind, grants: Grants): Verdict {
  switch (action.kind) {
    case 'okuma':
      if (action.inside) return 'izin';
      return mode === 'sor' ? 'sor' : 'izin';
    case 'dosya':
      if (mode === 'plan') return 'red';
      if (mode === 'otomatik') return 'izin';
      return grants.files.has(action.path) ? 'izin' : 'sor';
    case 'komut':
      if (action.cls.dangerous) return mode === 'plan' ? 'red' : 'sor';
      if (action.cls.readonly) return 'izin';
      if (mode === 'plan') return 'red';
      if (mode === 'otomatik') return 'izin';
      return grants.commands.has(action.command.trim()) ? 'izin' : 'sor';
  }
}
