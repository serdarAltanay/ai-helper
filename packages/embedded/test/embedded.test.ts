import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  buildMemoryReport,
  detectProject,
  draftYongaMd,
  formatDiagnostics,
  inferCommands,
  parseCommands,
  parseDiagnostics,
  parseElf,
  parseLinkerMemory,
  parseTestOutput,
  pickLinkerScript,
  usageSnapshot,
} from '../src/index.ts';

const ROOT = process.platform === 'win32' ? 'C:\\proj' : '/proj';

test('tanılama: GCC/Clang/clang-tidy/MSVC/ld/lld/CMake/make/cppcheck çıktıları', () => {
  const abs = process.platform === 'win32' ? 'C:\\proj\\src\\uart.c' : '/proj/src/uart.c';
  const out = [
    'In file included from src/main.c:3:',
    "src/uart.c:42:5: error: 'USART2' undeclared (first use in this function)",
    'src/uart.c:42:5: note: each undeclared identifier is reported only once for each function it appears in',
    "src/uart.c:10:13: warning: unused variable 'x' [-Wunused-variable]",
    '   10 |     int x;',
    '      |         ^',
    "src/uart.c:10:13: warning: unused variable 'x' [-Wunused-variable]",
    `${abs}:20:5: warning: Value stored to 'tmp' is never read [clang-analyzer-deadcode.DeadStores]`,
    "src/main.c(12,5): error C2065: 'x': undeclared identifier",
    'main.obj : error LNK2019: unresolved external symbol foo referenced in function main',
    '/opt/arm/bin/ld: CMakeFiles/fw.dir/src/main.c.obj: in function `main\':',
    "main.c:(.text.main+0xa): undefined reference to `uart_init'",
    "/opt/arm/bin/../lib/gcc/arm-none-eabi/13.3.1/../../../../arm-none-eabi/bin/ld: region `RAM' overflowed by 1234 bytes",
    'collect2: error: ld returned 1 exit status',
    'ld.lld: error: undefined symbol: spi_send',
    '>>> referenced by spi.c:33 (src/spi.c:33)',
    'CMake Error at CMakeLists.txt:12 (add_executable):',
    '  Cannot find source file:',
    '',
    '    src/missing.c',
    '',
    "make: *** No rule to make target 'x.o', needed by 'fw.elf'.  Stop.",
    'make[2]: *** [CMakeFiles/fw.dir/build.make:76: x.o] Error 1',
    'src/dma.c:7:3: style: Variable \'n\' is reassigned a value before the old one has been used. [redundantAssignment]',
    'src/dma.c:9:1: style: misra violation (use --rule-texts=<file> to get proper output) [misra-c2012-15.5]',
    "clang: error: unknown argument: '-specs=nano.specs'",
    '1 warning and 1 error generated.',
  ].join('\n');
  const ds = parseDiagnostics(out, { root: ROOT });
  const find = (re: RegExp) => ds.find((d) => re.test(d.message));

  const undeclared = find(/USART2/)!;
  assert.deepEqual([undeclared.file, undeclared.line, undeclared.col, undeclared.severity], ['src/uart.c', 42, 5, 'hata']);
  assert.equal(undeclared.notes?.length, 1, 'not satırı önceki bulguya eklenir');
  assert.equal(ds.filter((d) => /unused variable/.test(d.message)).length, 1, 'tekrar eden bulgu bir kez');
  assert.equal(find(/unused variable/)!.code, '-Wunused-variable');

  const tidy = find(/never read/)!;
  assert.equal(tidy.tool, 'clang-tidy');
  assert.equal(tidy.file, 'src/uart.c', 'proje içi mutlak yol göreli yazılır');

  assert.equal(find(/undeclared identifier/)!.code, 'C2065');
  assert.equal(find(/unresolved external/)!.code, 'LNK2019');
  assert.equal(find(/undefined reference to 'uart_init'/)!.code, 'tanimsiz-sembol');
  assert.equal(find(/overflowed by 1234/)!.code, 'bolge-tasmasi');
  assert.ok(!ds.some((d) => /ld returned/.test(d.message)));
  const lld = find(/undefined symbol: spi_send/)!;
  assert.deepEqual([lld.file, lld.line], ['src/spi.c', 33]);
  const cm = find(/Cannot find source file/)!;
  assert.deepEqual([cm.file, cm.line, cm.tool], ['CMakeLists.txt', 12, 'cmake']);
  assert.match(cm.message, /src\/missing\.c/);
  assert.ok(find(/No rule to make target/));
  assert.ok(!ds.some((d) => /Error 1$/.test(d.message)), 'make alt komut özeti atlanır');
  assert.equal(find(/reassigned/)!.code, 'redundantAssignment');
  assert.equal(find(/misra violation/)!.code, 'misra-c2012-15.5');
  assert.equal(find(/unknown argument/)!.tool, 'clang');

  const text = formatDiagnostics(ds, 3);
  assert.match(text.split('\n')[0]!, /HATA/, 'önce hatalar');
  assert.match(text, /… ve \d+ bulgu daha/);
});

