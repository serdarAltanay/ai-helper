// PowerShell 5.1 uyarlamaları: && / || çevirisi, tırnaklı program yolu, CLIXML hata akışı.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptPowerShell, ClixmlFilter } from '../src/pwsh.ts';
import { runShell } from '../src/tools.ts';

test('&& ve || en üst düzeyde çevrilir; tırnak, parantez ve karışık zincirlere dokunulmaz', () => {
  const a = adaptPowerShell('cd "C:\\a b" && cmake --build build');
  assert.equal(a.command, 'cd "C:\\a b"; if ($?) { cmake --build build } else { if (-not $LASTEXITCODE) { $LASTEXITCODE = 1 } }');
  assert.match(a.notes[0]!, /&& yok/);
  const three = adaptPowerShell('a && b && c');
  assert.match(three.command, /^a; if \(\$\?\) \{ b; if \(\$\?\) \{ c \} else .* \} else .* \}$/);
  assert.equal(adaptPowerShell('a || b').command, 'a; if (-not $?) { b }');
  // ; ile ayrılan ifadeler ayrı ayrı çevrilir.
  assert.match(adaptPowerShell('x; a && b').command, /^x; a; if \(\$\?\) \{ b \}/);
  for (const same of ['echo "a && b"', "echo 'x || y'", 'if ($x) { a && b }', 'a && b || c', 'cmd /c "x" 2>&1', '@"\na && b\n"@', 'a | b', '# a && b']) {
    assert.deepEqual(adaptPowerShell(same), { command: same, notes: [] }, same);
  }
});

test('tırnaklı program yolu & ile çağrılır; tırnaklı düz metin olduğu gibi kalır', () => {
  assert.equal(adaptPowerShell('"C:\\x y\\a.exe" --test').command, '& "C:\\x y\\a.exe" --test');
  assert.equal(adaptPowerShell("cd b; 'D:\\t\\run.cmd'").command, "cd b; & 'D:\\t\\run.cmd'");
  assert.match(adaptPowerShell('cmake --build b && "b\\Debug\\t.exe"').command, /if \(\$\?\) \{ & "b\\Debug\\t\.exe" \}/);
  for (const same of ['"merhaba" | Out-File a.txt', '& "C:\\a.exe"', 'echo "C:\\a.exe"']) assert.equal(adaptPowerShell(same).command, same);
});

test('CLIXML parça parça gelse de düz metne çevrilir, ilerleme kayıtları atılır', () => {
  const xml =
    '#< CLIXML\r\n<Objs Version="1.1.0.1" xmlns="http://schemas.microsoft.com/powershell/2004/04"><Obj S="progress" RefId="0"><TN RefId="0"><T>x</T></TN></Obj></Objs>' +
    '#< CLIXML\r\n<Objs Version="1.1.0.1" xmlns="x"><S S="Error">At line:1 char:6_x000D__x000A_</S><S S="Error">+ cd . &amp;&amp; echo_x000D__x000A_</S></Objs>';
  const f = new ClixmlFilter();
  let out = 'önce\n';
  for (let i = 0; i < xml.length; i += 7) out += f.push(xml.slice(i, i + 7));
  out += f.push('sonra') + f.flush();
  assert.equal(out, 'önce\nAt line:1 char:6\r\n+ cd . && echo\r\nsonra');
});

test('gerçek PowerShell: && çalışır, zincir durunca çıkış kodu başarısız, hata metni okunur', { skip: process.platform !== 'win32' }, async () => {
  const signal = new AbortController().signal;
  const ok = await runShell('cd . && echo merhaba', process.cwd(), 60, signal);
  assert.equal(ok.exitCode, 0, ok.output);
  assert.match(ok.output, /merhaba/);
  assert.ok(ok.adapted?.length);
  const native = await runShell('cmd /c exit 3 && echo olmamali', process.cwd(), 60, signal);
  assert.equal(native.exitCode, 3);
  assert.doesNotMatch(native.output, /^olmamali$/m);
  const cmdlet = await runShell('Remove-Item yok-boyle-bir-dosya-123 && echo olmamali', process.cwd(), 60, signal);
  assert.equal(cmdlet.exitCode, 1);
  assert.doesNotMatch(cmdlet.output, /CLIXML|<Objs|^olmamali$/m);
  assert.match(cmdlet.output, /yok-boyle-bir-dosya-123/);
  const quoted = await runShell('"C:\\Windows\\System32\\cmd.exe" /c echo calisti', process.cwd(), 60, signal);
  assert.equal(quoted.exitCode, 0);
  assert.match(quoted.output, /^calisti/m);
});
