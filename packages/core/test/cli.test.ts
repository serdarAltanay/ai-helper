// Harici CLI kaynağı: ayar dosyası, komut çözümü, çıktı biçimleri, araç çağrısı ayıklama, hata ve iptal, ajan oturumu.
// Sahte CLI'lar node ile çalışan küçük betiklerdir; gerçek Claude/Codex/Gemini programı çağrılmaz.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AgentEvent } from '@yonga/protocol';
import { AracAyiklayici, cagriCoz, cliIstemi } from '../src/cli-arac.ts';
import { cliArgumanlari, cliDosyasi, cliKaydi, cliKaynagi, cliModelAyir, cliModelleri, cliOku, cliYaz, komutCoz, streamCli, type CliKaynagi } from '../src/cli-model.ts';
import type { StreamPart } from '../src/model.ts';
import { AgentSession, DEFAULT_AGENT_CONFIG } from '../src/session.ts';

const win = process.platform === 'win32';
const dir = mkdtempSync(path.join(tmpdir(), 'yonga-cli-'));
const bin = path.join(dir, 'npm bin'); // yolda boşluk
before(() => mkdirSync(bin, { recursive: true }));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

/** npm'in ürettiği biçimde .cmd kısayolu + betik. */
function sahteCli(ad: string, govde: string): string {
  const js = path.join(bin, `${ad}.js`);
  writeFileSync(js, `let girdi='';process.stdin.setEncoding('utf8');process.stdin.on('data',c=>girdi+=c);process.stdin.on('end',()=>{const args=process.argv.slice(2);${govde}});`);
  if (!win) {
    const sh = path.join(bin, ad);
    writeFileSync(sh, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 });
    return sh;
  }
  const cmd = path.join(bin, `${ad}.cmd`);
  writeFileSync(cmd, `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\nSET "_prog=node"\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\${ad}.js" %*\r\n`);
  return cmd;
}
const kaynak = (o: Partial<CliKaynagi> & { ad: string }) => cliKaydi({ etkin: true, ...o });
async function topla(k: CliKaynagi, o: { mesaj?: string; model?: string | null; araclar?: string[]; signal?: AbortSignal } = {}): Promise<StreamPart[]> {
  const out: StreamPart[] = [];
  const tools = (o.araclar ?? []).map((name) => ({ type: 'function' as const, function: { name, description: name, parameters: { type: 'object', properties: {} } } }));
  for await (const p of streamCli({ kaynak: k, model: o.model ?? null, messages: [{ role: 'user', content: o.mesaj ?? 'merhaba' }], tools, dir }, o.signal ?? new AbortController().signal)) out.push(p);
  return out;
}
const metni = (ps: StreamPart[]) => ps.map((p) => (p.type === 'delta' ? p.text : '')).join('');

test('cli.json: hazır kaynaklar kapalı gelir, kayıt geri okunur, bozuk kayıt/dosya diğerlerini düşürmez', () => {
  const d = mkdtempSync(path.join(dir, 'ayar-'));
  assert.ok(cliOku(d).kaynaklar.every((k) => !k.etkin));
  assert.deepEqual(cliModelleri(d), []);
  cliYaz(d, [kaynak({ ad: 'claude', apiAnahtari: 'gizli-anahtar', modeller: ['opus', 'sonnet'] }), kaynak({ ad: 'ozel', komut: 'x', tur: 'genel' })]);
  assert.deepEqual(cliModelleri(d).map((m) => m.ad), ['cli:claude/opus', 'cli:claude/sonnet', 'cli:ozel']);
  assert.equal(cliKaynagi(d, 'cli:claude/opus').kaynak.apiAnahtari, 'gizli-anahtar');
  assert.throws(() => cliKaynagi(d, 'cli:codex'), /kapalı/);
  assert.throws(() => cliKaynagi(d, 'cli:yok'), /tanımlı değil/);
  const j = JSON.parse(readFileSync(cliDosyasi(d), 'utf8'));
  j.kaynaklar[0].modeller = ['--dangerously-skip-permissions'];
  writeFileSync(cliDosyasi(d), '\uFEFF' + JSON.stringify(j));
  const o = cliOku(d);
  assert.match(o.hata ?? '', /Geçersiz model adı/);
  assert.equal(o.kaynaklar.find((k) => k.ad === 'ozel')?.etkin, true);
  assert.equal(o.kaynaklar.find((k) => k.ad === 'claude')?.etkin, false);
  writeFileSync(cliDosyasi(d), '{bozuk');
  assert.match(cliOku(d).hata ?? '', /okunamadı/);
  assert.deepEqual(cliModelAyir('cli:ollama/hf.co/a/b:Q4'), { ad: 'ollama', model: 'hf.co/a/b:Q4' });
  assert.throws(() => cliKaydi({ ad: 'Boşluk var' }), /Geçersiz CLI adı/);
});

