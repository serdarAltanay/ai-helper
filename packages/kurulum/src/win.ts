// Windows yardımcıları: kullanıcı PATH'i, Başlat menüsü kısayolu, yönetici denetimi, zamanlanmış görev,
// güvenlik duvarı kuralı, klasör izinleri. Yalnızca Windows'un kendi araçları kullanılır
// (powershell.exe 5.1, schtasks, netsh, icacls); ek program gerekmez.
import { spawnSync } from 'node:child_process';
import { readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const TASK_NAME = 'Yonga Gateway';
export const FIREWALL_RULE = 'Yonga-Gateway';

export interface CmdResult {
  ok: boolean;
  code: number | null;
  out: string;
}

export function runTool(file: string, args: string[]): CmdResult {
  const r = spawnSync(file, args, { encoding: 'utf8', windowsHide: true });
  return { ok: r.status === 0, code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() || (r.error?.message ?? '') };
}

/** PowerShell betiği çalıştırır. Değerler betiğe ortam değişkeniyle verilir (tırnak/kaçış sorunu olmasın). */
export function ps(script: string, env: Record<string, string> = {}): CmdResult {
  const full = `$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; ${script}`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', full], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, ...env },
  });
  return { ok: r.status === 0, code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() || (r.error?.message ?? '') };
}

export const isWindows = process.platform === 'win32';

export function isAdmin(): boolean {
  if (!isWindows) return process.getuid?.() === 0;
  const r = ps('([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)');
  return r.ok && /True/i.test(r.out);
}

/**
 * Kullanıcı PATH'ine klasör ekler / çıkarır. Kayıt defterindeki ham değer (genişletilmemiş %DEĞİŞKEN%'ler ve
 * değer türü) korunur; değişiklik açık pencerelere WM_SETTINGCHANGE ile duyurulur.
 */
export function userPath(action: 'ekle' | 'cikar', dir: string): CmdResult {
  return ps(
    `$d = $env:YONGA_DIZIN.TrimEnd('\\')
$k = Get-Item 'HKCU:\\Environment'
$p = $k.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
$kind = if ($k.GetValueNames() -contains 'Path') { $k.GetValueKind('Path') } else { 'ExpandString' }
$parts = @($p -split ';' | Where-Object { $_ -ne '' })
$has = @($parts | Where-Object { $_.TrimEnd('\\') -eq $d }).Count -gt 0
if ($env:YONGA_ISLEM -eq 'ekle') { if ($has) { 'vardi'; return }; $parts += $d } else { if (-not $has) { 'yoktu'; return }; $parts = @($parts | Where-Object { $_.TrimEnd('\\') -ne $d }) }
Set-ItemProperty -Path 'HKCU:\\Environment' -Name Path -Value ($parts -join ';') -Type $kind
[Environment]::SetEnvironmentVariable('YONGA_YOL_DUYURU', '1', 'User')
[Environment]::SetEnvironmentVariable('YONGA_YOL_DUYURU', $null, 'User')
'tamam'`,
    { YONGA_DIZIN: dir, YONGA_ISLEM: action },
  );
}

/** Başlat menüsünde "Yonga" kısayolu (yonga.cmd ui). Kısayol yolunu döner. */
export function createShortcut(target: string, args: string, description: string): CmdResult {
  return ps(
    `$lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Yonga.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = $env:YONGA_HEDEF
$s.Arguments = $env:YONGA_ARG
$s.WorkingDirectory = $env:USERPROFILE
$s.Description = $env:YONGA_ACIKLAMA
$s.Save()
$lnk`,
    { YONGA_HEDEF: target, YONGA_ARG: args, YONGA_ACIKLAMA: description },
  );
}

export function removeShortcut(): CmdResult {
  return ps(`$lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Yonga.lnk'; if (Test-Path $lnk) { Remove-Item $lnk; 'silindi' } else { 'yoktu' }`);
}

export function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Açılışta başlayan zamanlanmış görev. Görev yalnızca denetleyiciyi başlatır; Gateway çökerse denetleyici
 * yeniden başlatır. Süre sınırı yok (varsayılan 72 saattir, kapatılır), pil ayarları kapalı.
 * account: S-1-5-20 = NETWORK SERVICE (önerilen, en az yetki), S-1-5-18 = SYSTEM.
 */
export function taskXml(o: { command: string; args: string; workdir: string; userSid: string; description: string }): string {
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>${xmlEscape(o.description)}</Description>
  </RegistrationInfo>
  <Triggers>
    <BootTrigger>
      <Enabled>true</Enabled>
    </BootTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${o.userSid}</UserId>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>5</Priority>
    <RestartOnFailure>
      <Interval>PT1M</Interval>
      <Count>999</Count>
    </RestartOnFailure>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xmlEscape(o.command)}</Command>
      <Arguments>${xmlEscape(o.args)}</Arguments>
      <WorkingDirectory>${xmlEscape(o.workdir)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;
}

