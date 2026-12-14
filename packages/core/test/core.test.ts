// Çalıştırma:  npm test -w @yonga/core
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { diffLines } from '../src/diff.ts';
import { classifyCommand, decide } from '../src/permissions.ts';
import { decodeText, encodeText } from '../src/text.ts';
import { sanitize, toWire, pruneCandidates, buildLedger, searchEvents, PRUNED_STUB, type HistItem } from '../src/context.ts';
import { Checkpoints } from '../src/checkpoint.ts';
import { PathGuard } from '../src/paths.ts';
import { globToRegExp } from '../src/tools.ts';
import type { AgentEvent } from '@yonga/protocol';

test('diff: ekleme, silme ve değişiklik sayıları', () => {
  const a = 'a\nb\nc\nd\ne\n';
  const b = 'a\nB\nc\nd\ne\nf\n';
  const d = diffLines(a, b);
  assert.equal(d.added, 2);
  assert.equal(d.removed, 1);
  assert.match(d.diff, /^@@ -1,5 \+1,6 @@/);
  assert.ok(d.diff.includes('-b') && d.diff.includes('+B') && d.diff.includes('+f'));
  assert.equal(diffLines(a, a).diff, '');
});

test('diff: yeni dosya ve uzak değişiklikler ayrı bloklar', () => {
  assert.equal(diffLines('', 'x\ny\n').added, 2);
  const lines = Array.from({ length: 40 }, (_, i) => `l${i}`);
  const changed = [...lines];
  changed[2] = 'X';
  changed[35] = 'Y';
  const d = diffLines(lines.join('\n'), changed.join('\n'));
  assert.equal((d.diff.match(/^@@/gm) ?? []).length, 2);
});

test('izin: komut sınıflandırma', () => {
  assert.deepEqual(classifyCommand('git status'), { readonly: true, dangerous: null });
  assert.equal(classifyCommand('git diff | Select-String foo').readonly, true);
  assert.equal(classifyCommand('Get-Content a.txt > b.txt').readonly, false, 'yönlendirme yazma sayılır');
  assert.equal(classifyCommand('Get-ChildItem | ForEach-Object { Remove-Item $_ }').readonly, false);
  assert.equal(classifyCommand('cmake --build build').readonly, false);
  assert.equal(classifyCommand('arm-none-eabi-gcc --version').readonly, true);
  assert.ok(classifyCommand('Remove-Item -Recurse -Force build').dangerous);
  assert.ok(classifyCommand('rm -rf build').dangerous);
  assert.ok(classifyCommand('git push origin main').dangerous);
  assert.ok(classifyCommand('git reset --hard HEAD~1').dangerous);
  assert.ok(classifyCommand('Invoke-WebRequest http://x').dangerous);
  assert.equal(classifyCommand('echo "rm -rf"').readonly, true);
  assert.equal(classifyCommand('echo "rm -rf"').dangerous, null, 'tırnak içindeki metin komut değil');
});

test('izin: tehlikeli komut, dosya adı ve arama metniyle karışmaz', () => {
  const safe = [
    'Get-ChildItem build/crc8.o | Format-Table Name, Length, LastWriteTime',
    'Get-Process | Format-List',
    'clang -c src/format.c -o build/format.o',
    'rg "shutdown" src',
    'Select-String -Pattern kill -Path src/*.c',
    'arm-none-eabi-gcc -c net/ftp.c',
    'cmake --build build --target format_check',
    'git log --grep push',
  ];
  for (const c of safe) assert.equal(classifyCommand(c).dangerous, null, c);
  const bad: [string, RegExp][] = [
    ['format C: /q', /biçimlendirme/],
    ['cmd /c format D: /q', /biçimlendirme/],
    ['powershell -NoProfile -Command "Stop-Process -Id 42"', /süreç/],
    ['Get-Process node | Stop-Process', /süreç/],
    ['& "C:\\Windows\\System32\\shutdown.exe" /s /t 0', /kapatma/],
    ['cmake --build build && taskkill /im fw.exe /f', /süreç/],
    ['curl http://ornek', /ağ/],
    ['git -C ../depo push origin main', /uzak depo/],
    ['Get-ChildItem | ForEach-Object { Stop-Process -Id $_.Id }', /süreç/],
    ['bash -c "rm -rf build"', /silme/],
    ['powershell -enc SQBFAFgA', /dinamik/],
    ['del /s /q build', /silme/],
  ];
  for (const [c, why] of bad) assert.match(classifyCommand(c).dangerous ?? '(yok)', why, c);
});

