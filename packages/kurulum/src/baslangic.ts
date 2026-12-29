// Yerel ajanın terminalsiz açılması (istemci rolleri). Üç parça, hepsi yalnızca bu Windows kullanıcısı için:
//   Başlat menüsü "Yonga"            yonga.cmd ui --arka          penceresiz başlatır, tarayıcıyı açar
//   Başlangıç klasörü (isteğe bağlı) yonga.cmd ui --arka --acma   oturum açılınca arka planda hazır olur
//   yonga: bağlantısı                Gateway'den açılan sayfadaki "Yerel ajanı başlat" düğmesi (adresten veri almaz)
import path from 'node:path';
import { createShortcut, isWindows, ps, type CmdResult } from './win.ts';

const ACILIS_LNK = 'Yonga yerel ajan.lnk';

export interface BaslangicDurumu {
  /** Windows oturumu açılınca yerel ajan da başlar. */
  acilista: boolean;
  /** Sayfadaki "Yerel ajanı başlat" düğmesi çalışır (yonga: bağlantısı bu kuruluma kayıtlı). */
  baglanti: boolean;
}

const cmdOf = (root: string) => path.join(path.resolve(root), 'yonga.cmd');
/** Kayıt defterine yazılan komut: adres satırındaki metin (%1) bilerek verilmez. */
export const baglantiKomutu = (root: string) => `"${process.env.ComSpec ?? 'C:\\Windows\\System32\\cmd.exe'}" /d /s /c ""${cmdOf(root)}" ui --arka --acma"`;

export function baslangicDurumu(root: string): BaslangicDurumu {
  if (!isWindows) return { acilista: false, baglanti: false };
  const r = ps(
    `$l = Join-Path ([Environment]::GetFolderPath('Startup')) $env:YONGA_LNK
$a = $false
if (Test-Path $l) { $a = (New-Object -ComObject WScript.Shell).CreateShortcut($l).TargetPath -eq $env:YONGA_HEDEF }
$k = Get-Item 'HKCU:\\Software\\Classes\\yonga\\shell\\open\\command' -ErrorAction SilentlyContinue
$b = $k -and ($k.GetValue('') -eq $env:YONGA_KOMUT)
"$([int][bool]$a) $([int][bool]$b)"`,
    { YONGA_LNK: ACILIS_LNK, YONGA_HEDEF: cmdOf(root), YONGA_KOMUT: baglantiKomutu(root) },
  );
  const [a, b] = r.ok ? r.out.split(/\s+/) : [];
  return { acilista: a === '1', baglanti: b === '1' };
}

/** Oturum açılışında başlatmayı açar / kapatır. */
export function acilistaBaslat(root: string, ac: boolean): CmdResult {
  if (!ac) {
    // Yalnızca bu kurulumun kısayolu silinir (yan yana deneme kurulumu asıl kurulumunkini bozmasın).
    return ps(
      `$l = Join-Path ([Environment]::GetFolderPath('Startup')) $env:YONGA_LNK
if ((Test-Path $l) -and (New-Object -ComObject WScript.Shell).CreateShortcut($l).TargetPath -eq $env:YONGA_HEDEF) { Remove-Item $l; 'silindi' } else { 'yoktu' }`,
      { YONGA_LNK: ACILIS_LNK, YONGA_HEDEF: cmdOf(root) },
    );
  }
  return ps(
    `$l = Join-Path ([Environment]::GetFolderPath('Startup')) $env:YONGA_LNK
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($l)
$s.TargetPath = $env:YONGA_HEDEF
$s.Arguments = 'ui --arka --acma'
$s.WorkingDirectory = $env:USERPROFILE
$s.WindowStyle = 7
$s.Description = 'Yonga yerel ajanini arka planda baslatir'
$s.Save()
$l`,
    { YONGA_LNK: ACILIS_LNK, YONGA_HEDEF: cmdOf(root) },
  );
}

export function baglantiKur(root: string): CmdResult {
  return ps(
    `$k = 'HKCU:\\Software\\Classes\\yonga'
New-Item -Path "$k\\shell\\open\\command" -Force | Out-Null
Set-Item -Path $k -Value 'URL:Yonga yerel ajan'
Set-ItemProperty -Path $k -Name 'URL Protocol' -Value ''
Set-Item -Path "$k\\shell\\open\\command" -Value $env:YONGA_KOMUT
'tamam'`,
    { YONGA_KOMUT: baglantiKomutu(root) },
  );
}

/** yonga: bağlantısını siler (yalnızca bu kuruluma aitse). */
export function baglantiKaldir(root: string): CmdResult {
  return ps(
    `$k = Get-Item 'HKCU:\\Software\\Classes\\yonga\\shell\\open\\command' -ErrorAction SilentlyContinue
if ($k -and $k.GetValue('') -eq $env:YONGA_KOMUT) { Remove-Item 'HKCU:\\Software\\Classes\\yonga' -Recurse; 'silindi' } else { 'yoktu' }`,
    { YONGA_KOMUT: baglantiKomutu(root) },
  );
}

export const menuKisayolu = (root: string): CmdResult => createShortcut(cmdOf(root), 'ui --arka', 'Yonga — yerel arayüz');
