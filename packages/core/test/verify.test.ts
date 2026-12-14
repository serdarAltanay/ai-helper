// Tur doğrulaması: yazılan C/C++ dosyasının anında derleyici denetimi, derlenmeden biten tura uyarı, tur özeti;
// doküman aramasında ilgisiz sonuçların ayrılması.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AgentEvent, RagSearchResult } from '@yonga/protocol';
import { detectProject, discoverTools, isBuildCommand, missingInclude, quickCheck, toolPath } from '@yonga/embedded';
import { AgentSession, DEFAULT_AGENT_CONFIG } from '../src/session.ts';
import { checkNote, isCodePath, nudgeText, TurnVerify } from '../src/verify.ts';
import { NO_RELEVANT_DOCS, splitWeakHits } from '../src/tools.ts';

test('derleme komutu tanıma, kod dosyası tanıma, eksik başlık', () => {
  for (const c of ['cmake --build build', 'cmake -S . -B build -G Ninja && cmake --build build', 'ninja -C build', 'make -j8', 'mingw32-make', 'clang++ -std=c++17 -c a.cpp', '"C:/x/clang.exe" -fsyntax-only a.c', 'g++ main.cpp -o app', 'msbuild app.sln', 'cl /c a.cpp', 'arm-none-eabi-gcc -c x.c'])
    assert.ok(isBuildCommand(c), c);
  for (const c of ['cmake -B build', 'git clone x', 'ls build', 'cat Makefile', 'type CMakeLists.txt'])
    assert.ok(!isBuildCommand(c), c);
  for (const f of ['src/a.cpp', 'inc/b.h', 'x.hpp', 'CMakeLists.txt', 'cmake/toolchain.cmake', 'Makefile']) assert.ok(isCodePath(f), f);
  for (const f of ['README.md', 'a.py', 'docs/x.txt']) assert.ok(!isCodePath(f), f);
  assert.equal(missingInclude("a.cpp:1:10: fatal error: 'UeiDaq.h' file not found"), 'UeiDaq.h');
  assert.equal(missingInclude('a.c:1:10: fatal error: stm32f4xx.h: No such file or directory'), 'stm32f4xx.h');
});

test('TurnVerify: değişiklik, denetim, derleme sırası ve durum', () => {
  const v = new TurnVerify();
  assert.equal(v.status(), undefined, 'kod değişmediyse durum yok');
  v.codeChanged();
  v.checked('a.cpp', 3);
  assert.ok(v.pending());
  assert.deepEqual(v.status(), { durum: 'hatali', hatalar: { 'a.cpp': 3 } });
  assert.match(nudgeText(v, 'build aracıyla derle'), /a\.cpp \(3 hata\) ve son değişiklikten sonra başarılı bir derleme yok.*build aracıyla derle.*DERLENMEDİ/s);
  v.checked('a.cpp', 0);
  assert.deepEqual(v.status(), { durum: 'derlenmedi' });
  v.commands([{ command: 'cmake --build build', exitCode: 2, durationMs: 1, timedOut: false }]);
  assert.ok(v.pending(), 'başarısız derleme sayılmaz');
  v.commands([{ command: 'cmake -B build', exitCode: 0, durationMs: 1, timedOut: false }]);
  assert.ok(v.pending(), 'yalnızca yapılandırma derleme sayılmaz');
  v.commands([{ command: 'cmake --build build', exitCode: 0, durationMs: 1, timedOut: false }]);
  assert.equal(v.pending(), false);
  assert.deepEqual(v.status(), { durum: 'derlendi' });
  v.codeChanged();
  assert.deepEqual(v.status(), { durum: 'derlenmedi' }, 'derlemeden sonraki değişiklik yeniden doğrulama ister');
});