test('izin: mod kararları', () => {
  const g = { files: new Set<string>(), commands: new Set<string>() };
  const build = { kind: 'komut' as const, command: 'make', cls: classifyCommand('make') };
  const danger = { kind: 'komut' as const, command: 'rm -rf x', cls: classifyCommand('rm -rf x') };
  const file = { kind: 'dosya' as const, path: 'src/a.c' };
  assert.equal(decide('sor', file, g), 'sor');
  assert.equal(decide('otomatik', file, g), 'izin');
  assert.equal(decide('plan', file, g), 'red');
  assert.equal(decide('otomatik', build, g), 'izin');
  assert.equal(decide('otomatik', danger, g), 'sor', 'tehlikeli komut otomatik modda da sorulur');
  assert.equal(decide('plan', danger, g), 'red');
  g.files.add('src/a.c');
  g.commands.add('make');
  assert.equal(decide('sor', file, g), 'izin');
  assert.equal(decide('sor', build, g), 'izin');
});

test('kodlama: CRLF ve Windows-1254 korunur', () => {
  const src = Buffer.from([0x69, 0x6e, 0x74, 0x20, 0xfe, 0xf0, 0xfd, 0x0d, 0x0a, 0x78, 0x0d, 0x0a]); // "int şğı\r\nx\r\n"
  const tf = decodeText(src)!;
  assert.equal(tf.encoding, 'windows-1254');
  assert.equal(tf.eol, '\r\n');
  assert.equal(tf.text, 'int şğı\nx\n');
  assert.deepEqual(encodeText(tf), src);
  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('a\nb', 'utf8')]);
  assert.deepEqual(encodeText(decodeText(bom)!), bom);
  assert.equal(decodeText(Buffer.from([1, 0, 2, 3])), null, 'ikili');
});

test('bağlam: yanıtsız araç çağrısı onarılır, yetim yanıt atılır', () => {
  const items: HistItem[] = [
    { turn: 1, msg: { role: 'user', content: 'u' } },
    {
      turn: 1,
      msg: {
        role: 'assistant',
        content: '',
        tool_calls: [
          { id: 'a', type: 'function', function: { name: 'read_file', arguments: '{}' } },
          { id: 'b', type: 'function', function: { name: 'read_file', arguments: '{}' } },
        ],
      },
    },
    { turn: 1, msg: { role: 'tool', tool_call_id: 'a', content: 'ok' } },
    { turn: 1, msg: { role: 'tool', tool_call_id: 'zzz', content: 'yetim' } },
    { turn: 2, msg: { role: 'user', content: 'u2' } },
  ];
  const s = sanitize(items).map((h) => h.msg);
  assert.deepEqual(
    s.map((m) => `${m.role}:${m.tool_call_id ?? ''}`),
    ['user:', 'assistant:', 'tool:a', 'tool:b', 'user:'],
  );
});

test('bağlam: kısaltma yalnızca araç çıktılarına dokunur, düşünme yalnızca bu turda gider', () => {
  const big = 'x'.repeat(1000);
  const items: HistItem[] = [
    { turn: 1, msg: { role: 'user', content: 'ilk istek' } },
    { turn: 1, msg: { role: 'assistant', content: 'öneri', reasoning_content: 'eski düşünce', tool_calls: [{ id: 't1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.c"}' } }] } },
    { turn: 1, msg: { role: 'tool', tool_call_id: 't1', content: big } },
    { turn: 2, msg: { role: 'user', content: 'ikinci' } },
    { turn: 2, msg: { role: 'assistant', content: 'cevap', reasoning_content: 'yeni düşünce' } },
  ];
  const ids = pruneCandidates(items, new Set(), 2, 0);
  assert.deepEqual(ids, ['t1']);
  const wire = toWire(items, new Set(ids), 2, true);
  assert.equal(wire[2]!.content, PRUNED_STUB);
  assert.equal(wire[1]!.tool_calls![0]!.function.arguments, '{"path":"a.c"}', 'araç argümanları korunur');
  assert.equal(wire[1]!.reasoning_content, undefined);
  assert.equal(wire[4]!.reasoning_content, 'yeni düşünce');
});

