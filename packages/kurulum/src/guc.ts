// Güç sınırı için yardımcı görev (isteğe bağlı). Gateway hizmeti en az yetkili hesapla çalışır; ekran kartının güç
// sınırını (nvidia-smi -pl) yalnızca yönetici değiştirebilir. Bu görev SYSTEM olarak çalışır ama yalnızca şunu yapar:
// <sunucu>\guc-istek.json'daki sayıları aralık denetiminden geçirip System32'deki powercfg / nvidia-smi'ye verir.
// Betik görevin içindedir (diskte değiştirilebilecek bir dosyası yoktur) ve hiçbir dosyaya yazmaz.
// İsteği yazan ve sonucu doğrulayan taraf: apps/gateway/src/guc.ts (görev ve dosya adı orada da sabittir).
import { existsSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Install } from './layout.ts';
import { PackageError } from './manifest.ts';
import { gatewaySettings, serverPaths } from './sunucu.ts';
import { createTask, isAdmin, runTool, xmlEscape } from './win.ts';

type Log = (s: string) => void;

export const GUC_GOREVI = 'Yonga Guc';

export function gucBetigi(sunucuDizini: string): string {
  return `$ErrorActionPreference='Stop'
$f=Join-Path '${sunucuDizini.replaceAll("'", "''")}' 'guc-istek.json'
if((Get-Item -LiteralPath $f).Length -gt 4096){exit 2}
$j=[IO.File]::ReadAllText($f)|ConvertFrom-Json
$s=[Environment]::SystemDirectory
function Sayi($v,$a,$b){if("$v" -notmatch '\\A[0-9]{1,4}\\z'){throw 'sayi'};$n=[int]$v;if($n -lt $a -or $n -gt $b){throw 'aralik'};$n}
if($j.cpu){
$p=[string]$j.cpu.plan
if($p -notmatch '\\A[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\\z'){exit 3}
$c="$s\\powercfg.exe"
$ac=Sayi $j.cpu.ac 5 100;$dc=Sayi $j.cpu.dc 5 100
& $c /setacvalueindex $p SUB_PROCESSOR PROCTHROTTLEMAX $ac
& $c /setdcvalueindex $p SUB_PROCESSOR PROCTHROTTLEMAX $dc
if($null -ne $j.cpu.ac1){$n=Sayi $j.cpu.ac1 5 100;& $c /setacvalueindex $p SUB_PROCESSOR PROCTHROTTLEMAX1 $n}
if($null -ne $j.cpu.dc1){$n=Sayi $j.cpu.dc1 5 100;& $c /setdcvalueindex $p SUB_PROCESSOR PROCTHROTTLEMAX1 $n}
if("$(& $c /getactivescheme)" -match $p){& $c /setactive $p}
}
if($j.gpu){
$u=[string]$j.gpu.uuid
if($u -notmatch '\\AGPU-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\\z'){exit 4}
$w=Sayi $j.gpu.watt 1 2000
& "$s\\nvidia-smi.exe" -i $u -pl $w
}
exit $LASTEXITCODE`;
}

/** NETWORK SERVICE görevi yalnızca okuyup çalıştırabilir (GRGX); değiştirme hakkı yöneticilerde ve SYSTEM'dedir. */
export function gucGorevXml(sunucuDizini: string): string {
  const kod = Buffer.from(gucBetigi(sunucuDizini), 'utf16le').toString('base64');
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Yonga: Yönetim → İzleme ekranındaki güç sınırını uygular (yalnızca istek gelince çalışır)</Description>
    <SecurityDescriptor>D:P(A;;FA;;;BA)(A;;FA;;;SY)(A;;GRGX;;;NS)</SecurityDescriptor>
  </RegistrationInfo>
  <Triggers />
  <Principals>
    <Principal id="Author">
      <UserId>S-1-5-18</UserId>
      <RunLevel>HighestAvailable</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>Queue</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <ExecutionTimeLimit>PT1M</ExecutionTimeLimit>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe</Command>
      <Arguments>${xmlEscape(`-NoProfile -NonInteractive -EncodedCommand ${kod}`)}</Arguments>
    </Exec>
  </Actions>
</Task>
`;
}

export function gucYetkisi(inst: Install, islem: 'kur' | 'kaldir', log: Log): void {
  if (!isAdmin()) throw new PackageError('Bu komut için komut istemini "Yönetici olarak çalıştır" ile açın.');
  if (islem === 'kaldir') {
    const r = runTool('schtasks', ['/Delete', '/TN', GUC_GOREVI, '/F']);
    log(r.ok ? `Görev silindi: "${GUC_GOREVI}"` : `Görev yok ya da silinemedi: ${r.out}`);
    return;
  }
  const r = createTask(gucGorevXml(serverPaths(inst).dir), GUC_GOREVI);
  if (!r.ok) throw new PackageError(`Görev oluşturulamadı: ${r.out}`);
  log(`Görev kuruldu: "${GUC_GOREVI}". Yönetim → İzleme ekranındaki güç kaydırıcısı artık uygulanabilir.`);
}

/** Kaldırırken: yöneticinin koyduğu güç sınırı Windows güç planında kalmasın, önceki değerlere dönülsün. */
export function gucuGeriAl(inst: Install, log: Log): void {
  const db = gatewaySettings(inst).db;
  if (!existsSync(db)) return;
  let k: { cpu?: { onceki: { plan: string; ac: number; dc: number; ac1: number | null; dc1: number | null } } | null; gpu?: Record<string, { onceki: number }> };
  try {
    const d = new DatabaseSync(db, { readOnly: true });
    const r = d.prepare("SELECT value FROM settings WHERE key = 'guc'").get() as { value: string } | undefined;
    d.close();
    if (!r) return;
    k = JSON.parse(r.value);
  } catch {
    return;
  }
  const sys = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  const pc = path.join(sys, 'powercfg.exe');
  if (k.cpu) {
    const o = k.cpu.onceki;
    const yaz = (tur: string, ayar: string, v: number | null) => v === null || runTool(pc, [`/set${tur}valueindex`, o.plan, 'SUB_PROCESSOR', ayar, String(v)]).ok;
    const ok = [yaz('ac', 'PROCTHROTTLEMAX', o.ac), yaz('dc', 'PROCTHROTTLEMAX', o.dc), yaz('ac', 'PROCTHROTTLEMAX1', o.ac1), yaz('dc', 'PROCTHROTTLEMAX1', o.dc1)].every(Boolean);
    if (runTool(pc, ['/getactivescheme']).out.toLowerCase().includes(o.plan)) runTool(pc, ['/setactive', o.plan]);
    log(ok ? 'CPU güç sınırı kaldırıldı.' : `UYARI: CPU güç sınırı kaldırılamadı. Yönetici komutu: powercfg /setacvalueindex ${o.plan} SUB_PROCESSOR PROCTHROTTLEMAX ${o.ac}`);
  }
  for (const [uuid, g] of Object.entries(k.gpu ?? {})) {
    const r = runTool('nvidia-smi', ['-i', uuid, '-pl', String(g.onceki)]);
    log(r.ok ? 'GPU güç sınırı kaldırıldı.' : 'GPU güç sınırı bilgisayar yeniden başlayınca kendiliğinden kalkar.');
  }
}