test('test çıktıları: CTest, Unity, GoogleTest, CppUTest', () => {
  const ctest = parseTestOutput(
    [
      'Test project C:/proj/build-host',
      '    Start 1: ringbuf',
      '1/3 Test #1: ringbuf ..........   Passed    0.01 sec',
      '2/3 Test #2: crc ..............***Failed    0.02 sec',
      'test_crc.c:14:test_crc16:FAIL: Expected 0x29B1 Was 0x0000',
      '3/3 Test #3: slow .............***Not Run (Disabled)',
      '',
      '67% tests passed, 2 tests failed out of 3',
      '',
      'The following tests FAILED:',
      '\t  2 - crc (Failed)',
      '\t  3 - slow (Not Run (Disabled))',
      'Errors while running CTest',
    ].join('\n'),
  )!;
  assert.deepEqual([ctest.framework, ctest.total, ctest.passed, ctest.failed, ctest.skipped], ['ctest', 3, 1, 1, 1]);
  assert.equal(ctest.failures[0]!.name, 'test_crc16');

  const unity = parseTestOutput('test_a.c:5:test_x:PASS\ntest_a.c:9:test_y:FAIL: Expected 1 Was 2\n-----------------------\n2 Tests 1 Failures 0 Ignored\nFAIL')!;
  assert.deepEqual([unity.framework, unity.total, unity.failed, unity.failures[0]!.name], ['unity', 2, 1, 'test_y']);

  const gtest = parseTestOutput(
    [
      '[ RUN      ] Crc.Known',
      'crc_test.cpp:12: Failure',
      'Expected equality of these values:',
      '[  FAILED  ] Crc.Known (0 ms)',
      '[==========] 4 tests from 2 test suites ran. (1 ms total)',
      '[  PASSED  ] 3 tests.',
      '[  FAILED  ] 1 test, listed below:',
      '[  FAILED  ] Crc.Known',
    ].join('\n'),
  )!;
  assert.deepEqual([gtest.total, gtest.passed, gtest.failed], [4, 3, 1]);
  assert.match(gtest.failures[0]!.message, /crc_test\.cpp:12/);

  const cpputest = parseTestOutput('Errors (1 failures, 5 tests, 5 ran, 12 checks, 0 ignored, 0 filtered out, 3 ms)')!;
  assert.deepEqual([cpputest.framework, cpputest.failed, cpputest.passed], ['cpputest', 1, 4]);
  assert.equal(parseTestOutput('derleme bitti'), null);
});