test('bağlam: oturum defteri kullanıcı isteklerini ve değişiklikleri içerir; arama tam dökümde çalışır', () => {
  const events: AgentEvent[] = [
    { t: 'user', turn: 1, text: 'UART sürücüsünü DMA ile yaz', at: '' },
    { t: 'assistant', turn: 1, content: 'İki seçenek öneriyorum: 1) çift tampon 2) halka tampon', reasoning: '', toolCalls: [], backend: null },
    {
      t: 'turn_end',
      summary: {
        turn: 1,
        files: [{ path: 'src/uart.c', kind: 'degisti', added: 10, removed: 2 }],
        commands: [{ command: 'cmake --build build', exitCode: 0, durationMs: 1, timedOut: false }],
        toolCalls: 3,
        denied: 0,
        durationMs: 1,
        stopped: false,
        context: null,
      },
    },
    { t: 'user', turn: 2, text: 'tamam', at: '' },
  ];
  const ledger = buildLedger(events, 2, []);
  assert.match(ledger, /Tur 1: UART sürücüsünü DMA ile yaz/);
  assert.match(ledger, /src\/uart\.c \(degisti, \+10 −2\)/);
  assert.doesNotMatch(ledger, /Tur 2: tamam/);
  const hit = searchEvents(events, 'halka TAMPON', 5);
  assert.match(hit, /Tur 1 · ajan/);
});

