// Faz 4b: LSP çerçeveleme, clangd yardımcıları (ve clangd varsa gerçek oturum), QEMU/Renode yardımcıları,
// sahte emülatörle simülasyon çalıştırıcısı, MISRA kural metinleri.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Diagnostic, ProjectSummary } from '@yonga/protocol';
import {
  annotateMisra,
  checkElfFits,
  cleanHover,
  clangdFor,
  closeAllClangd,
  decodeRuleTexts,
  describeRuleSet,
  discoverTools,
  findSymbolColumn,
  frame,
  FrameReader,
  misraRuleId,
  misraSummary,
  parseCommands,
  parseElf,
  parseLinkerMemory,
  parseMisraRuleTexts,
  QEMU_MACHINES,
  qemuArgs,
  qemuMachineFor,
  renodeArgs,
  renodeUartLine,
  RENODE_DOWNLOAD_FAIL,
  runEmulator,
  simSucceeded,
  toolPath,
  uartLabel,
  type SimResult,
} from '../src/index.ts';

// ------------------------------------------------------------------ LSP

test('LSP çerçeveleme: bayt sayımı, parçalı gelen ileti, bölünmüş UTF-8, art arda iletiler', () => {
  const got: unknown[] = [];
  const r = new FrameReader((m) => got.push(m));
  const a = frame({ jsonrpc: '2.0', id: 1, result: 'çğışöü — 漢字' });
  const b = frame({ jsonrpc: '2.0', method: '$/progress', params: { token: 'x' } });
  const header = a.toString('latin1').split('\r\n\r\n')[0]!;
  // Content-Length karakter değil bayt sayar.
  assert.equal(Number(/Content-Length: (\d+)/.exec(header)![1]), Buffer.byteLength(JSON.stringify({ jsonrpc: '2.0', id: 1, result: 'çğışöü — 漢字' })));
  const all = Buffer.concat([a, b]);
  // Bayt bayt besle: çok baytlı karakterler parçalar arasında bölünür.
  for (let i = 0; i < all.length; i++) r.push(all.subarray(i, i + 1));
  assert.deepEqual(got, [
    { jsonrpc: '2.0', id: 1, result: 'çğışöü — 漢字' },
    { jsonrpc: '2.0', method: '$/progress', params: { token: 'x' } },
  ]);
  // Tek parçada iki ileti
  got.length = 0;
  r.push(all);
  assert.equal(got.length, 2);
});

test('clangd yardımcıları: sembol sütunu ve hover temizliği', () => {
  assert.equal(findSymbolColumn('  ringbuf_push(&rb, c);', 'ringbuf_push'), 3);
  assert.equal(findSymbolColumn('int ringbuf_push_all(ringbuf_push x);', 'ringbuf_push'), 22, 'tam kelime');
  assert.equal(findSymbolColumn('a = f(a) + a;', 'a', 3), 12);
  assert.equal(findSymbolColumn('void Uart::write(const char*);', 'drv::Uart::write'), 12, 'nitelikli adın son parçası');
  assert.equal(findSymbolColumn('x = y;', 'z'), null);
  assert.equal(
    cleanHover('### function `uart_init`\n\n---\n→ `void`\n\n\n\nOffset: 4 bytes\n---\n```c\nvoid uart_init(void)\n```  \n'),
    'function `uart_init`\n\n→ `void`\n\nOffset: 4 bytes\n```c\nvoid uart_init(void)\n```',
  );
});