export function createTask(xml: string, name = TASK_NAME): CmdResult {
  // schtasks /XML, UTF-16 LE (BOM'lu) dosya bekler.
  const file = path.join(tmpdir(), `yonga-gorev-${process.pid}.xml`);
  writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, 'utf16le')]));
  try {
    return runTool('schtasks', ['/Create', '/TN', name, '/XML', file, '/F']);
  } finally {
    rmSync(file, { force: true });
  }
}

export function taskExists(): boolean {
  return isWindows && runTool('schtasks', ['/Query', '/TN', TASK_NAME]).ok;
}

export const runTask = () => runTool('schtasks', ['/Run', '/TN', TASK_NAME]);
export const endTask = () => runTool('schtasks', ['/End', '/TN', TASK_NAME]);
export const deleteTask = () => runTool('schtasks', ['/Delete', '/TN', TASK_NAME, '/F']);

export function firewallAllow(port: number): CmdResult {
  runTool('netsh', ['advfirewall', 'firewall', 'delete', 'rule', `name=${FIREWALL_RULE}`]);
  return runTool('netsh', ['advfirewall', 'firewall', 'add', 'rule', `name=${FIREWALL_RULE}`, 'dir=in', 'action=allow', 'protocol=TCP', `localport=${port}`, 'profile=any']);
}

export const firewallRemove = () => runTool('netsh', ['advfirewall', 'firewall', 'delete', 'rule', `name=${FIREWALL_RULE}`]);

/** Klasöre (alt klasörler dahil) değiştirme izni verir. sid: ör. S-1-5-20 */
export function grantModify(dir: string, sid: string): CmdResult {
  return runTool('icacls', [dir, '/grant', `*${sid}:(OI)(CI)M`, '/T', '/Q']);
}

/** Klasöre (alt klasörler dahil) okuma + çalıştırma izni verir (motor ve model dosyaları için). */
export function grantRead(dir: string, sid: string): CmdResult {
  return runTool('icacls', [dir, '/grant', `*${sid}:(OI)(CI)RX`, '/T', '/Q']);
}

/**
 * Ekransız sunucu: etkin güç planında prizdeyken uyku ve hazırda bekleme kapatılır (uyuyan makinede Gateway ve
 * modeller erişilemez olur). Ekranın kapanmasına dokunulmaz.
 */
export function disableSleep(): CmdResult {
  const a = runTool('powercfg', ['/change', 'standby-timeout-ac', '0']);
  const b = runTool('powercfg', ['/change', 'hibernate-timeout-ac', '0']);
  return { ok: a.ok && b.ok, code: a.ok ? b.code : a.code, out: [a.out, b.out].filter(Boolean).join('\n') };
}

/** cmd.exe komut satırı için tırnaklama (boşluk ya da özel karakter içeren argüman). */
export function cmdQuote(s: string): string {
  return /^[\w:\\/.=+-]+$/.test(s) ? s : `"${s.replace(/"/g, '')}"`;
}

/**
 * Bir .cmd dosyasını yönetici olarak yeni bir pencerede çalıştırır; UAC onayını kullanıcı verir. Pencere iş
 * bitince açık kalır (cmd /k) ki kullanıcı çıktıyı okuyabilsin. Kullanıcı onaylamazsa ok=false döner.
 */
export function relaunchElevated(cmdFile: string, args: string[]): CmdResult {
  const line = [cmdQuote(cmdFile), ...args.map(cmdQuote)].join(' ');
  return ps('Start-Process -FilePath $env:YONGA_CMD -ArgumentList $env:YONGA_ARGS -WorkingDirectory $env:YONGA_CWD -Verb RunAs', {
    YONGA_CMD: process.env.ComSpec ?? 'cmd.exe',
    YONGA_ARGS: `/k "${line}"`,
    YONGA_CWD: path.dirname(cmdFile),
  });
}

/**
 * Sürecin çalıştırılabilir dosya adı (ör. "llama-server.exe"); süreç yoksa null. Eski bir PID'yi sonlandırmadan
 * önce, PID'nin bu arada başka bir programa verilmediğini anlamak için kullanılır.
 */
export function processImage(pid: number): string | null {
  if (!isWindows) {
    try {
      return path.basename(readlinkSync(`/proc/${pid}/exe`));
    } catch {
      return null;
    }
  }
  const r = runTool('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']);
  const m = /^"([^"]+)","(\d+)"/m.exec(r.out);
  return m && Number(m[2]) === pid ? m[1]! : null;
}

/** Süreci alt süreçleriyle birlikte sonlandırır (llama-server router kipi her model için alt süreç açar). */
export function killTree(pid: number): void {
  if (isWindows) {
    runTool('taskkill', ['/PID', String(pid), '/T', '/F']);
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL'); // süreç grubu (motorlar POSIX'te detached başlatılır)
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* zaten yok */
    }
  }
}

/** Süreç yaşıyor mu (Windows'ta da çalışır). */
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}