test('linker script: MEMORY bölgeleri, ifadeler ve semboller', () => {
  const regions = parseLinkerMemory(`
    /* STM32F407 */
    _Min_Stack_Size = 0x400;
    __FLASH_SIZE = 1024K;
    MEMORY
    {
      CCMRAM    (xrw)    : ORIGIN = 0x10000000,   LENGTH = 64K
      RAM       (xrw)    : ORIGIN = 0x20000000,   LENGTH = 128K   // ana RAM
      FLASH     (rx)     : ORIGIN = 0x8000000,    LENGTH = __FLASH_SIZE - 16K
      BKPSRAM   (rw)     : org = 0x40024000, len = 4K
      BOZUK     (rw)     : ORIGIN = 0x0, LENGTH = BILINMEYEN
    }`);
  assert.deepEqual(
    regions.map((r) => [r.name, r.origin, r.length]),
    [
      ['CCMRAM', 0x10000000, 65536],
      ['RAM', 0x20000000, 131072],
      ['FLASH', 0x8000000, 1024 * 1024 - 16 * 1024],
      ['BKPSRAM', 0x40024000, 4096],
    ],
  );
});

/** En küçük geçerli ELF32 (ARM, LE): bölüm başlıkları, iki LOAD segmenti ve sembol tablosu. */
function makeElf(): Buffer {
  const shstr = Buffer.from('\0.isr_vector\0.text\0.data\0.bss\0.symtab\0.strtab\0.shstrtab\0', 'latin1');
  const nameOff = (n: string) => shstr.indexOf(`${n}\0`);
  const strtab = Buffer.from('\0main\0Reset_Handler\0big_buffer\0table\0', 'latin1');
  const sOff = (n: string) => strtab.indexOf(`${n}\0`);
  const sym = (name: number, value: number, size: number, type: number, shndx: number) => {
    const b = Buffer.alloc(16);
    b.writeUInt32LE(name, 0);
    b.writeUInt32LE(value, 4);
    b.writeUInt32LE(size, 8);
    b[12] = (1 << 4) | type;
    b.writeUInt16LE(shndx, 14);
    return b;
  };
  const symtab = Buffer.concat([
    Buffer.alloc(16),
    sym(sOff('main'), 0x08000201, 0x200, 2, 2),
    sym(sOff('Reset_Handler'), 0x08000201, 0x200, 2, 2), // takma ad
    sym(sOff('big_buffer'), 0x20000100, 0x400, 1, 4),
    sym(sOff('table'), 0x20000000, 0x100, 1, 3),
  ]);
  const ehdr = 52;
  const phOff = ehdr;
  const phnum = 2;
  const dataOff = phOff + phnum * 32;
  const symOff = dataOff;
  const strOff = symOff + symtab.length;
  const shstrOff = strOff + strtab.length;
  const shOff = shstrOff + shstr.length;
  const shnum = 8;
  const buf = Buffer.alloc(shOff + shnum * 40);
  buf.writeUInt32BE(0x7f454c46, 0);
  buf[4] = 1; // 32 bit
  buf[5] = 1; // LE
  buf[6] = 1;
  buf.writeUInt16LE(2, 16);
  buf.writeUInt16LE(40, 18); // ARM
  buf.writeUInt32LE(phOff, 28);
  buf.writeUInt32LE(shOff, 32);
  buf.writeUInt16LE(ehdr, 40);
  buf.writeUInt16LE(32, 42);
  buf.writeUInt16LE(phnum, 44);
  buf.writeUInt16LE(40, 46);
  buf.writeUInt16LE(shnum, 48);
  buf.writeUInt16LE(7, 50);
  const ph = (i: number, vaddr: number, paddr: number, filesz: number, memsz: number, flags: number) => {
    const o = phOff + i * 32;
    buf.writeUInt32LE(1, o);
    buf.writeUInt32LE(vaddr, o + 8);
    buf.writeUInt32LE(paddr, o + 12);
    buf.writeUInt32LE(filesz, o + 16);
    buf.writeUInt32LE(memsz, o + 20);
    buf.writeUInt32LE(flags, o + 24);
  };
  ph(0, 0x08000000, 0x08000000, 0x1188, 0x1188, 5); // R+X: .isr_vector + .text
  ph(1, 0x20000000, 0x08001188, 0x100, 0x500, 6); // RW: .data (FLASH'tan kopyalanır) + .bss
  symtab.copy(buf, symOff);
  strtab.copy(buf, strOff);
  shstr.copy(buf, shstrOff);
  const sh = (i: number, name: number, type: number, flags: number, addr: number, off: number, size: number, link = 0, entsize = 0) => {
    const o = shOff + i * 40;
    buf.writeUInt32LE(name, o);
    buf.writeUInt32LE(type, o + 4);
    buf.writeUInt32LE(flags, o + 8);
    buf.writeUInt32LE(addr, o + 12);
    buf.writeUInt32LE(off, o + 16);
    buf.writeUInt32LE(size, o + 20);
    buf.writeUInt32LE(link, o + 24);
    buf.writeUInt32LE(entsize, o + 36);
  };
  sh(1, nameOff('.isr_vector'), 1, 2, 0x08000000, 0, 0x188);
  sh(2, nameOff('.text'), 1, 6, 0x08000188, 0, 0x1000);
  sh(3, nameOff('.data'), 1, 3, 0x20000000, 0, 0x100);
  sh(4, nameOff('.bss'), 8, 3, 0x20000100, 0, 0x400);
  sh(5, nameOff('.symtab'), 2, 0, 0, symOff, symtab.length, 6, 16);
  sh(6, nameOff('.strtab'), 3, 0, 0, strOff, strtab.length);
  sh(7, nameOff('.shstrtab'), 3, 0, 0, shstrOff, shstr.length);
  return buf;
}

