// Sahte ajan (testler için): gerçek ajanın komut satırını ve --json sözleşmesini taklit eder.
//   node sahte-ajan.ts "<istem>" --mod otomatik --json --efor <e> --sunucu <url>
// Modelin (sahte model sunucusu, kayıt vekili üzerinden) araç çağrılarını uygular:
//   write_file {path, content} · delete_file {path} · sleep {ms} · broken_tool {}
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const istem = argv[0] ?? '';
const bayrak = (k: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const sunucu = bayrak('sunucu');
const efor = bayrak('efor') ?? 'normal';
const yaz = (o: unknown) => process.stdout.write(JSON.stringify(o) + '\n');
const t0 = Date.now();
const degisen = new Set<string>();
let istemTok = 0;
let uretimTok = 0;
let adim = 0;

function bitir(basari: boolean, hata?: string): never {
  yaz({ tur: 'ozet', basari, adim, token: { istem: istemTok, uretim: uretimTok }, sureMs: Date.now() - t0, degisenDosyalar: [...degisen].sort(), oturum: 'sahte-oturum', ...(hata ? { hata } : {}) });
  process.exit(basari ? 0 : 1);
}

if (!argv.includes('--json') || bayrak('mod') !== 'otomatik' || !sunucu) {
  process.stderr.write(`beklenmeyen bağımsız değişkenler: ${JSON.stringify(argv)}\n`);
  process.exit(2);
}
const home = process.env.YONGA_HOME;
const ayar = home ? (JSON.parse(readFileSync(path.join(home, 'config.json'), 'utf8')) as { sunucu?: string; baglamSiniri?: number }) : {};
if (ayar.sunucu !== sunucu) bitir(false, `YONGA_HOME/config.json sunucu uyuşmuyor: ${ayar.sunucu} ≠ ${sunucu}`);
yaz({ t: 'session', id: 'sahte-oturum', root: process.cwd(), mode: 'otomatik', created: new Date().toISOString(), version: 'sahte', effort: efor });

const araclar = ['write_file', 'delete_file', 'sleep', 'broken_tool'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }));
const mesajlar: Record<string, unknown>[] = [
  { role: 'system', content: `Sahte ajan. Bağlam: ${ayar.baglamSiniri ?? '?'}` },
  { role: 'user', content: istem },
];

interface Cagri {
  id: string;
  name: string;
  args: string;
}

async function modelCagir(): Promise<{ icerik: string; cagrilar: Cagri[] }> {
  const r = await fetch(`${sunucu}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'kod', messages: mesajlar, tools: araclar, stream: true, stream_options: { include_usage: true }, temperature: 0.2 }),
  });
  if (!r.ok || !r.body) throw new Error(`model HTTP ${r.status}: ${await r.text()}`);
  let tampon = '';
  let icerik = '';
  const cagrilar: Cagri[] = [];
  const dec = new TextDecoder();
  for await (const parca of r.body as unknown as AsyncIterable<Uint8Array>) {
    tampon += dec.decode(parca, { stream: true });
    let i: number;
    while ((i = tampon.indexOf('\n\n')) >= 0) {
      const olay = tampon.slice(0, i);
      tampon = tampon.slice(i + 2);
      for (const satir of olay.split('\n')) {
        if (!satir.startsWith('data:')) continue;
        const v = satir.slice(5).trim();
        if (v === '[DONE]') continue;
        const j = JSON.parse(v) as { choices?: { delta?: { content?: string; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[]; usage?: { prompt_tokens: number; completion_tokens: number } };
        if (j.usage) {
          istemTok += j.usage.prompt_tokens;
          uretimTok += j.usage.completion_tokens;
        }
        const d = j.choices?.[0]?.delta;
        if (d?.content) icerik += d.content;
        for (const tc of d?.tool_calls ?? []) {
          const c = (cagrilar[tc.index] ??= { id: tc.id ?? `c${tc.index}`, name: '', args: '' });
          if (tc.function?.name) c.name += tc.function.name;
          if (tc.function?.arguments) c.args += tc.function.arguments;
        }
      }
    }
  }
  return { icerik, cagrilar };
}

async function aracUygula(c: Cagri): Promise<{ ok: boolean; cikti: string }> {
  const a = (c.args ? JSON.parse(c.args) : {}) as { path?: string; content?: string; ms?: number };
  switch (c.name) {
    case 'write_file': {
      const p = path.resolve(process.cwd(), a.path!);
      mkdirSync(path.dirname(p), { recursive: true });
      writeFileSync(p, a.content ?? '');
      degisen.add(a.path!.replace(/\\/g, '/'));
      return { ok: true, cikti: `yazıldı: ${a.path}` };
    }
    case 'delete_file':
      rmSync(path.resolve(process.cwd(), a.path!), { force: true });
      degisen.add(a.path!.replace(/\\/g, '/'));
      return { ok: true, cikti: `silindi: ${a.path}` };
    case 'sleep':
      await new Promise((r) => setTimeout(r, a.ms ?? 1000));
      return { ok: true, cikti: 'uyandı' };
    default:
      return { ok: false, cikti: `bilinmeyen araç: ${c.name}` };
  }
}

try {
  for (adim = 1; adim <= 8; adim++) {
    yaz({ t: 'assistant_start', turn: adim });
    const { icerik, cagrilar } = await modelCagir();
    yaz({ t: 'assistant', turn: adim, content: icerik, reasoning: '', toolCalls: cagrilar.map((c) => ({ id: c.id, name: c.name, args: c.args })), backend: 'sahte' });
    mesajlar.push({ role: 'assistant', content: icerik, ...(cagrilar.length ? { tool_calls: cagrilar.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args } })) } : {}) });
    if (!cagrilar.length) bitir(true);
    for (const c of cagrilar) {
      yaz({ t: 'tool_start', id: c.id, name: c.name, title: c.name });
      const r = await aracUygula(c);
      yaz({ t: 'tool_result', id: c.id, name: c.name, title: c.name, ok: r.ok, denied: false, output: r.cikti });
      mesajlar.push({ role: 'tool', tool_call_id: c.id, content: r.cikti });
    }
  }
  adim = 8;
  bitir(false, 'adım sınırı');
} catch (e) {
  yaz({ t: 'error', message: (e as Error).message });
  bitir(false, (e as Error).message);
}
