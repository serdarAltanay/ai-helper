// `yonga incele [yol…] [--diff] [--json] [--profil <ad>] [--efor <e>]` — salt okunur kod inceleme.
//
// Ajan döngüsü PLAN modunda, inceleme istemiyle çalışır: dosyaları okur, gerekirse cppcheck/clang-tidy çalıştırır
// ve her bulguyu report_finding aracıyla yapılandırılmış olarak bildirir. Hiçbir dosya değiştirilmez.
// `--profil` ile farklı bir Gateway profili (ör. farklı aileden model) "ikinci göz" olarak seçilebilir.
//
// --json çıktısı (tek satır):
//   {"tur":"inceleme","basari":bool,"bulgular":[{"dosya","satir","onem","tur","aciklama","oneri"?}],"ozet":"…",
//    "oturum":"<id>","profil":"<ad>","sureMs":n,"token":{"istem":n,"uretim":n},"hata":"…"?}
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import type { AgentEffort, AgentEvent } from '@yonga/protocol';
import { AgentSession, clip, normalizeFinding, SEVERITIES, type AgentConfig, type AgentHost, type Finding } from '@yonga/core';
import { Home, projectFolderProblem } from './home.ts';

export interface ReviewOptions {
  home: Home;
  cfg: AgentConfig;
  root: string;
  targets: string[];
  diff: boolean;
  json: boolean;
  profile: string | null;
  effort: AgentEffort | null;
}

export interface ReviewResult {
  tur: 'inceleme';
  basari: boolean;
  bulgular: Finding[];
  ozet: string;
  oturum: string;
  profil: string;
  sureMs: number;
  token: { istem: number; uretim: number };
  hata?: string;
}

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const sgr = (code: string) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const c = { dim: sgr('2'), bold: sgr('1'), red: sgr('31'), yellow: sgr('33'), cyan: sgr('36'), accent: sgr('38;5;173') };

