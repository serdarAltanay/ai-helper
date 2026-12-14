// Birim testi çıktılarından özet: CTest, Unity, GoogleTest, CppUTest.
import type { TestReport } from '@yonga/protocol';

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

export function parseTestOutput(output: string): TestReport | null {
  const text = output.replace(ANSI, '').replace(/\r\n/g, '\n');
  const failures: { name: string; message: string }[] = [];
  const addFailure = (name: string, message: string) => {
    if (!failures.some((f) => f.name === name)) failures.push({ name, message: message.trim().slice(0, 400) });
  };

  // Ayrıntılar (çerçeveye özgü başarısız test satırları)
  for (const m of text.matchAll(/^(.+?):(\d+):(\w+):FAIL(?::\s*(.*))?$/gm)) addFailure(m[3]!, `${m[1]}:${m[2]}${m[4] ? ` ${m[4]}` : ''}`); // Unity
  for (const m of text.matchAll(/^(.+?):(\d+): (?:error: )?Failure in (TEST\([^)]*\))\s*\n\s*(.*)$/gm)) addFailure(m[3]!, `${m[1]}:${m[2]} ${m[4]}`); // CppUTest
  // GoogleTest: hata ayrıntısı "[ RUN ] X" ile "[ FAILED ] X (n ms)" arasında
  for (const m of text.matchAll(/^\[ RUN {6}\] (\S+)\n([\s\S]*?)^\[ {2}FAILED {2}\] \1(?: \(\d+ ms\))?$/gm)) {
    const detail = m[2]!.split('\n').filter((l) => l.trim()).slice(0, 4).join(' ');
    addFailure(m[1]!, detail);
  }

  // CTest özeti (en güvenilir sayılar)
  const ctest = /(\d+)% tests passed, (\d+) tests? failed out of (\d+)/.exec(text);
  if (ctest) {
    const total = Number(ctest[3]);
    const failed = Number(ctest[2]);
    const list = /The following tests FAILED:\n([\s\S]*?)(?:\n\S|\n*$)/.exec(text);
    let skipped = 0;
    if (list) {
      for (const m of list[1]!.matchAll(/^\s*\d+\s+-\s+(\S+)\s+\(([^)]+)\)/gm)) {
        if (/Not Run|Disabled|Skipped/i.test(m[2]!)) skipped++;
        else if (!failures.some((f) => f.name === m[1] || f.name.includes(m[1]!))) addFailure(m[1]!, m[2]!);
      }
    }
    const notRun = /(\d+) tests? (?:not run|skipped|disabled)/i.exec(text);
    if (notRun && !skipped) skipped = Number(notRun[1]);
    return { framework: 'ctest', total, failed: Math.max(0, failed - skipped), skipped, passed: total - failed, failures };
  }
  if (/No tests were found/i.test(text)) return { framework: 'ctest', total: 0, passed: 0, failed: 0, skipped: 0, failures };

  const unity = /^(\d+) Tests (\d+) Failures (\d+) Ignored/m.exec(text);
  if (unity) {
    const total = Number(unity[1]);
    const failed = Number(unity[2]);
    const skipped = Number(unity[3]);
    return { framework: 'unity', total, failed, skipped, passed: total - failed - skipped, failures };
  }

  const gtestRan = /^\[=+\] (\d+) tests? from .* ran/m.exec(text);
  if (gtestRan) {
    const total = Number(gtestRan[1]);
    const passed = Number(/^\[ {2}PASSED {2}\] (\d+) tests?/m.exec(text)?.[1] ?? 0);
    const skipped = Number(/^\[ {2}SKIPPED \] (\d+) tests?/m.exec(text)?.[1] ?? 0);
    const failed = Number(/^\[ {2}FAILED {2}\] (\d+) tests?, listed below/m.exec(text)?.[1] ?? 0);
    for (const m of text.matchAll(/^\[ {2}FAILED {2}\] (\S+?)(?:, where .*)?$/gm)) if (!/^\d+$/.test(m[1]!)) addFailure(m[1]!, '');
    return { framework: 'googletest', total, failed, skipped, passed, failures };
  }

  const cppOk = /^OK \((\d+) tests, (\d+) ran, \d+ checks, (\d+) ignored/m.exec(text);
  if (cppOk) return { framework: 'cpputest', total: Number(cppOk[1]), passed: Number(cppOk[2]), failed: 0, skipped: Number(cppOk[3]), failures };
  const cppErr = /^Errors \((\d+) failures, (\d+) tests, (\d+) ran, \d+ checks, (\d+) ignored/m.exec(text);
  if (cppErr) {
    const failed = Number(cppErr[1]);
    return { framework: 'cpputest', total: Number(cppErr[2]), failed, skipped: Number(cppErr[4]), passed: Number(cppErr[3]) - failed, failures };
  }
  return null;
}