// clangd kuruluysa gerçek bir oturum: tanım/bildirim, başvurular, çağıranlar, taslak. Yoksa atlanır.
test('clangd oturumu (clangd varsa)', async (t) => {
  const tools = await discoverTools({ noVersion: true });
  const clangd = toolPath(tools, 'clangd');
  if (!clangd) return t.skip('clangd bulunamadı');
  const root = mkdtempSync(path.join(tmpdir(), 'yonga-clangd-'));
  try {
    mkdirSync(path.join(root, 'src'));
    mkdirSync(path.join(root, 'inc'));
    writeFileSync(path.join(root, 'inc', 'sayac.h'), '#ifndef SAYAC_H\n#define SAYAC_H\nint sayac_arttir(int n);\n#endif\n');
    writeFileSync(path.join(root, 'src', 'sayac.c'), '#include "sayac.h"\n\nint sayac_arttir(int n)\n{\n  return n + 1;\n}\n');
    writeFileSync(path.join(root, 'src', 'main.c'), '#include "sayac.h"\n\nint main(void)\n{\n  int x = sayac_arttir(1);\n  return sayac_arttir(x);\n}\n');
    const cdb = ['sayac.c', 'main.c'].map((f) => ({ directory: root, file: path.join(root, 'src', f), arguments: ['clang', '-std=c11', `-I${path.join(root, 'inc')}`, '-c', path.join(root, 'src', f)] }));
    writeFileSync(path.join(root, 'compile_commands.json'), JSON.stringify(cdb));
    const main = path.join(root, 'src', 'main.c');
    const c = await clangdFor({ clangd, root, cdbDir: root, warmupFile: main, cdbStamp: 1 });
    await c.waitIndex(30_000);
    const def = await c.definition(main, 5, findSymbolColumn('  int x = sayac_arttir(1);', 'sayac_arttir')!);
    assert.ok(def.some((d) => d.file.endsWith(`sayac.c`) && d.line === 3), `tanım: ${JSON.stringify(def)}`);
    const refs = await c.references(main, 5, 11);
    assert.ok(refs.length >= 3, `başvurular: ${JSON.stringify(refs)}`);
    const outline = await c.outline(main);
    assert.deepEqual(outline.map((o) => o.name), ['main']);
    if (c.supportsCallHierarchy) {
      const callers = await c.callers(path.join(root, 'src', 'sayac.c'), 3, 5);
      assert.deepEqual(callers.calls.map((x) => x.name), ['main']);
    }
  } finally {
    await closeAllClangd();
    rmSync(root, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------------ simülasyon yardımcıları

/** Yalnızca program başlıkları olan küçük bir ARM ELF'i. */
function elfWith(segments: { vaddr: number; paddr: number; filesz: number; memsz: number }[]): Buffer {
  const buf = Buffer.alloc(52 + segments.length * 32);
  buf.writeUInt32BE(0x7f454c46, 0);
  buf[4] = 1;
  buf[5] = 1;
  buf[6] = 1;
  buf.writeUInt16LE(2, 16);
  buf.writeUInt16LE(40, 18); // ARM
  buf.writeUInt32LE(52, 28);
  buf.writeUInt16LE(52, 40);
  buf.writeUInt16LE(32, 42);
  buf.writeUInt16LE(segments.length, 44);
  buf.writeUInt16LE(40, 46);
  segments.forEach((s, i) => {
    const o = 52 + i * 32;
    buf.writeUInt32LE(1, o);
    buf.writeUInt32LE(s.vaddr, o + 8);
    buf.writeUInt32LE(s.paddr, o + 12);
    buf.writeUInt32LE(s.filesz, o + 16);
    buf.writeUInt32LE(s.memsz, o + 20);
  });
  return buf;
}

const project = (over: Partial<ProjectSummary>): ProjectSummary => ({
  root: '/p',
  buildSystems: [],
  buildDirs: [],
  compileCommands: null,
  compiler: null,
  mcu: null,
  cpu: null,
  rtos: null,
  sdk: null,
  linkerScripts: [],
  elf: null,
  hasTests: false,
  files: { c: 1, cpp: 0, h: 0, asm: 0 },
  hasYongaMd: false,
  commands: {},
  ...over,
});

test('QEMU: makine seçimi, ELF yerleşimi, argümanlar, UART adları; Renode argümanları', () => {
  assert.equal(qemuMachineFor(project({ mcu: 'STM32F407VGT6' }), [])!.machine, 'netduinoplus2');
  assert.equal(qemuMachineFor(project({ mcu: 'STM32F103C8' }), [])!.machine, 'stm32vldiscovery');
  assert.equal(qemuMachineFor(project({ mcu: 'STM32L476RG' }), [])!.machine, 'b-l475e-iot01a');
  assert.equal(qemuMachineFor(project({ mcu: 'STM32H743ZI', cpu: 'cortex-m7' }), parseLinkerMemory('MEMORY { FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 2M }')), null);
  const atZero = parseLinkerMemory('MEMORY { FLASH (rx) : ORIGIN = 0x0, LENGTH = 256K\n RAM (rwx) : ORIGIN = 0x20000000, LENGTH = 64K }');
  assert.equal(qemuMachineFor(project({ cpu: 'cortex-m4' }), atZero)!.machine, 'mps2-an386');
  assert.equal(qemuMachineFor(project({ cpu: 'cortex-m4' }), []), null, 'bellek haritası bilinmiyorsa MPS2 tahmin edilmez');

  // .text FLASH'ta, .data FLASH'tan RAM'e kopyalanır
  const stm = parseElf(elfWith([
    { vaddr: 0x08000000, paddr: 0x08000000, filesz: 0x2000, memsz: 0x2000 },
    { vaddr: 0x20000000, paddr: 0x08002000, filesz: 0x100, memsz: 0x3000 },
  ]));
  assert.deepEqual(checkElfFits(stm, QEMU_MACHINES.netduinoplus2!), []);
  const tiny = checkElfFits(stm, QEMU_MACHINES.stm32vldiscovery!);
  assert.equal(tiny.length, 1, '12 KB .data+.bss, 8 KB RAM\'e sığmaz');
  assert.match(tiny[0]!, /^çalışma \(VMA\) 0x20000000–0x20003000 \(12288 B\) stm32vldiscovery/);
  assert.equal(checkElfFits(stm, QEMU_MACHINES['mps2-an386']!).length, 3, 'STM32 ELF\'i MPS2\'de: 0x08000000 bölgesi yok');
  assert.deepEqual(checkElfFits(stm, QEMU_MACHINES['mps2-an505']!), [], 'bellek listesi boşsa denetlenmez');

  const args = qemuArgs({ machine: 'netduinoplus2', elf: 'C:\\p,q\\fw.elf' });
  assert.deepEqual(args.slice(0, 4), ['-M', 'netduinoplus2', '-kernel', 'C:\\p,q\\fw.elf']);
  assert.equal(args.filter((x) => x.startsWith('file:uart')).length, 6);
  assert.ok(args.includes('enable=on,target=native,chardev=semi'));
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => uartLabel('netduinoplus2', i)), ['USART1', 'USART2', 'USART3', 'UART4', 'UART5', 'USART6']);
  assert.equal(uartLabel('mps2-an386', 0), 'UART0');

  const ra = renodeArgs({ script: 'C:\\p\\sim\\kart.resc', elf: 'C:\\p\\build\\fw.elf', headlessFlag: '--disable-gui' });
  assert.deepEqual(ra.slice(0, 4), ['--console', '--disable-gui', '--plain', '-e']);
  assert.equal(ra[4], '$bin=@C:/p/build/fw.elf; $elf=@C:/p/build/fw.elf; include @C:/p/sim/kart.resc; start');
});

// ------------------------------------------------------------------ sahte emülatörle çalıştırma

/** Sahte emülatör: argv[2] senaryo; çalışma klasöründeki uart1.txt ve semihosting.txt dosyalarına yazar. */
const FAKE = `
const fs = require('node:fs');
const mode = process.argv[2];
const uart = (s) => fs.appendFileSync('uart1.txt', s);
const semi = (s) => fs.appendFileSync('semihosting.txt', s);
const later = (ms, f) => setTimeout(f, ms);
switch (mode) {
  case 'cikis0': uart('Merhaba\\r\\n'); process.exit(0);
  case 'cikis1': semi('assert failed\\n'); process.exit(1);
  case 'bekle': uart('boot\\n'); later(300, () => uart('SELFTEST OK\\n')); setInterval(() => {}, 1000); break;
  case 'hardfault': later(200, () => uart('\\x1b[31mHardFault at 0x0800123C\\x1b[0m\\n')); setInterval(() => {}, 1000); break;
  case 'unity': semi('test_a.c:10:test_a:PASS\\ntest_a.c:20:test_b:FAIL: Expected 1 Was 2\\n\\n-----------------------\\n2 Tests 1 Failures 0 Ignored \\nFAIL\\n'); setInterval(() => {}, 1000); break;
  case 'sessiz': setInterval(() => {}, 1000); break;
  case 'qemu-hata': console.error('qemu-system-arm: fatal: Unknown machine'); setInterval(() => {}, 1000); break;
  // Renode gibi: stdin kapanırsa çıkar; UART satırları günlük önekiyle, parçalı gelir.
  case 'renode':
    process.stdin.resume();
    process.stdin.on('end', () => process.exit(0));
    process.stdout.write('[23:29:17.3] [INFO] Including script(s): kart.resc\\n');
    process.stdout.write('[23:29:19.4] [INFO] usart2: [host: 87.8ms (+87.8ms)|virt: 0s (+0s)] test_a.c:10:test_a:PASS\\n[23:29:19.4] [INFO] usart2: [host: 88');
    later(100, () => process.stdout.write('.1ms (+0.3ms)|virt: 0s (+0s)] test_a.c:20:test_b:PASS\\n[23:29:19.5] [INFO] usart2: [host: 90ms (+1ms)|virt: 0s (+0s)] -----------------------\\n'));
    later(200, () => process.stdout.write('(stm32f4) [23:29:19.6] [INFO] usart2: [host: 91ms (+1ms)|virt: 0s (+0s)] 2 Tests 0 Failures 0 Ignored \\n[23:29:19.6] [INFO] usart2: [host: 92ms (+1ms)|virt: 0s (+0s)] OK\\n'));
    setInterval(() => {}, 1000);
    break;
  case 'stdin-eof': process.stdin.resume(); process.stdin.on('end', () => process.exit(0)); setInterval(() => {}, 1000); break;
}
`;

test('simülasyon çalıştırıcısı: çıkış kodu, beklenen çıktı, hata deseni, Unity özeti, süre, iptal, başlatılamama', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'yonga-sim-'));
  const script = path.join(dir, 'sahte-emulator.cjs');
  writeFileSync(script, FAKE);
  const cwd = path.join(dir, 'sim');
  const watch = [
    { file: 'uart0.txt', label: 'USART1' },
    { file: 'uart1.txt', label: 'USART2' },
    { file: 'semihosting.txt', label: 'semihosting' },
  ];
  const run = (mode: string, extra: Partial<Parameters<typeof runEmulator>[0]> = {}) =>
    runEmulator({ file: process.execPath, args: [script, mode], cwd, timeoutSec: 5, signal: new AbortController().signal, watch, processLabel: 'qemu', ...extra });
  try {
    let r: SimResult = await run('cikis0');
    assert.equal(r.stoppedBy, 'cikis');
    assert.equal(r.exitCode, 0);
    assert.deepEqual(r.channels, [{ label: 'USART2', text: 'Merhaba\n' }]);
    assert.equal(simSucceeded(r, false), true);

    r = await run('cikis1');
    assert.equal(r.exitCode, 1);
    assert.equal(simSucceeded(r, false), false);
    assert.equal(r.channels[0]!.label, 'semihosting');

    r = await run('bekle', { expect: /SELFTEST (OK|FAIL)/ });
    assert.equal(r.stoppedBy, 'beklenen');
    assert.equal(r.matched, 'USART2: SELFTEST OK');
    assert.equal(simSucceeded(r, true), true);
    assert.ok(r.durationMs < 4000, 'beklenen çıktıda hemen durulur');

    r = await run('hardfault', { expect: /SELFTEST OK/ });
    assert.equal(r.stoppedBy, 'hata-deseni');
    assert.equal(r.matched, 'USART2: HardFault at 0x0800123C', 'renk kodları temizlenir');
    assert.equal(simSucceeded(r, true), false);

    r = await run('bekle', { fail: /^boot$/m });
    assert.equal(r.stoppedBy, 'hata-deseni', 'kullanıcının hata deseni');

    r = await run('unity');
    assert.equal(r.stoppedBy, 'test-sonu');
    assert.equal(r.tests?.framework, 'unity');
    assert.equal(r.tests?.failed, 1);
    assert.equal(simSucceeded(r, false), false);

    r = await run('qemu-hata');
    assert.equal(r.stoppedBy, 'hata-deseni');
    assert.match(r.matched!, /^qemu: qemu-system-arm: fatal/);

    r = await run('sessiz', { timeoutSec: 1 });
    assert.equal(r.stoppedBy, 'zaman-asimi');
    assert.equal(simSucceeded(r, false), true, 'beklenti yoksa süre dolması tek başına başarısızlık değil');
    assert.equal(simSucceeded(r, true), false);
    assert.deepEqual(r.channels, []);

    const ac = new AbortController();
    setTimeout(() => ac.abort(), 300);
    r = await run('sessiz', { signal: ac.signal });
    assert.equal(r.stoppedBy, 'iptal');

    r = await runEmulator({ file: path.join(dir, 'yok.exe'), args: [], cwd, timeoutSec: 2, signal: new AbortController().signal, processLabel: 'qemu' });
    assert.equal(r.stoppedBy, 'baslamadi');
    assert.equal(simSucceeded(r, false), false);

    // stdin açık kalmalı: Renode'un monitörü EOF görünce kapanır, firmware yarıda kesilirdi.
    r = await run('stdin-eof', { timeoutSec: 1 });
    assert.equal(r.stoppedBy, 'zaman-asimi', 'stdin kapanmadı');

    // Renode günlüğündeki UART satırları ayrı kanala, önekleri atılarak; parçalı gelen satır birleştirilir.
    r = await run('renode', { processLabel: 'renode', watch: [], lineDemux: renodeUartLine });
    assert.equal(r.stoppedBy, 'test-sonu');
    assert.equal(r.matched, 'USART2: 2 Tests 0 Failures 0 Ignored');
    assert.deepEqual(r.tests && { total: r.tests.total, failed: r.tests.failed }, { total: 2, failed: 0 });
    assert.deepEqual(r.channels.map((c) => c.label), ['USART2', 'renode']);
    assert.equal(r.channels[0]!.text, 'test_a.c:10:test_a:PASS\ntest_a.c:20:test_b:PASS\n-----------------------\n2 Tests 0 Failures 0 Ignored \nOK\n');
    assert.match(r.channels[1]!.text, /Including script/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Renode UART satırı ve indirme hatası', () => {
  assert.deepEqual(renodeUartLine('[23:29:19.4264] [INFO] usart2: [host:  88.73ms (+0.91ms)|virt: 0s (+0s)] SELFTEST OK'), { label: 'USART2', text: 'SELFTEST OK' });
  assert.deepEqual(renodeUartLine('(stm32f4) [23:29:19.4] [INFO] stm32f4/sysbus.uart0: [host: 1ms (+1ms)|virt: 0s (+0s)] '), { label: 'UART0', text: '' });
  assert.equal(renodeUartLine('[23:29:19.3] [INFO] stm32f4: Machine started.'), null);
  assert.equal(RENODE_DOWNLOAD_FAIL.exec('[ERROR] Failed to download from https://dl.antmicro.com/x.svd.gz, reason: UnknownError')![1], 'https://dl.antmicro.com/x.svd.gz');
});

// ------------------------------------------------------------------ MISRA

const RULES = `Önsöz: bu satırlar okunmaz
Rule 99.9 Required
Önsözdeki kural
Appendix A Summary of guidelines
Dir 4.6 Advisory
typedefs that indicate size and signedness should be used in place of the basic numerical types
Rule 1.1 Required
The program shall contain no violations of the standard C syntax and constraints, and shall not
exceed the implementation's translation limits
Rule 1.2
Advisory
Language extensions should not be used
Section 2 Unused code
Rule 10.4 Both operands shall have the same essential type category Required
Rule 17.3 Mandatory
A function shall not be declared implicitly
Rule 15.5
A function should have a single point of exit at the end
Appendix B
Rule 20.1 Advisory
okunmaz
`;

test('MISRA kural metinleri: misra.py biçimi, kategori konumları, bölüm başlıkları, kodlama', () => {
  const set = parseMisraRuleTexts(RULES);
  assert.equal(set.appendixA, true);
  assert.deepEqual([...set.rules.keys()], ['D4.6', '1.1', '1.2', '10.4', '17.3', '15.5']);
  assert.equal(set.rules.get('1.1')!.text, "The program shall contain no violations of the standard C syntax and constraints, and shall not exceed the implementation's translation limits");
  assert.equal(set.rules.get('1.2')!.category, 'Advisory', 'kategori sonraki satırda');
  assert.equal(set.rules.get('1.2')!.text, 'Language extensions should not be used', 'bölüm başlığı metne eklenmez');
  assert.equal(set.rules.get('10.4')!.category, 'Required', 'kategori satır sonunda');
  assert.equal(set.rules.get('10.4')!.text, 'Both operands shall have the same essential type category');
  assert.equal(set.rules.get('15.5')!.category, null);
  assert.equal(describeRuleSet(set), '5 kural + 1 yönerge (Mandatory 1 · Required 2 · Advisory 2)');
  assert.equal(set.warnings.length, 1);

  // Başlıksız dosya da okunur; Windows-1252 kodlaması
  const latin = Buffer.from('Rule 2.7 Advisory\nThere should be no unused parameters in functions \x96 caf\xe9\n', 'latin1');
  const s2 = parseMisraRuleTexts(decodeRuleTexts(latin));
  assert.equal(s2.appendixA, false);
  assert.equal(s2.rules.get('2.7')!.text, 'There should be no unused parameters in functions – café');
  assert.equal(parseMisraRuleTexts('hiçbir şey').warnings[0]!.startsWith('Hiç kural bulunamadı'), true);
});

test('MISRA bulguları: kural metni, kategoriye göre önem, özet', () => {
  assert.equal(misraRuleId('misra-c2012-10.4'), '10.4');
  assert.equal(misraRuleId('misra-c2012-dir-4.6'), 'D4.6');
  assert.equal(misraRuleId('misra-c2012-D4.1'), 'D4.1');
  assert.equal(misraRuleId('cert-err33-c'), null);
  const set = parseMisraRuleTexts(RULES);
  const d = (code: string): Diagnostic => ({ file: 'src/a.c', line: 1, col: 1, severity: 'not', message: 'misra violation (use --rule-texts=<file> to get proper output)', code, tool: 'cppcheck' });
  const out = annotateMisra([d('misra-c2012-10.4'), d('misra-c2012-17.3'), d('misra-c2012-1.2'), d('misra-c2012-2.7'), d('misra-c2012-10.4'), { ...d('nullPointer'), severity: 'hata', message: 'Null pointer dereference' }], set);
  assert.deepEqual(out.map((x) => x.severity), ['uyari', 'hata', 'not', 'not', 'uyari', 'hata']);
  assert.equal(out[0]!.message, 'Rule 10.4 (Required): Both operands shall have the same essential type category');
  assert.equal(out[3]!.message, 'MISRA C:2012 Rule 2.7 ihlali (kural metni dosyasında yok)');
  assert.equal(out[5]!.message, 'Null pointer dereference', 'MISRA dışı bulguya dokunulmaz');
  assert.equal(misraSummary(out, set), 'MISRA: 5 ihlal, 4 kural · Mandatory 1 · Required 2 · Advisory 1 · kategorisiz 1; en sık: 10.4×2, 17.3×1, 1.2×1, 2.7×1');
  assert.equal(annotateMisra([d('misra-c2012-15.5')], null)[0]!.message, 'MISRA C:2012 Rule 15.5 ihlali');
  assert.equal(misraSummary([d('nullPointer')], set), null);
});

test('YONGA.md: simülasyon ve MISRA anahtarları', () => {
  const c = parseCommands('## Komutlar\n- sim: qemu-system-arm -M mps2-an386 -kernel {elf}\n- qemu-machine: netduinoplus2\n- renode-script: sim/kart.resc\n- misra: D:/std/misra.txt\n- sapmalar: docs/sapma.txt\n- misra-sapmalar: (boş)\n');
  assert.deepEqual(c, {
    simulasyon: 'qemu-system-arm -M mps2-an386 -kernel {elf}',
    'qemu-makine': 'netduinoplus2',
    'renode-betik': 'sim/kart.resc',
    'misra-kurallari': 'D:/std/misra.txt',
    'misra-sapmalar': 'docs/sapma.txt',
  });
});