test('anında denetim notu', () => {
  const base = { compiler: 'clang', flags: 'tahmin' as const, warnings: 0, timedOut: false, missingHeader: null, toolchainMissing: false };
  const err = { file: 'a.cpp', line: 3, col: 5, severity: 'hata' as const, message: "use of undeclared identifier 'x'", code: null, tool: 'clang' };
  assert.match(checkNote({ ...base, diagnostics: [err], errors: 1 }), /Derleyici denetimi \(clang -fsyntax-only, tahmini include yolları\): 1 hata\. Hemen düzelt:\n.*a\.cpp:3/s);
  assert.match(checkNote({ ...base, diagnostics: [], errors: 0 }), /hata yok\.$/);
  const miss = checkNote({ ...base, diagnostics: [{ ...err, message: "'UeiDaq.h' file not found" }], errors: 1, missingHeader: 'UeiDaq.h' });
  assert.match(miss, /`UeiDaq\.h` bulunamadığı için.*uydurma, kullanıcıdan SDK başlıklarını iste/s);
  // Standart kütüphane yoksa (MSVC/Windows SDK'sız bilgisayar) kod hatası sayılmaz.
  const std = checkNote({ ...base, diagnostics: [{ ...err, message: "'vector' file not found" }], errors: 1, missingHeader: 'vector', toolchainMissing: true });
  assert.match(std, /Derleyici denetimi yapılamadı: clang .*<vector>.*senin kodunun hatası değil.*DERLENMEDİ/s);
  assert.doesNotMatch(std, /Hemen düzelt/);
});

test('doküman araması: yeniden sıralama puanı düşük parçalar ilgisiz sayılır', () => {
  const hit = (score: number, via: ('kelime' | 'vektor')[] = ['vektor']) => ({ chunkId: 1, collectionId: 'c', documentId: 1, documentName: 'd', heading: '', pageFrom: null, pageTo: null, text: 't', score, via });
  const res = (hits: RagSearchResult['hits'], rerank: boolean): RagSearchResult => ({ hits, modes: { keyword: true, vector: true, rerank }, notes: [], tookMs: 1 });
  let r = splitWeakHits(res([hit(0.0036), hit(0.0027)], true));
  assert.deepEqual([r.hits.length, r.weak.length, r.caution], [0, 2, false]);
  r = splitWeakHits(res([hit(0.99, ['kelime', 'vektor']), hit(0.0015)], true));
  assert.deepEqual([r.hits.length, r.weak.length], [1, 1]);
  r = splitWeakHits(res([hit(0.03), hit(0.02)], false));
  assert.deepEqual([r.hits.length, r.weak.length, r.caution], [2, 0, true], 'yeniden sıralama yoksa elenmez, uyarılır');
  r = splitWeakHits(res([hit(0.03, ['kelime'])], false));
  assert.equal(r.caution, false);
  assert.match(NO_RELEVANT_DOCS, /uydurma/);
});

// ---------------------------------------------------------------- oturum: sahte model + gerçek derleyici

interface Req {
  url: string;
  body: Record<string, unknown>;
}