test('komut: npm kısayolu betiğe çözülür, bulunamayan komut anlaşılır hata verir', async () => {
  sahteCli('cozum', `process.stdout.write('tamam')`);
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const c = komutCoz('cozum', env)!;
  assert.ok(c);
  if (win) {
    assert.equal(c.kabuk, false);
    assert.equal(c.on[0], path.join(bin, 'cozum.js'));
  }
  assert.equal(komutCoz('boyle-bir-komut-yok', env), null);
  assert.equal(komutCoz('.\\cozum', env), null, 'göreli yol kabul edilmez');
  await assert.rejects(topla(kaynak({ ad: 'yok', tur: 'genel', komut: 'boyle-bir-komut-yok' })), /bulunamadı/);
});

test('claude: parçalı akış, kullanım; anahtar yalnızca ortamda, istem yalnızca standart girdide', async () => {
  const kayit = path.join(dir, 'claude-kayit.json');
  const komut = sahteCli(
    'claude',
    `require('fs').writeFileSync(${JSON.stringify(kayit)},JSON.stringify({args,girdi,key:process.env.ANTHROPIC_API_KEY,yonga:Object.keys(process.env).filter(k=>/^YONGA_/.test(k)),cwd:process.cwd()}));
     const w=o=>console.log(JSON.stringify(o));
     w({type:'system',subtype:'init'});
     w({type:'stream_event',event:{type:'content_block_delta',delta:{type:'thinking_delta',thinking:'düşün'}}});
     for(const t of ['Mer','haba ','dünya'])w({type:'stream_event',event:{type:'content_block_delta',delta:{type:'text_delta',text:t}}});
     w({type:'assistant',message:{content:[{type:'text',text:'Merhaba dünya'}]}});
     w({type:'result',subtype:'success',is_error:false,result:'Merhaba dünya',usage:{input_tokens:3,cache_read_input_tokens:7,output_tokens:5}});`,
  );
  process.env.YONGA_UI_ANAHTAR = 'sizmamali';
  const ps = await topla(kaynak({ ad: 'claude', komut, apiAnahtari: 'sk-deneme-123' }), { mesaj: 'özel istem "tırnak" %PATH%', model: 'opus' });
  delete process.env.YONGA_UI_ANAHTAR;
  assert.equal(metni(ps), 'Merhaba dünya');
  assert.deepEqual(ps.filter((p) => p.type === 'reasoning').map((p) => (p as { text: string }).text), ['düşün']);
  assert.deepEqual(ps.find((p) => p.type === 'usage'), { type: 'usage', prompt: 10, completion: 5 });
  assert.equal((ps.at(-1) as { reason: string }).reason, 'stop');
  const k = JSON.parse(readFileSync(kayit, 'utf8'));
  assert.equal(k.key, 'sk-deneme-123');
  assert.ok(!k.args.join(' ').includes('sk-deneme'), 'anahtar komut satırında yok');
  assert.ok(!k.args.join(' ').includes('özel istem'));
  assert.ok(k.girdi.includes('özel istem "tırnak" %PATH%'));
  assert.equal(k.args[k.args.indexOf('--tools') + 1], '', 'boş argüman korunur');
  assert.equal(k.args[k.args.indexOf('--model') + 1], 'opus');
  assert.deepEqual(k.yonga, []);
  assert.equal(path.basename(k.cwd), 'cli-calisma');
});

test('claude hatası: is_error iletisi gösterilir, anahtar maskelenir', async () => {
  const komut = sahteCli('claudehata', `console.log(JSON.stringify({type:'result',subtype:'success',is_error:true,result:'Invalid API key sk-deneme-123'}));process.exit(1)`);
  await assert.rejects(topla(kaynak({ ad: 'claude', komut, apiAnahtari: 'sk-deneme-123' })), (e: Error) => /Invalid API key •••/.test(e.message) && !e.message.includes('sk-deneme'));
});

