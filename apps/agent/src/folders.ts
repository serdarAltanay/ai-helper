// Klasör seçimi.
//  - pickFolderNative: Windows'un yerleşik "Klasör seç" penceresi (Gezgin görünümlü IFileOpenDialog).
//    PowerShell + Add-Type ile, ek program gerekmeden. Pencere öne gelsin diye görünmez, en üstte duran bir sahip
//    pencere kullanılır. PowerShell kısıtlı dil modundaysa (GPO) başarısız olur → arayüz kendi gezginine düşer.
//  - listFolders: arayüz içi gezgin (her ortamda çalışır).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { access, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { FolderEntry, FolderListing } from '@yonga/protocol';

const PICKER_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
public static class AjanKlasorSecici {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] private class FileOpenDialogCom {}
  [ComImport, Guid("d57c7288-d4ad-4768-be02-9d969532d960"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IFileOpenDialog {
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
    void SetFileTypeIndex(uint iFileType);
    void GetFileTypeIndex(out uint piFileType);
    void Advise(IntPtr pfde, out uint pdwCookie);
    void Unadvise(uint dwCookie);
    void SetOptions(uint fos);
    void GetOptions(out uint pfos);
    void SetDefaultFolder(IShellItem psi);
    void SetFolder(IShellItem psi);
    void GetFolder(out IShellItem ppsi);
    void GetCurrentSelection(out IShellItem ppsi);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
    void GetResult(out IShellItem ppsi);
    void AddPlace(IShellItem psi, int fdap);
    void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
    void Close(int hr);
    void SetClientGuid(ref Guid guid);
    void ClearClientData();
    void SetFilter(IntPtr pFilter);
    void GetResults(out IntPtr ppenum);
    void GetSelectedItems(out IntPtr ppsai);
  }
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
    void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
    void Compare(IShellItem psi, uint hint, out int piOrder);
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  private static extern void SHCreateItemFromParsingName(string pszPath, IntPtr pbc, ref Guid riid, out IShellItem ppv);

  public static string Sec(string baslik, string baslangic) {
    using (Form sahip = new Form()) {
      sahip.TopMost = true;
      sahip.ShowInTaskbar = false;
      sahip.FormBorderStyle = FormBorderStyle.None;
      sahip.StartPosition = FormStartPosition.CenterScreen;
      sahip.Size = new System.Drawing.Size(1, 1);
      sahip.Opacity = 0;
      sahip.Show();
      sahip.Activate();
      IFileOpenDialog dlg = (IFileOpenDialog)new FileOpenDialogCom();
      uint secenek;
      dlg.GetOptions(out secenek);
      dlg.SetOptions(secenek | 0x20u | 0x40u | 0x800u | 0x8u);
      dlg.SetTitle(baslik);
      dlg.SetOkButtonLabel("Bu klasörü seç");
      if (!string.IsNullOrEmpty(baslangic)) {
        try {
          Guid g = typeof(IShellItem).GUID;
          IShellItem si;
          SHCreateItemFromParsingName(baslangic, IntPtr.Zero, ref g, out si);
          dlg.SetFolder(si);
        } catch { }
      }
      int hr = dlg.Show(sahip.Handle);
      if (hr != 0) return null;
      IShellItem sonuc;
      dlg.GetResult(out sonuc);
      string yol;
      sonuc.GetDisplayName(0x80058000u, out yol);
      return yol;
    }
  }
}
'@
$secilen = [AjanKlasorSecici]::Sec($env:YONGA_BASLIK, $env:YONGA_BASLANGIC)
if ($secilen) { Write-Output ("SECILDI:" + $secilen) } else { Write-Output "IPTAL" }
`;

let pickerOpen = false;

export class PickerError extends Error {}

/** Seçilen klasör, iptalde null. Pencere açılamazsa PickerError. */
export function pickFolderNative(start: string | null): Promise<string | null> {
  if (process.platform !== 'win32') return Promise.reject(new PickerError('Sistem klasör penceresi yalnızca Windows\'ta var.'));
  if (pickerOpen) return Promise.reject(new PickerError('Klasör seçme penceresi zaten açık (görev çubuğuna bakın).'));
  pickerOpen = true;
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(PICKER_SCRIPT, 'utf16le').toString('base64');
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Sta', '-EncodedCommand', encoded], {
      env: { ...process.env, YONGA_BASLIK: 'Yonga için proje klasörü seçin', YONGA_BASLANGIC: start && existsSync(start) ? start : '' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (b: Buffer) => (out += b.toString('utf8')));
    child.stderr.on('data', (b: Buffer) => (err += b.toString('utf8')));
    const timer = setTimeout(() => child.kill(), 15 * 60 * 1000);
    child.on('error', (e) => {
      clearTimeout(timer);
      pickerOpen = false;
      reject(new PickerError(`PowerShell başlatılamadı: ${e.message}`));
    });
    child.on('close', () => {
      clearTimeout(timer);
      pickerOpen = false;
      const line = out.split(/\r?\n/).find((l) => l.startsWith('SECILDI:') || l === 'IPTAL');
      if (line === 'IPTAL') return resolve(null);
      if (line) return resolve(line.slice('SECILDI:'.length).trim());
      reject(new PickerError(`Klasör penceresi açılamadı${err ? `: ${err.trim().split(/\r?\n/)[0]}` : ''}`));
    });
  });
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}

async function exists(p: string): Promise<boolean> {
  return withTimeout(
    access(p).then(
      () => true,
      () => false,
    ),
    700,
    false,
  );
}

/** Kökler (sürücüler ve kısayollar) veya bir klasörün alt klasörleri. */
export async function listFolders(dir: string | null): Promise<FolderListing> {
  if (!dir) {
    const entries: FolderEntry[] = [];
    const home = homedir();
    for (const [name, p] of [
      ['Masaüstü', path.join(home, 'Desktop')],
      ['Belgeler', path.join(home, 'Documents')],
      ['Kullanıcı klasörü', home],
    ] as const) {
      if (await exists(p)) entries.push({ name, path: p });
    }
    if (process.platform === 'win32') {
      const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
      const found = await Promise.all(letters.map(async (l) => ((await exists(`${l}:\\`)) ? l : null)));
      for (const l of found) if (l) entries.push({ name: `${l}:`, path: `${l}:\\` });
    } else entries.push({ name: '/', path: '/' });
    return { path: null, parent: null, entries };
  }
  const abs = path.resolve(dir);
  const items = await readdir(abs, { withFileTypes: true });
  const entries = items
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('$') && e.name !== 'System Volume Information')
    .map((e) => ({ name: e.name, path: path.join(abs, e.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
    .slice(0, 2000);
  const parent = path.dirname(abs);
  return { path: abs, parent: parent === abs ? null : parent, entries };
}