/** Çalışma ağacının HEAD'e göre farkı (izlenmeyen yeni dosyalar listelenir). */
function gitDiff(root: string): { diff: string; untracked: string[] } {
  const run = (args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  const inside = run(['rev-parse', '--is-inside-work-tree']);
  if (inside.error || inside.status !== 0) throw new Error('--diff için proje bir git deposu olmalı (git bulunamadı ya da depo değil).');
  let r = run(['diff', 'HEAD', '--no-color', '--no-ext-diff', '-U5']);
  if (r.status !== 0) r = run(['diff', '--no-color', '--no-ext-diff', '-U5']); // henüz commit yok
  const u = run(['ls-files', '--others', '--exclude-standard']);
  return { diff: r.stdout ?? '', untracked: (u.stdout ?? '').split('\n').map((s) => s.trim()).filter(Boolean) };
}

function buildTask(o: ReviewOptions, ctxTokens: number): string | null {
  if (o.diff) {
    const { diff, untracked } = gitDiff(o.root);
    const src = untracked.filter((f) => /\.(c|cc|cpp|cxx|h|hh|hpp|hxx|inl|s)$/i.test(f));
    if (!diff.trim() && !src.length) return null;
    const budget = Math.floor(ctxTokens * 0.35 * 3); // ~karakter
    return (
      'Aşağıdaki değişiklikleri (git diff, HEAD\'e göre) incele. Yalnızca değişen satırlardaki ya da değişikliğin etkilediği ' +
      'koddaki hataları bildir; bağlam için ilgili dosyaları okuyabilirsin.' +
      (src.length ? `\n\nGit'e henüz eklenmemiş yeni kaynak dosyalar (tamamını incele): ${src.join(', ')}` : '') +
      `\n\n\`\`\`diff\n${clip(diff, budget)}\n\`\`\``
    );
  }
  if (o.targets.length) {
    const rel = o.targets.map((t) => path.relative(o.root, path.resolve(o.root, t)).split(path.sep).join('/') || '.');
    return (
      `Şu dosya/klasörleri incele: ${rel.join(', ')}. Klasörlerde C/C++ kaynaklarını (.c .h .cpp .hpp) tara; ` +
      'bağlam için başka dosyaları da okuyabilirsin ama bulguları bu kapsamla sınırla.'
    );
  }
  return (
    'Projedeki C/C++ kaynak kodunu incele. Önce yapıya bak; en riskli modüllerden (ISR\'ler, sürücüler, register erişimi, ' +
    'protokol ayrıştırma, tampon yönetimi) başla.'
  );
}

/** Oturum olaylarından bulguları topla: report_finding çağrısı + başarılı sonuç. Yoksa son yanıttaki JSON bloğu. */
export function collectFindings(events: AgentEvent[]): Finding[] {
  const args = new Map<string, string>();
  const out: Finding[] = [];
  let lastText = '';
  for (const ev of events) {
    if (ev.t === 'assistant') {
      for (const tc of ev.toolCalls) if (tc.name === 'report_finding') args.set(tc.id, tc.args);
      if (ev.content.trim()) lastText = ev.content;
    } else if (ev.t === 'tool_result' && ev.ok && args.has(ev.id)) {
      try {
        out.push(normalizeFinding(JSON.parse(args.get(ev.id)!) as Record<string, unknown>));
      } catch {
        /* araç zaten doğruladı */
      }
    }
  }
  if (!out.length && lastText) {
    for (const m of lastText.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)) {
      try {
        const v = JSON.parse(m[1]!) as unknown;
        const list = Array.isArray(v) ? v : ((v as { bulgular?: unknown }).bulgular ?? []);
        if (!Array.isArray(list)) continue;
        for (const f of list) {
          try {
            out.push(normalizeFinding(f as Record<string, unknown>));
          } catch {
            /* geçersiz bulgu */
          }
        }
      } catch {
        /* JSON değil */
      }
    }
  }
  const seen = new Set<string>();
  const order = (s: string) => SEVERITIES.indexOf(s as (typeof SEVERITIES)[number]);
  return out
    .filter((f) => {
      const k = `${f.dosya}:${f.satir}:${f.tur}:${f.aciklama.slice(0, 60)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => order(a.onem) - order(b.onem) || a.dosya.localeCompare(b.dosya) || (a.satir ?? 0) - (b.satir ?? 0));
}

const SEV_LABEL: Record<string, string> = { kritik: 'KRİTİK', yuksek: 'YÜKSEK', orta: 'ORTA', dusuk: 'DÜŞÜK' };

function printHuman(r: ReviewResult): void {
  console.log(`\n${c.accent('■')} ${c.bold('Kod inceleme')} · ${r.bulgular.length} bulgu · ${(r.sureMs / 1000).toFixed(1)} sn · profil ${r.profil}`);
  for (const f of r.bulgular) {
    const sev = f.onem === 'kritik' || f.onem === 'yuksek' ? c.red : f.onem === 'orta' ? c.yellow : c.dim;
    console.log(`\n${sev(SEV_LABEL[f.onem]!.padEnd(7))} ${c.bold(`${f.dosya}${f.satir ? `:${f.satir}` : ''}`)}  ${c.cyan(`[${f.tur}]`)}`);
    console.log(`        ${f.aciklama}`);
    if (f.oneri) console.log(c.dim(`        öneri: ${f.oneri}`));
  }
  if (r.ozet.trim()) console.log(`\n${c.dim('Özet:')}\n${r.ozet.trim()}`);
  if (r.hata) console.log(c.red(`\nHata: ${r.hata}`));
  console.log(c.dim(`\nOturum: ${r.oturum}  (ayrıntı: yonga --devam ${r.oturum})`));
}

export async function runReview(o: ReviewOptions): Promise<number> {
  const started = Date.now();
  const problem = projectFolderProblem(o.root);
  const emptyResult = (hata?: string): ReviewResult => ({
    tur: 'inceleme',
    basari: !hata,
    bulgular: [],
    ozet: '',
    oturum: '',
    profil: o.profile ?? '',
    sureMs: Date.now() - started,
    token: { istem: 0, uretim: 0 },
    ...(hata ? { hata } : {}),
  });
  const failEarly = (msg: string, code: number) => {
    if (o.json) console.log(JSON.stringify(emptyResult(msg)));
    else console.error(c.red(msg));
    return code;
  };
  if (problem) return failEarly(`Bu klasörde inceleme yapılamaz: ${problem}`, 2);

  const cfg: AgentConfig = { ...o.cfg, review: true, unattended: true, profileOverride: o.profile };
  const progress = (s: string) => {
    if (!o.json) process.stderr.write(c.dim(`${s}\n`));
  };
  const host: AgentHost = {
    emit(ev) {
      if (ev.t === 'tool_start') progress(`  ● ${ev.title}`);
      else if (ev.t === 'model_retry') progress(`  ! ${ev.reason} — ${Math.round(ev.waitMs / 1000)} sn sonra yeniden deneniyor`);
      else if (ev.t === 'error') progress(`  ✗ ${ev.message}`);
    },
    async askPermission() {
      return { decision: 'hayir', note: 'İnceleme salt okunurdur.' };
    },
  };
  const session = AgentSession.create(o.root, 'plan', cfg, host, o.effort ?? cfg.effort);
  o.home.indexSession(session.id, session.root);

  let task: string | null;
  try {
    task = buildTask(o, session.contextTokens);
  } catch (err) {
    return failEarly((err as Error).message, 2);
  }
  if (task === null) {
    const r = { ...emptyResult(), oturum: session.id, profil: session.modelPlan().ep.profile, ozet: 'İncelenecek değişiklik yok.' };
    if (o.json) console.log(JSON.stringify(r));
    else console.log('İncelenecek değişiklik yok (çalışma ağacı HEAD ile aynı).');
    return 0;
  }
  progress(`İnceleniyor (profil ${session.modelPlan().ep.profile})…`);
  process.once('SIGINT', () => session.stop());
  await session.send(task);

  const last = [...session.events].reverse().find((e) => e.t === 'turn_end');
  const s = last && last.t === 'turn_end' ? last.summary : null;
  const lastAnswer = [...session.events].reverse().find((e) => e.t === 'assistant' && e.content.trim());
  const error = s?.error ?? (s?.stopped ? 'Kullanıcı durdurdu.' : undefined);
  const r: ReviewResult = {
    tur: 'inceleme',
    basari: !error,
    bulgular: collectFindings(session.events),
    ozet: lastAnswer && lastAnswer.t === 'assistant' ? lastAnswer.content.trim() : '',
    oturum: session.id,
    profil: session.modelPlan().ep.profile,
    sureMs: Date.now() - started,
    token: { istem: s?.tokens?.prompt ?? 0, uretim: s?.tokens?.completion ?? 0 },
    ...(error ? { hata: error } : {}),
  };
  if (o.json) console.log(JSON.stringify(r));
  else printHuman(r);
  return s?.error ? 1 : 0;
}