test('ELF + linker script: .data hem FLASH hem RAM sayılır, .bss yalnız RAM; fark ve semboller', () => {
  const elf = parseElf(makeElf());
  assert.equal(elf.machine, 'ARM');
  const regions = parseLinkerMemory('MEMORY { FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 64K\n RAM (rwx) : ORIGIN = 0x20000000, LENGTH = 8K\n }');
  const r1 = buildMemoryReport(elf, 'build/fw.elf', regions, 'fw.ld', null);
  const flash = r1.regions.find((r) => r.name === 'FLASH')!;
  const ram = r1.regions.find((r) => r.name === 'RAM')!;
  assert.equal(flash.used, 0x1188 + 0x100);
  assert.equal(ram.used, 0x500);
  assert.equal(flash.delta, null);
  assert.deepEqual(
    r1.sections.map((s) => [s.name, s.region, s.nobits]),
    [
      ['.isr_vector', 'FLASH', false],
      ['.text', 'FLASH', false],
      ['.data', 'RAM', false],
      ['.bss', 'RAM', true],
    ],
  );
  assert.deepEqual(
    r1.top.map((s) => [s.name, s.kind]),
    [
      ['big_buffer', 'veri'],
      ['main', 'kod'],
      ['table', 'veri'],
    ],
    'takma ad (Reset_Handler) bir kez',
  );
  const r2 = buildMemoryReport(elf, 'build/fw.elf', regions, 'fw.ld', { ...usageSnapshot(r1), regions: { FLASH: flash.used - 100, RAM: ram.used + 8 } });
  assert.equal(r2.regions.find((r) => r.name === 'FLASH')!.delta, 100);
  assert.equal(r2.regions.find((r) => r.name === 'RAM')!.delta, -8);
  const r3 = buildMemoryReport(elf, 'build/fw.elf', [], null, null);
  assert.deepEqual([r3.totals.image, r3.totals.ram], [0x1188 + 0x100, 0x500]);
});

