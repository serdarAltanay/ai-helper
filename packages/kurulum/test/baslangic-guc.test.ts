// Güç yardımcı görevinin betiği: yalnızca biçimi ve aralığı doğru istekleri uygular. Geçerli istek burada
// çalıştırılmaz (bilgisayarın güç planını değiştirir).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { gucBetigi, gucGorevXml } from '../src/guc.ts';

const PLAN = '381b4222-f694-41f0-9685-ff5bb260df2e';

test('güç görevi: yalnızca SYSTEM ve yönetici değiştirebilir, hizmet hesabı çalıştırabilir', () => {
  const xml = gucGorevXml("C:\\Yonga\\sun'ucu");
  assert.match(xml, /D:P\(A;;FA;;;BA\)\(A;;FA;;;SY\)\(A;;GRGX;;;NS\)/);
  const kod = /-EncodedCommand (\S+)</.exec(xml)![1]!;
  assert.match(Buffer.from(kod, 'base64').toString('utf16le'), /Join-Path 'C:\\Yonga\\sun''ucu' 'guc-istek\.json'/);
});

test('güç görevi: geçersiz istekler reddedilir', { skip: process.platform !== 'win32' }, () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'yonga-guc-'));
  try {
    // Aynı süreçte sırayla denenir (powershell açılışı yavaş); araçlar sahte işlevlerle değil, hiç çağrılmadığı çıkış koduyla denetlenir.
    const istekler = [
      { cpu: { plan: `${PLAN} & calc`, ac: 50, dc: 50 } },
      { cpu: { plan: PLAN, ac: 101, dc: 50 } },
      { cpu: { plan: PLAN, ac: '50; calc', dc: 50 } },
      { gpu: { uuid: 'GPU-x', watt: 90 } },
      { gpu: { uuid: 'GPU-83257288-95bb-d2b1-88c3-d1b387549e44', watt: 9999 } },
    ];
    const betik = gucBetigi(dir).replace('exit $LASTEXITCODE', 'exit 0');
    const kodlar = istekler.map((i) => {
      writeFileSync(path.join(dir, 'guc-istek.json'), JSON.stringify(i));
      return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(betik, 'utf16le').toString('base64')], { windowsHide: true }).status;
    });
    assert.deepEqual(kodlar, [3, 1, 1, 4, 1]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