test('codex, gemini ve qwen çıktı biçimleri', async () => {
  const codex = sahteCli('codex', `for(const o of [{type:'thread.started'},{type:'item.completed',item:{type:'reasoning',text:'plan'}},{type:'item.completed',item:{type:'agent_message',text:'yanıt '+args.at(-1)}},{type:'turn.completed',usage:{input_tokens:4,output_tokens:2}}])console.log(JSON.stringify(o))`);
  const c = await topla(kaynak({ ad: 'codex', komut: codex }));
  assert.equal(metni(c), 'yanıt -');
  assert.deepEqual(c.find((p) => p.type === 'usage'), { type: 'usage', prompt: 4, completion: 2 });

  const gemini = sahteCli('gemini', `for(const o of [{type:'init'},{type:'message',role:'user',content:'x'},{type:'message',role:'assistant',content:'mer',delta:true},{type:'message',role:'assistant',content:'haba',delta:true},{type:'result',status:'success',stats:{input_tokens:1,output_tokens:2}}])console.log(JSON.stringify(o))`);
  assert.equal(metni(await topla(kaynak({ ad: 'gemini', komut: gemini }))), 'merhaba');
  const gh = sahteCli('geminihata', `console.log(JSON.stringify({type:'result',status:'error',error:{message:'kota doldu'}}))`);
  await assert.rejects(topla(kaynak({ ad: 'gemini', komut: gh })), /kota doldu/);

  const qwen = sahteCli('qwen', `for(const o of [{type:'system'},{type:'assistant',message:{content:[{type:'text',text:'tam ileti'}]}},{type:'result',is_error:false,result:'tam ileti'}])console.log(JSON.stringify(o))`);
  assert.equal(metni(await topla(kaynak({ ad: 'qwen', komut: qwen }))), 'tam ileti', 'sonuç satırı metni yinelemez');
});

test('hata kodu, boş yanıt, sessizlik süresi ve iptal', async () => {
  const kod = sahteCli('kod', `process.stderr.write('oturum açılmamış');process.exit(3)`);
  await assert.rejects(topla(kaynak({ ad: 'k', tur: 'genel', komut: kod })), /hata koduyla bitti \(3\).*oturum açılmamış/s);
  const gunluk = sahteCli('gunluk', `process.stderr.write('time=x level=INFO msg="starting"\\nError: sunucuya bağlanılamadı');process.exit(1)`);
  await assert.rejects(topla(kaynak({ ad: 'g', tur: 'genel', komut: gunluk })), (e: Error) => /sunucuya bağlanılamadı/.test(e.message) && !/level=INFO/.test(e.message));
  const bos = sahteCli('bos', ``);
  await assert.rejects(topla(kaynak({ ad: 'b', tur: 'genel', komut: bos })), /boş yanıt/);
  const asili = sahteCli('asili', `setInterval(()=>{},1000)`);
  await assert.rejects(topla(kaynak({ ad: 's', tur: 'genel', komut: asili, zamanAsimiSn: 1 })), /1 sn boyunca çıktı gelmedi/);
  const ac = new AbortController();
  setTimeout(() => ac.abort(new Error('durduruldu')), 300);
  const t = Date.now();
  await assert.rejects(topla(kaynak({ ad: 'i', tur: 'genel', komut: asili }), { signal: ac.signal }), /durduruldu/);
  assert.ok(Date.now() - t < 5000);
});

test('genel tür: {model} yer tutucusu; argümanlar', () => {
  const k = kaynak({ ad: 'g', tur: 'genel', komut: 'x', argumanlar: ['-m', '{model}', '--soru'] });
  assert.deepEqual(cliArgumanlari(k, 'a:b'), ['-m', 'a:b', '--soru']);
  assert.throws(() => cliArgumanlari(kaynak({ ad: 'ollama' }), null), /model adı gerekli/);
});

// ---------------------------------------------------------------- ayıklayıcı

/** Metni n karakterlik parçalarla verir: etiket sınırları her yere düşer. */
function ayikla(metin: string, araclar: string[], n: number) {
  const a = new AracAyiklayici(araclar);
  const ps = [];
  for (let i = 0; i < metin.length; i += n) ps.push(...a.push(metin.slice(i, i + n)));
  ps.push(...a.bitir());
  return {
    metin: ps.map((p) => (p.type === 'delta' ? p.text : '')).join(''),
    dusunce: ps.map((p) => (p.type === 'reasoning' ? p.text : '')).join(''),
    cagrilar: ps.flatMap((p) => (p.type === 'tool' ? [{ i: p.index, ad: p.name, args: p.args }] : [])),
    a,
  };
}

test('araç çağrısı ayıklama: her parça boyunda aynı sonuç', () => {
  const metin = '<think>önce oku</think>\nDosyaya bakıyorum.\n<yonga_call>\n{"name":"read_file","arguments":{"path":"a.c"}}\n</yonga_call>\n<tool_call>{"ad":"grep","argumanlar":{"pattern":"<b>"}}</tool_call>\n';
  for (const n of [1, 2, 3, 7, 1000]) {
    const r = ayikla(metin, ['read_file', 'grep'], n);
    assert.equal(r.dusunce, 'önce oku', `n=${n}`);
    assert.equal(r.metin.trim(), 'Dosyaya bakıyorum.', `n=${n}`);
    assert.deepEqual(r.cagrilar, [{ i: 0, ad: 'read_file', args: '{"path":"a.c"}' }, { i: 1, ad: 'grep', args: '{"pattern":"<b>"}' }], `n=${n}`);
  }
});