test('checkpoint: geri alma ve elle değişiklik çakışması', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'yonga-test-'));
  try {
    writeFileSync(path.join(root, 'a.c'), 'orijinal\n');
    const cp = new Checkpoints(root, '20260101-000000-abcdef');
    cp.before(1, 'a.c');
    writeFileSync(path.join(root, 'a.c'), 'ajan 1\n');
    cp.after(1, 'a.c');
    cp.before(1, 'yeni.h');
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, 'yeni.h'), 'y\n');
    cp.after(1, 'yeni.h');
    cp.before(2, 'a.c');
    writeFileSync(path.join(root, 'a.c'), 'ajan 2\n');
    cp.after(2, 'a.c');

    // Kullanıcı a.c'yi elle değiştirirse çakışma
    writeFileSync(path.join(root, 'a.c'), 'kullanıcı\n');
    let r = cp.undo(1);
    assert.deepEqual(r.conflicts, ['a.c']);
    assert.deepEqual(r.restored, ['yeni.h']);
    assert.equal(existsSync(path.join(root, 'yeni.h')), false);
    r = cp.undo(1, true);
    assert.deepEqual(r.restored, ['a.c']);
    assert.equal(readFileSync(path.join(root, 'a.c'), 'utf8'), 'orijinal\n');
    assert.deepEqual(cp.turns(), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('yol sınırı: dışarı kaçış ve korunan klasörler', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'yonga-test-'));
  try {
    const g = new PathGuard(root);
    assert.equal(g.writeProblem(g.resolve('src/a.c')), null);
    assert.ok(g.writeProblem(g.resolve('../disari.c')));
    assert.ok(g.writeProblem(g.resolve('.git/hooks/pre-commit')));
    assert.ok(g.writeProblem(g.resolve('.yonga/x')));
    if (process.platform === 'win32') {
      assert.ok(g.writeProblem(g.resolve('nul.txt')));
      assert.ok(g.writeProblem(g.resolve('a.c:gizli')));
    }
    assert.equal(g.rel(g.resolve('src/a.c')), 'src/a.c');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('glob → regexp', () => {
  assert.ok(globToRegExp('**/*.{c,h}').test('src/drv/uart.c'));
  assert.ok(globToRegExp('**/*.{c,h}').test('main.h'));
  assert.ok(!globToRegExp('src/*.c').test('src/drv/uart.c'));
});

test('araçlar: doküman araçları yalnızca yetenek varsa; plan modunda yazma yok', async () => {
  const { toolsFor, findTool } = await import('../src/registry.ts');
  const names = (m: 'sor' | 'plan', d: boolean) => toolsFor(m, { docs: d }).map((t) => t.spec.function.name);
  assert.ok(!names('sor', false).includes('read_document'));
  assert.ok(names('sor', true).includes('write_docx') && names('sor', true).includes('search_docs'));
  assert.ok(names('plan', true).includes('read_document') && !names('plan', true).includes('write_docx'));
  assert.equal(findTool('search_docs', 'sor', {}), undefined);
  assert.ok(!names('sor', true).includes('build'), 'C projesi değilse gömülü araçlar yok');
  assert.ok(toolsFor('plan', { cpp: true }).some((t) => t.spec.function.name === 'memory_report'));
  assert.ok(!toolsFor('plan', { cpp: true }).some((t) => t.spec.function.name === 'build'), 'plan modunda derleme yok');
});

test('araçlar: code_nav yalnızca clangd, simulate yalnızca emülatör varsa; simulate plan modunda yok', async () => {
  const { toolsFor } = await import('../src/registry.ts');
  const names = (m: 'sor' | 'plan', caps: Record<string, boolean>) => toolsFor(m, caps).map((t) => t.spec.function.name);
  assert.ok(!names('sor', { cpp: true }).includes('code_nav'));
  assert.ok(!names('sor', { cpp: true }).includes('simulate'));
  assert.ok(names('plan', { cpp: true, clangd: true }).includes('code_nav'), 'kod gezinme salt okunur');
  assert.ok(names('sor', { cpp: true, sim: true }).includes('simulate'));
  assert.ok(!names('plan', { cpp: true, sim: true }).includes('simulate'), 'emülatör süreç çalıştırır');
});

test('simulate: YONGA.md özel emülatör komutu, beklenen çıktı, izin, sonuç ve görünüm', async () => {
  const { simTool } = await import('../src/sim-tool.ts');
  const root = mkdtempSync(path.join(tmpdir(), 'yonga-simtool-'));
  try {
    mkdirSync(path.join(root, 'src'));
    mkdirSync(path.join(root, 'build'));
    writeFileSync(path.join(root, 'src', 'main.c'), 'int main(void) { return 0; }\n');
    writeFileSync(path.join(root, 'build', 'fw.elf'), 'ELF');
    const fake = path.join(root, 'sahte.cjs').split(path.sep).join('/');
    writeFileSync(fake, "console.log('boot ' + require('node:path').basename(process.argv[2]));\nsetTimeout(() => console.log('SELFTEST OK'), 100);\nsetInterval(() => {}, 1000);\n");
    const node = process.execPath.split(path.sep).join('/');
    writeFileSync(path.join(root, 'YONGA.md'), `# Proje\n\n## Komutlar\n\n- elf: build/fw.elf\n- simulasyon: "${node}" "${fake}" {elf}\n`);
    const gated: string[] = [];
    const commands: string[] = [];
    const ctx = {
      guard: new PathGuard(root),
      turn: 1,
      signal: new AbortController().signal,
      checkpoints: new Checkpoints(root, 'sim-test'),
      readState: new Map<string, number>(),
      gate: async (_a: unknown, req: { command?: string }) => {
        gated.push(req.command ?? '');
        return { ok: true as const };
      },
      onCommand: (r: { command: string }) => commands.push(r.command),
      onTodo: () => {},
      searchSession: () => '',
      turnDiff: () => '',
      commandTimeoutSec: 60,
      newFileEol: '\n' as const,
      embedded: { tools: [], changedFiles: () => [] },
      extraPath: [],
    };
    const r = await simTool.run({ expect: 'SELFTEST (OK|FAIL)', timeout_sec: 10 }, ctx as never);
    assert.equal(r.ok, true, r.output);
    assert.match(r.output, /^Simülasyon BAŞARILI · node · build\/fw\.elf · [\d.]+ sn · beklenen çıktı görüldü/);
    assert.match(r.output, /boot fw\.elf/, '{elf} yer tutucusu ELF yoluyla değişir');
    assert.equal(gated.length, 1, 'emülatör komutu izinden geçer');
    assert.equal(commands.length, 1);
    assert.equal(r.display?.kind, 'check');
    assert.equal(r.display?.kind === 'check' && r.display.what, 'simulasyon');

    // Beklenen çıktı gelmezse başarısız
    const r2 = await simTool.run({ expect: 'HIC_GELMEZ', timeout_sec: 1 }, ctx as never);
    assert.equal(r2.ok, false);
    assert.match(r2.output, /Beklenen çıktı 1 sn içinde görülmedi/);
    // Geçersiz düzenli ifade açık bir hata verir
    await assert.rejects(simTool.run({ expect: '(' }, ctx as never), /expect geçerli bir düzenli ifade değil/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
