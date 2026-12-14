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

/** Her modda sorulan (otomatik modda bile) tehlikeli komutlar. */
const DANGEROUS: { re: RegExp; why: string }[] = [
  { re: /\brm\s+(-\w*\s+)*-\w*[rRf]/, why: 'özyinelemeli/zorla silme' },
  { re: /\bremove-item\b[^|;]*-(recurse|r)\b/i, why: 'özyinelemeli silme' },
  { re: /\b(rd|rmdir)\b[^|;]*\/s\b/i, why: 'klasör ağacı silme' },
  { re: /\b(del|erase)\b[^|;]*\/[sq]\b/i, why: 'toplu silme' },
  { re: /\b(format|format-volume|clear-disk|initialize-disk|diskpart|mkfs|fdisk)\b/i, why: 'disk biçimlendirme' },
  { re: /\bdd\s+if=/i, why: 'ham disk yazma' },
  { re: /\b(bcdedit|bootrec|cipher\s+\/w|vssadmin|wbadmin)\b/i, why: 'sistem/önyükleme ayarı' },
  { re: /\b(shutdown|stop-computer|restart-computer|logoff)\b/i, why: 'bilgisayarı kapatma/yeniden başlatma' },
  { re: /\breg(\.exe)?\s+(add|delete|import|load|unload)\b|\b(set|remove|new)-itemproperty\b[^|;]*hk(lm|cu)/i, why: 'kayıt defteri değişikliği' },
  { re: /\b(set-executionpolicy|takeown|icacls|cacls|net\s+(user|localgroup|share)|sc(\.exe)?\s+(delete|config|create|stop))\b/i, why: 'güvenlik/servis ayarı' },
  { re: /\bgit\s+push\b/i, why: 'uzak depoya gönderme' },
  { re: /\bgit\s+reset\s+--hard\b|\bgit\s+clean\b[^|;]*-\w*[fdx]|\bgit\s+checkout\s+(--\s+)?\.(\s|$)|\bgit\s+restore\s+\.(\s|$)|\bgit\s+branch\s+-D\b|\bgit\s+stash\s+(drop|clear)\b/i, why: 'geri alınamaz git işlemi' },
  { re: /\b(invoke-webrequest|invoke-restmethod|iwr|irm|curl|wget|start-bitstransfer|ssh|scp|sftp|ftp|telnet|nc|ncat)\b/i, why: 'ağ erişimi' },
  { re: /\b(stop-process|taskkill|kill|pkill)\b/i, why: 'süreç sonlandırma' },
  { re: /\b(invoke-expression|iex)\b|-encodedcommand\b/i, why: 'dinamik kod çalıştırma' },
];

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
  const danger = DANGEROUS.find((d) => d.re.test(command));
  const { parts, redirect, complex } = splitTopLevel(command);
  const readonly = !redirect && !complex && parts.length > 0 && parts.every((p) => READONLY.some((re) => re.test(p)));
  return { readonly, dangerous: danger ? danger.why : null };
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