test('ayıklama: etiketsiz JSON, uydurulan sonuç, yarım ve bozuk çağrı, araçsız sohbet', () => {
  assert.deepEqual(ayikla('```json\n{"name":"glob","arguments":{"pattern":"*.c"}}\n```', ['glob'], 4).cagrilar.map((c) => c.ad), ['glob']);
  const veri = ayikla('{"name":"baska","arguments":{}}', ['glob'], 4);
  assert.equal(veri.cagrilar.length, 0);
  assert.equal(veri.metin, '{"name":"baska","arguments":{}}', 'bilinmeyen ad metin olarak kalır');

  const u = ayikla('<yonga_call>{"name":"glob","arguments":{}}</yonga_call>\n\n[ARAÇ SONUCU glob]\nuydurma.c', ['glob'], 5);
  assert.equal(u.a.kesildi, true);
  assert.equal(u.metin.trim(), '');

  for (const n of [1, 4, 99]) {
    const k = ayikla('Yanıt bu.\n\n[KULLANICI]\nuydurma soru', [], n);
    assert.equal(k.a.kesildi, true, `n=${n}`);
    assert.equal(k.metin.trim(), 'Yanıt bu.', `n=${n}`);
    assert.equal(ayikla('etiket [KULLANICI] satır içinde', [], n).metin, 'etiket [KULLANICI] satır içinde', `n=${n}`);
  }

  const y = ayikla('<tool_call>{"name":"write_file","arguments":{"path":"a.c","content":"int', ['write_file'], 9);
  assert.equal(y.a.yarim, true);
  assert.equal(y.cagrilar[0]!.ad, 'write_file');
  assert.equal(cagriCoz('{"name":"x","arguments":{"a":1,}}').bozuk, true);

  for (const n of [1, 3, 50]) assert.equal(ayikla('[ASISTAN] merhaba [1] kaynak', ['x'], n).metin, 'merhaba [1] kaynak');
  assert.equal(ayikla('[1] kaynak', [], 2).metin, '[1] kaynak');
  assert.equal(ayikla('[ASİSTAN]\n<tool_call>{"name":"x","arguments":{}}</tool_call>', ['x'], 3).cagrilar.length, 1);
  const s = '{"json":1} ve <yonga_call> yazısı';
  assert.equal(ayikla(s, [], 3).metin, s, 'araç yoksa metin olduğu gibi');
  assert.equal(ayikla('a < b ve <yonga', ['x'], 2).metin, 'a < b ve <yonga');
});

test('istem: roller, önceki çağrılar ve sonuçlar metne dökülür', () => {
  const s = cliIstemi(
    [
      { role: 'system', content: 'SİSTEM' },
      { role: 'user', content: 'oku' },
      { role: 'assistant', content: 'bakıyorum', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.c"}' } }] },
      { role: 'tool', tool_call_id: 'c1', content: 'int main' },
    ],
    [{ type: 'function', function: { name: 'read_file', description: 'okur', parameters: {} } }],
  );
  assert.ok(s.startsWith('SİSTEM'));
  assert.match(s, /<yonga_call>\n\{"name":"read_file","arguments":\{"path":"a\.c"\}\}/);
  assert.match(s, /\[ARAÇ SONUCU read_file\]\nint main/);
});

test('ajan oturumu CLI ile çalışır: araç yürür, sonuç geri gider, Gateway hiç aranmaz; CLI bozulunca yalnızca tur düşer', async () => {
  const root = mkdtempSync(path.join(dir, 'proje-'));
  writeFileSync(path.join(root, 'a.c'), 'int kirk_iki = 42;\n');
  const komut = sahteCli(
    'ajancli',
    `if(process.env.BOZUK||girdi.includes('BOZUL')){process.stderr.write('bozuldu');process.exit(1)}
     if(girdi.includes('kirk_iki = 42'))process.stdout.write('Değer 42.');
     else process.stdout.write('Bakıyorum.\\n<tool_call>\\n{"name":"read_file","arguments":{"path":"a.c"}}\\n</tool_call>');`,
  );
  const d = mkdtempSync(path.join(dir, 'ev-'));
  cliYaz(d, [kaynak({ ad: 'sahte', tur: 'genel', komut })]);
  const olaylar: AgentEvent[] = [];
  const cfg = { ...DEFAULT_AGENT_CONFIG, server: 'http://127.0.0.1:9', cliDir: d, model: 'cli:sahte' };
  const s = AgentSession.create(root, 'sor', cfg, { emit: (e) => olaylar.push(e), askPermission: async () => ({ decision: 'hayir' }) });
  await s.send('kirk değişkeni kaç?');
  assert.match(JSON.stringify(olaylar), /Değer 42\./);
  assert.match(JSON.stringify(olaylar), /read_file/);
  await s.send('BOZUL');
  assert.match(JSON.stringify(olaylar), /bozuldu/);
  assert.equal(s.busy, false);
});