async function fakeModel(replies: unknown[][]): Promise<{ url: string; reqs: Req[]; close: () => Promise<void> }> {
  const reqs: Req[] = [];
  let n = 0;
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      if (req.url === '/v1/models') {
        res.writeHead(404);
        res.end();
        return;
      }
      reqs.push({ url: req.url ?? '', body: raw ? JSON.parse(raw) : {} });
      const chunks = replies[Math.min(n++, replies.length - 1)]!;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}`, reqs, close: () => new Promise((r) => server.close(() => r())) };
}

const chunk = (delta: Record<string, unknown>, finish: string | null = null) => ({ choices: [{ index: 0, delta, finish_reason: finish }] });
const say = (t: string) => [chunk({ content: t }), chunk({}, 'stop')];
const call = (id: string, name: string, args: Record<string, unknown>) => [
  chunk({ tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }),
  chunk({}, 'tool_calls'),
];

const compiler = async () => {
  const tools = await discoverTools({});
  return toolPath(tools, 'clang') ?? toolPath(tools, 'gcc');
};

function session(root: string, server: string) {
  const events: AgentEvent[] = [];
  const s = AgentSession.create(root, 'otomatik', { ...DEFAULT_AGENT_CONFIG, server, retryWindowSec: 10 }, { emit: (e) => events.push(e), askPermission: async () => ({ decision: 'evet' }) });
  const summary = () => {
    const t = [...events].reverse().find((e) => e.t === 'turn_end');
    return t && t.t === 'turn_end' ? t.summary : null;
  };
  const results = () => events.filter((e): e is Extract<AgentEvent, { t: 'tool_result' }> => e.t === 'tool_result');
  return { s, events, summary, results };
}

test('oturum: hatalı C++ yazılınca derleyici hatası araç sonucuna eklenir; derlemeden biten tura bir kez uyarı', { timeout: 120_000 }, async (t) => {
  if (!(await compiler())) return t.skip('clang/gcc bulunamadı');
  const root = mkdtempSync(path.join(tmpdir(), 'yonga-dogrula-'));
  const srv = await fakeModel([
    call('c1', 'write_file', { path: 'src/a.cpp', content: 'int main() { return tanimsiz_degisken; }\n' }),
    say('Hazır ✅'),
    call('c2', 'write_file', { path: 'src/a.cpp', content: 'int main() { return 0; }\n' }),
    say('Düzelttim ama derlemedim: DERLENMEDİ.'),
  ]);
  try {
    const { s, events, summary, results } = session(root, srv.url);
    await s.send('bir C++ programı yaz');
    const [first, second] = results();
    assert.match(first!.output, /Derleyici denetimi \((clang|gcc) -fsyntax-only.*\): 1 hata\. Hemen düzelt:[\s\S]*src\/a\.cpp:1/);
    assert.match(first!.output, /tanimsiz_degisken/);
    assert.match(first!.output, /Klasör artık bir C\/C\+\+ projesi/);
    assert.match(second!.output, /Derleyici denetimi .*: hata yok\./);
    assert.equal(srv.reqs.length, 4, 'uyarıdan sonra model devam etti, ikinci bitişte yeniden uyarılmadı');
    const nudge = (srv.reqs[2]!.body.messages as { role: string; content: string }[]).at(-1)!;
    assert.equal(nudge.role, 'user');
    assert.match(nudge.content, /Sistem denetimi: .*src\/a\.cpp \(1 hata\) ve son değişiklikten sonra başarılı bir derleme yok/);
    assert.ok(events.some((e) => e.t === 'notice' && /doğrulanmadı/.test(e.text)));
    assert.deepEqual(summary()!.dogrulama, { durum: 'derlenmedi' });
    // Klasör tur içinde C++ projesi oldu: uyarıdan sonraki istekte derleme aracı sunulur.
    const toolNames = (i: number) => ((srv.reqs[i]!.body.tools ?? []) as { function: { name: string } }[]).map((x) => x.function.name);
    assert.ok(!toolNames(0).includes('build'));
    assert.ok(toolNames(1).includes('build'), 'kod yazılır yazılmaz derleme aracı sunulur');
  } finally {
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('oturum: derleme komutu başarılıysa uyarı yok, özet "derlendi"', { timeout: 120_000 }, async (t) => {
  const cc = await compiler();
  if (!cc) return t.skip('clang/gcc bulunamadı');
  const root = mkdtempSync(path.join(tmpdir(), 'yonga-dogrula-'));
  const srv = await fakeModel([
    call('c1', 'write_file', { path: 'a.c', content: 'int main(void) { return 0; }\n' }),
    call('c2', 'run_command', { command: `${path.basename(cc).replace(/\.exe$/i, '')} -fsyntax-only a.c` }),
    say('Derlendi.'),
  ]);
  try {
    const { s, summary, results } = session(root, srv.url);
    await s.send('a.c yaz ve derle');
    assert.ok(results()[1]!.ok, results()[1]!.output);
    assert.equal(srv.reqs.length, 3, 'uyarı yok');
    assert.deepEqual(summary()!.dogrulama, { durum: 'derlendi' });
  } finally {
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('anında denetim: winsock çakışması ipucu, aynı hata ikinci dosyada kısaltılır', () => {
  const ws = { file: 'C:/Program Files (x86)/Windows Kits/10/Include/10.0.26100.0/shared/ws2def.h', line: 246, col: 16, severity: 'hata' as const, message: "redefinition of 'sockaddr'", code: null, tool: 'clang', notes: ['winsock.h:482: previous definition is here'] };
  const r = { compiler: 'clang', flags: 'tahmin' as const, warnings: 0, timedOut: false, missingHeader: null, toolchainMissing: false, diagnostics: [ws, ...Array.from({ length: 9 }, (_, i) => ({ ...ws, line: 448 + i, message: 'expected identifier' }))], errors: 20 };
  const shown = new Set<string>();
  const full = checkNote(r, shown);
  assert.match(full, /20 hata\. Hemen düzelt:/);
  assert.match(full, /<winsock2\.h>.*<windows\.h>'den ÖNCE/);
  assert.match(full, /"başka derleyicide çalışır" diye geçme/);
  const again = checkNote(r, shown);
  assert.match(again, /20 hata; bu turda daha önce gösterilenin aynısı \(.*ws2def\.h:246: redefinition of 'sockaddr'\)/);
  assert.ok(again.length < full.length / 2, 'tekrar kısa');
  assert.match(again, /winsock2\.h/);
});

test('anında denetim: başka klasördeki proje başlıkları bulunur, başlıkta #pragma once uyarısı yok', { timeout: 60_000 }, async (t) => {
  const tools = await discoverTools({});
  if (!toolPath(tools, 'clang') && !toolPath(tools, 'gcc')) return t.skip('clang/gcc bulunamadı');
  const root = mkdtempSync(path.join(tmpdir(), 'yonga-baslik-'));
  try {
    for (const d of ['src', 'tests', 'include/uei']) mkdirSync(path.join(root, d), { recursive: true });
    writeFileSync(path.join(root, 'src/a.h'), '#pragma once\nint topla(int a, int b);\n');
    writeFileSync(path.join(root, 'include/uei/b.h'), '#pragma once\nint carp(int a, int b);\n');
    writeFileSync(path.join(root, 'tests/test_a.cpp'), '#include "a.h"\n#include "uei/b.h"\nint main() { return topla(1, 2) + carp(2, 3); }\n');
    const check = (rel: string) => quickCheck({ root, file: path.join(root, rel), project: detectProject(root), tools });
    const r = await check('tests/test_a.cpp');
    assert.equal(r!.missingHeader, null);
    assert.equal(r!.errors, 0, JSON.stringify(r!.diagnostics));
    const h = await check('src/a.h');
    assert.equal(h!.errors + h!.warnings, 0, JSON.stringify(h!.diagnostics));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('oturum: boş klasörde YONGA.md derleme komutu varsa build aracı ilk istekten sunulur', { timeout: 60_000 }, async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'yonga-bos-'));
  writeFileSync(path.join(root, 'YONGA.md'), '# Proje\n\n## Komutlar\n- derleme: cmake --build build\n- test: ctest --test-dir build\n');
  const srv = await fakeModel([say('tamam')]);
  try {
    const { s } = session(root, srv.url);
    await s.send('iskeleti kur');
    const names = ((srv.reqs[0]!.body.tools ?? []) as { function: { name: string } }[]).map((x) => x.function.name);
    assert.ok(names.includes('build'), names.join(','));
    assert.ok(names.includes('run_tests'), names.join(','));
  } finally {
    await srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});