test('YONGA.md komutları, proje tanıma, çıkarım ve taslak', () => {
  const cmds = parseCommands(
    [
      '# Notlar',
      '- derleme: yanlış bölüm',
      '## Komutlar',
      '- Derleme: `cmake --build build --target fw`',
      '- test: (boş)',
      '- Statik analiz: cppcheck --enable=warning src',
      '- ELF: build/fw.elf',
      '- bilinmeyen: x',
      '```',
      '- test: kod bloğu içi sayılmaz',
      '```',
      '## Kurallar',
      '- test: başka bölüm',
    ].join('\n'),
  );
  assert.deepEqual(cmds, { derleme: 'cmake --build build --target fw', analiz: 'cppcheck --enable=warning src', elf: 'build/fw.elf' });

  const dir = mkdtempSync(path.join(tmpdir(), 'yonga-proje-'));
  try {
    const w = (rel: string, text = '') => {
      mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      writeFileSync(path.join(dir, rel), text);
    };
    w('CMakeLists.txt', 'project(fw C ASM)\nadd_executable(fw.elf Core/Src/main.c)\ntarget_link_options(fw.elf PRIVATE -TSTM32F407VGTX_FLASH.ld)\nenable_testing()\n');
    w('fw.ioc', 'Mcu.Family=STM32F4\nMcu.UserName=STM32F407VGTx\n');
    w('Core/Src/main.c', 'int main(void){for(;;);}');
    w('Core/Inc/FreeRTOSConfig.h');
    w('Drivers/STM32F4xx_HAL_Driver/Inc/stm32f4xx_hal.h');
    w('STM32F407VGTX_FLASH.ld', 'MEMORY { FLASH (rx) : ORIGIN = 0x8000000, LENGTH = 1024K }');
    w('STM32F407VGTX_RAM.ld');
    w('build/CMakeCache.txt', 'CMAKE_C_COMPILER:FILEPATH=C:/ST/bin/arm-none-eabi-gcc.exe\n');
    w('build/compile_commands.json', '[{"directory":"x","command":"arm-none-eabi-gcc -DSTM32F407xx -mcpu=cortex-m4 -c a.c","file":"a.c"}]');
    w('build/fw.elf', 'x');
    w('build/build.ninja', 'LINK_FLAGS = -TC:/proj/STM32F407VGTX_FLASH.ld');
    const p = detectProject(dir);
    assert.deepEqual(p.buildSystems, ['cmake', 'cubemx']);
    assert.deepEqual(p.buildDirs, ['build']);
    assert.equal(p.compiler, 'arm-none-eabi-gcc');
    assert.equal(p.mcu, 'STM32F407VGTx');
    assert.equal(p.cpu, 'cortex-m4');
    assert.equal(p.rtos, 'FreeRTOS');
    assert.equal(p.sdk, 'STM32 HAL/LL (CubeMX)');
    assert.equal(p.elf, 'build/fw.elf');
    assert.equal(p.compileCommands, 'build/compile_commands.json');
    assert.equal(pickLinkerScript(p), 'STM32F407VGTX_FLASH.ld');
    assert.equal(p.hasTests, true);
    assert.equal(p.files.c, 1);

    const inf = inferCommands(p, [{ id: 'ninja', path: 'ninja', version: null, source: 'PATH' }]);
    assert.equal(inf.derleme, 'cmake --build build');
    const md = draftYongaMd(p, []);
    assert.match(md, /- MCU: STM32F407VGTx \(tahmin\)/);
    assert.match(md, /USER CODE BEGIN/);
    assert.match(md, /FromISR/);
    assert.equal(parseCommands(md).derleme, 'cmake --build build', 'taslak komutları geri okunur');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('standart kütüphane başlığı: bulunamaması derleyici kurulumunun eksikliği', async () => {
  const { isStdHeader, missingInclude } = await import('../src/index.ts');
  for (const h of ['vector', 'stdio.h', 'cstdint', 'windows.h', 'Windows.h']) assert.ok(isStdHeader(h), h);
  for (const h of ['stm32f4xx_hal.h', 'UeiDaq.h', 'ring_buffer.h', 'sys/vector']) assert.ok(!isStdHeader(h), h);
  assert.equal(missingInclude("a.cpp:1:10: fatal error: 'vector' file not found"), 'vector');
});
