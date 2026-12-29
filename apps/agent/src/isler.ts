// Uzun (saatler süren) arka plan işleri:  yonga is baslat|devam|liste|durum|izle|durdur
//
//   <proje>/.yonga/isler/<id>/durum.json   iş durumu (JobState); süreç canlıyken en çok 15 sn'de bir güncellenir
//   <proje>/.yonga/isler/<id>/gunluk.txt   okunur olay günlüğü (araçlar, kopmalar, tur özetleri)
//   <proje>/.yonga/isler/<id>/rapor.md     iş bitince (ya da durunca) yazılan rapor
//   <proje>/.yonga/isler/<id>/surec.log    çalıştırıcı sürecin kendi hata çıktısı (yalnızca çökme incelemesi için)
//   <proje>/.yonga/isler/<id>/durdur       varsa çalıştırıcı işi düzgünce durdurur (yonga is durdur yazar)
//
// İş, terminalden bağımsız (detached) bir süreçte çalışır: terminal kapansa da sürer. Model istekleri
// `x-yonga-oncelik: arka-plan` başlığıyla gider (Gateway etkileşimli istekleri öne alır). Adım sınırına gelince
// süre bitene kadar kendiliğinden yeni turla devam eder. Süreç çökerse durum "kesildi" görünür ve
// `yonga is devam <id>` aynı oturumdan sürdürür.
import { spawn } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AgentEffort, AgentEvent, AgentMode, JobState, JobStatus, TurnSummary } from '@yonga/protocol';
import { AgentSession, ajanDir, clip, EFFORT_LABEL, isEffort, migrateStateDir, newSessionId, type AgentHost } from '@yonga/core';
import { Home, isMode, projectFolderProblem } from './home.ts';
import { docsHooks } from './docs.ts';
import { yoldanEkler } from './ekler.ts';

const HEARTBEAT_MS = 15_000;
/** Kalp atışı bundan eskiyse süreç ölü (ya da donmuş) sayılır. */
const STALE_MS = 120_000;
const ID_RE = /^\d{8}-\d{6}-[0-9a-f]{6}$/;

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  basliyor: 'başlıyor',
  calisiyor: 'çalışıyor',
  bitti: 'bitti',
  'suresi-doldu': 'süresi doldu',
  durduruldu: 'durduruldu',
  hata: 'hata',
  kesildi: 'kesildi',
};

const ACTIVE: JobStatus[] = ['basliyor', 'calisiyor'];
export const isActive = (s: JobState) => ACTIVE.includes(s.durum);

// ---------------------------------------------------------------- dosyalar

export function jobsRoot(root: string): string {
  return path.join(ajanDir(root), 'isler');
}

export function jobDir(root: string, id: string): string {
  if (!ID_RE.test(id)) throw new Error('Geçersiz iş kimliği');
  return path.join(jobsRoot(root), id);
}

function writeAtomic(file: string, data: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  for (let i = 0; ; i++) {
    try {
      renameSync(tmp, file);
      return;
    } catch (err) {
      // Windows: okuyan başka bir süreç dosyayı kısa süre kilitleyebilir.
      if (i >= 5) throw err;
      const until = Date.now() + 30;
      while (Date.now() < until) {
        /* kısa bekleme */
      }
    }
  }
}

export function saveJob(st: JobState): void {
  writeAtomic(path.join(jobDir(st.kok, st.id), 'durum.json'), JSON.stringify(st, null, 2) + '\n');
}

function readRaw(root: string, id: string): JobState | null {
  try {
    return JSON.parse(readFileSync(path.join(jobDir(root, id), 'durum.json'), 'utf8')) as JobState;
  } catch {
    return null;
  }
}

export function pidAlive(pid: number | null): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Durum dosyası "çalışıyor" diyor ama süreç yoksa ya da kalp atışı durmuşsa "kesildi" olarak düzeltir (ve yazar). */
export function refresh(st: JobState): JobState {
  if (!isActive(st)) return st;
  const age = Date.now() - Date.parse(st.guncelleme);
  const grace = st.durum === 'basliyor' ? 60_000 : STALE_MS;
  if ((st.durum === 'calisiyor' && !pidAlive(st.pid)) || age > grace) {
    const fixed: JobState = { ...st, durum: 'kesildi', hata: st.hata ?? 'İş süreci beklenmedik biçimde sonlandı (çökme, kapatma ya da bilgisayar yeniden başlatıldı).' };
    try {
      saveJob(fixed);
    } catch {
      /* salt okunur olabilir */
    }
    return fixed;
  }
  return st;
}

export function readJob(root: string, id: string): JobState | null {
  const st = readRaw(root, id);
  return st ? refresh(st) : null;
}

export function listJobs(root: string): JobState[] {
  migrateStateDir(root);
  const dir = path.join(root, '.yonga', 'isler');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => ID_RE.test(n))
    .sort()
    .reverse()
    .map((id) => readJob(root, id))
    .filter((s): s is JobState => !!s);
}

/** Kimlik ya da benzersiz önek; boşsa bu klasördeki en son iş. */
export function resolveJobId(root: string, arg: string | undefined): string {
  const ids = listJobs(root).map((j) => j.id);
  if (!ids.length) throw new Error('Bu klasörde iş yok.');
  if (!arg) return ids[0]!;
  if (ids.includes(arg)) return arg;
  const m = ids.filter((id) => id.startsWith(arg) || id.endsWith(arg));
  if (m.length === 1) return m[0]!;
  throw new Error(m.length ? `"${arg}" birden çok işle eşleşiyor: ${m.join(', ')}` : `İş bulunamadı: ${arg}`);
}

export function readTail(file: string, maxBytes: number): string {
  if (!existsSync(file)) return '';
  const size = statSync(file).size;
  const start = Math.max(0, size - maxBytes);
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(size - start);
    readSync(fd, buf, 0, buf.length, start);
    const s = buf.toString('utf8');
    return start > 0 ? s.slice(s.indexOf('\n') + 1) : s;
  } finally {
    closeSync(fd);
  }
}

// ---------------------------------------------------------------- süre

/** "12sa", "90dk", "45sn", "1.5sa", "2g", "3h", "30m" → ms. Geçersizse null. */
export function parseDuration(s: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(sa|saat|h|dk|dakika|m|sn|saniye|s|g|gun|gün|d)?\s*$/i.exec(s);
  if (!m) return null;
  const n = Number(m[1]!.replace(',', '.'));
  const unit = (m[2] ?? 'sa').toLocaleLowerCase('tr');
  const mult =
    unit === 'sa' || unit === 'saat' || unit === 'h'
      ? 3_600_000
      : unit === 'dk' || unit === 'dakika' || unit === 'm'
        ? 60_000
        : unit === 'sn' || unit === 'saniye' || unit === 's'
          ? 1000
          : 86_400_000;
  const ms = Math.round(n * mult);
  return ms > 0 ? ms : null;
}

export function fmtSpan(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} sn`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} dk`;
  const h = Math.floor(m / 60);
  return `${h} sa${m % 60 ? ` ${m % 60} dk` : ''}`;
}

const fmtTime = (iso: string) => new Date(iso).toLocaleString('tr-TR', { hour12: false });

// ---------------------------------------------------------------- başlatma / devam / durdurma

/** Çalıştırıcı süreci (main.ts is _calistir <id>) ayrık olarak başlatır. */
function spawnRunner(root: string, id: string): number | null {
  const main = fileURLToPath(new URL('./main.ts', import.meta.url));
  // --watch* bayrakları (geliştirmede yonga ui) çocuğa geçmesin: iş dosya değişince yeniden başlamamalı.
  const execArgv = process.execArgv.filter((a) => !a.startsWith('--watch'));
  // Kurulu pakette @yonga/* adları yalnızca app\baslat.mjs'nin çözücüsüyle bulunur (node_modules bağlantısı yok):
  // çocuk süreç de baslat.mjs üzerinden açılır.
  const paket = process.env.YONGA_PAKET_DIZINI;
  const baslat = paket ? path.join(paket, 'app', 'baslat.mjs') : null;
  const args = baslat && existsSync(baslat) ? ['--disable-warning=ExperimentalWarning', baslat, 'yonga'] : [...execArgv, main];
  const errFd = openSync(path.join(jobDir(root, id), 'surec.log'), 'a');
  try {
    const child = spawn(process.execPath, [...args, 'is', '_calistir', id], {
      cwd: root,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', errFd, errFd],
      env: process.env,
    });
    child.unref();
    return child.pid ?? null;
  } finally {
    closeSync(errFd);
  }
}

export interface StartJobOptions {
  home: Home;
  root: string;
  task: string;
  effort: AgentEffort;
  mode: AgentMode;
  durationMs: number;
  /** `--sunucu`: iş süreci ayrı başladığı için durum dosyasına yazılır. */
  server?: string;
  /** `--model`: elle seçilen model (yoksa efora göre). */
  model?: string;
  /** Göreve eklenen dosyaları projenin `.yonga/<alt>` klasörüne koyar ve proje köküne göre yollarını döner. */
  ekler?: (root: string, alt: string) => string[];
}

export function startJob(o: StartJobOptions): JobState {
  const problem = projectFolderProblem(o.root);
  if (problem) throw new Error(problem);
  const task = o.task.trim();
  if (!task) throw new Error('Görev boş.');
  const id = newSessionId();
  mkdirSync(jobDir(o.root, id), { recursive: true });
  let ekler: string[];
  try {
    ekler = o.ekler?.(o.root, `isler/${id}/ekler`) ?? [];
  } catch (err) {
    rmSync(jobDir(o.root, id), { recursive: true, force: true });
    throw err;
  }
  const now = new Date();
  const st: JobState = {
    surum: 1,
    id,
    gorev: task,
    kok: o.root,
    efor: o.effort,
    mod: o.mode,
    ...(o.server ? { sunucu: o.server } : {}),
    ...(o.model && o.model.toLowerCase() !== 'otomatik' ? { model: o.model } : {}),
    ...(ekler.length ? { ekler } : {}),
    durum: 'basliyor',
    pid: null,
    baslangic: now.toISOString(),
    bitisHedefi: new Date(now.getTime() + o.durationMs).toISOString(),
    bitis: null,
    guncelleme: now.toISOString(),
    oturum: null,
    tur: 0,
    adim: 0,
    token: { istem: 0, uretim: 0 },
    degisenDosyalar: [],
    komutlar: 0,
    kopma: 0,
    devam: 0,
    yenidenBaslatma: 0,
    sonEtkinlik: 'İş başlatılıyor',
    hata: null,
  };
  saveJob(st);
  appendFileSync(path.join(jobDir(o.root, id), 'gunluk.txt'), `[${fmtTime(st.baslangic)}] İş oluşturuldu · efor ${EFFORT_LABEL[st.efor]} · mod ${st.mod} · süre ${fmtSpan(o.durationMs)}\n`);
  o.home.indexJob(id, o.root);
  o.home.touchFolder(o.root);
  // Durum dosyasını artık çalıştırıcı yazar (pid'i dahil); burada yeniden yazmak onunkini ezebilir.
  return { ...st, pid: spawnRunner(o.root, id) };
}

export function resumeJob(home: Home, root: string, id: string, durationMs: number | null): JobState {
  const st = readJob(root, id);
  if (!st) throw new Error('İş bulunamadı.');
  if (isActive(st)) throw new Error('İş zaten çalışıyor.');
  if (st.durum === 'bitti') throw new Error('İş tamamlanmış. Yeni bir iş başlatın ya da oturumu "yonga --devam" ile sürdürün.');
  const now = Date.now();
  let deadline = Date.parse(st.bitisHedefi);
  if (durationMs) deadline = now + durationMs;
  else if (deadline - now < 60_000) deadline = now + (parseDuration(home.config.isSuresi) ?? 12 * 3_600_000);
  const next: JobState = {
    ...st,
    durum: 'basliyor',
    bitisHedefi: new Date(deadline).toISOString(),
    bitis: null,
    hata: null,
    guncelleme: new Date().toISOString(),
    yenidenBaslatma: st.yenidenBaslatma + 1,
    sonEtkinlik: 'İş yeniden başlatılıyor',
  };
  const marker = path.join(jobDir(root, id), 'durdur');
  if (existsSync(marker)) unlinkSync(marker);
  saveJob(next);
  appendFileSync(path.join(jobDir(root, id), 'gunluk.txt'), `[${fmtTime(next.guncelleme)}] İş yeniden başlatılıyor (${next.yenidenBaslatma}. kez) · yeni süre sınırı ${fmtTime(next.bitisHedefi)}\n`);
  home.indexJob(id, root);
  return { ...next, pid: spawnRunner(root, id) };
}

/** Düzgün durdurma: işaret dosyası; süreç 20 sn içinde durmazsa sonlandırılır. */
export async function stopJob(root: string, id: string, waitMs = 20_000): Promise<JobState> {
  let st = readJob(root, id);
  if (!st) throw new Error('İş bulunamadı.');
  if (!isActive(st)) {
    if (st.durum === 'kesildi') {
      st = { ...st, durum: 'durduruldu', bitis: st.bitis ?? new Date().toISOString() };
      saveJob(st);
    }
    return st;
  }
  writeFileSync(path.join(jobDir(root, id), 'durdur'), new Date().toISOString());
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 500));
    st = readRaw(root, id)!;
    if (!isActive(st)) return st;
  }
  if (st.pid && pidAlive(st.pid)) {
    try {
      process.kill(st.pid);
    } catch {
      /* zaten bitti */
    }
  }
  st = { ...st, durum: 'durduruldu', bitis: new Date().toISOString(), pid: null, sonEtkinlik: 'Süreç sonlandırıldı (yanıt vermedi)' };
  saveJob(st);
  return st;
}

// ---------------------------------------------------------------- çalıştırıcı (ayrık süreç)

function eventLine(ev: AgentEvent): string | null {
  switch (ev.t) {
    case 'user':
      return `── Tur ${ev.turn} · ${clip(ev.text.replace(/\s+/g, ' '), 300)}${(ev.ekler ?? []).map((e) => `\n   ek: ${e.yol}${e.uyari ? ` (${e.uyari})` : ''}`).join('')}`;
    case 'assistant':
      return ev.content.trim() ? `Ajan: ${clip(ev.content.trim().replace(/\n{3,}/g, '\n\n'), 1500)}` : null;
    case 'tool_start':
      return `● ${ev.title}`;
    case 'tool_result': {
      const first = ev.output.split('\n').find((l) => l.trim()) ?? '';
      return `  ⎿ ${ev.denied ? 'reddedildi' : ev.ok ? 'tamam' : 'hata'}: ${clip(first, 200)}`;
    }
    case 'model_retry':
      return `! Model çağrısı başarısız: ${ev.reason} — ${Math.round(ev.waitMs / 1000)} sn sonra yeniden deneniyor (deneme ${ev.attempt + 1})${ev.discarded ? ', yarım yanıt atıldı' : ''}`;
    case 'notice':
      return `· ${ev.text}`;
    case 'error':
      return `✗ Hata: ${ev.message}`;
    case 'compact':
      return `· Bağlam özetlendi (${ev.upToTurn}. turdan öncesi)`;
    case 'effort':
      return `· Efor: ${EFFORT_LABEL[ev.effort]}`;
    case 'turn_end': {
      const s = ev.summary;
      return (
        `── Tur ${s.turn} bitti · ${fmtSpan(s.durationMs)} · ${s.steps ?? 0} adım · ${s.toolCalls} araç · ` +
        `token ${s.tokens?.prompt ?? 0}/${s.tokens?.completion ?? 0}${s.files.length ? ` · ${s.files.length} dosya` : ''}` +
        `${s.stepLimit ? ' · adım sınırı' : ''}${s.error ? ' · HATA' : ''}${s.stopped ? ' · durduruldu' : ''}`
      );
    }
    default:
      return null;
  }
}

function writeReport(st: JobState, lastAnswer: string): void {
  const dir = jobDir(st.kok, st.id);
  const dur = Date.parse(st.bitis ?? st.guncelleme) - Date.parse(st.baslangic);
  const lines = [
    `# İş raporu`,
    '',
    `**Görev:** ${st.gorev}`,
    '',
    '| Alan | Değer |',
    '|---|---|',
    `| Kimlik | \`${st.id}\` |`,
    `| Durum | ${JOB_STATUS_LABEL[st.durum]} |`,
    `| Proje | \`${st.kok}\` |`,
    `| Efor / mod | ${EFFORT_LABEL[st.efor]} / ${st.mod} |`,
    `| Başlangıç | ${fmtTime(st.baslangic)} |`,
    `| Bitiş | ${st.bitis ? fmtTime(st.bitis) : '—'} (süre ${fmtSpan(dur)}; sınır ${fmtTime(st.bitisHedefi)}) |`,
    `| Tur / adım | ${st.tur} / ${st.adim} |`,
    `| Token (istem / üretim) | ${st.token.istem} / ${st.token.uretim} |`,
    `| Komut | ${st.komutlar} |`,
    `| Model kopması / otomatik devam / yeniden başlatma | ${st.kopma} / ${st.devam} / ${st.yenidenBaslatma} |`,
    `| Oturum | \`${st.oturum ?? '—'}\` |`,
    '',
    '## Değişen dosyalar',
    '',
    ...(st.degisenDosyalar.length ? st.degisenDosyalar.map((f) => `- \`${f}\``) : ['Yok.']),
    '',
  ];
  if (st.hata) lines.push('## Hata', '', st.hata, '');
  lines.push('## Ajanın son raporu', '', lastAnswer.trim() || '_(Ajan son bir özet yazmadı.)_', '');
  lines.push(
    '## Ayrıntı',
    '',
    `- Olay günlüğü: \`gunluk.txt\` (bu klasörde)`,
    st.oturum ? `- Oturumu terminalde sürdürmek için proje klasöründe: \`yonga --devam ${st.oturum}\`` : '',
    `- İşin tüm dosya değişikliklerini geri almak için proje klasöründe: \`yonga geri-al 1 --oturum ${st.oturum ?? '<oturum>'}\` (yalnızca son tur için sayı vermeyin)`,
    '',
  );
  writeAtomic(path.join(dir, 'rapor.md'), lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n'));
}

/** `yonga is _calistir <id>`: işi bu süreçte yürütür. */
export async function runJobProcess(home: Home, root: string, id: string): Promise<number> {
  const dir = jobDir(root, id);
  const raw = readRaw(root, id);
  if (!raw) return 1;
  let st: JobState = raw;
  const logFile = path.join(dir, 'gunluk.txt');
  const log = (line: string) => {
    try {
      appendFileSync(logFile, `[${fmtTime(new Date().toISOString())}] ${line}\n`);
    } catch {
      /* günlük yazılamadı */
    }
  };
  const save = () => {
    st.guncelleme = new Date().toISOString();
    try {
      saveJob(st);
    } catch {
      /* bir sonraki kalp atışında yeniden denenir */
    }
  };
  const marker = path.join(dir, 'durdur');
  if (existsSync(marker)) unlinkSync(marker);

  const deadline = Date.parse(st.bitisHedefi);
  st = { ...st, durum: 'calisiyor', pid: process.pid, hata: null };
  save();

  const cfg = home.agentConfig({ ...(st.sunucu ? { sunucu: st.sunucu } : {}), ...(st.model ? { model: st.model } : {}) });
  cfg.unattended = true;
  cfg.extraHeaders = { ...cfg.extraHeaders, 'x-yonga-oncelik': 'arka-plan' };
  cfg.retryWindowSec = home.config.isYenidenDenemeSn > 0 ? home.config.isYenidenDenemeSn : 1800;
  cfg.jobInfo = { deadline: fmtTime(st.bitisHedefi) };

  let lastAnswer = '';
  let stopReason: 'durduruldu' | 'suresi-doldu' | null = null;
  const files = new Set(st.degisenDosyalar);
  let session: AgentSession | null = null;

  const host: AgentHost = {
    docs: docsHooks(cfg.server),
    emit(ev) {
      const line = eventLine(ev);
      if (line) {
        log(line);
        st.sonEtkinlik = clip(line.split('\n')[0]!, 200);
      }
      switch (ev.t) {
        case 'assistant':
          st.adim++;
          if (ev.content.trim()) lastAnswer = ev.content;
          break;
        case 'model_retry':
          st.kopma++;
          break;
        case 'turn_end': {
          const s: TurnSummary = ev.summary;
          st.tur = s.turn;
          st.token.istem += s.tokens?.prompt ?? 0;
          st.token.uretim += s.tokens?.completion ?? 0;
          st.komutlar += s.commands.length;
          for (const f of s.files) files.add(f.path);
          st.degisenDosyalar = [...files].sort();
          break;
        }
        default:
          break;
      }
      if (line || ev.t === 'turn_end') save();
    },
    async askPermission() {
      return { decision: 'hayir', note: 'Arka plan işi; kullanıcıya sorulamadı.' };
    },
  };

  const stop = (why: 'durduruldu' | 'suresi-doldu') => {
    if (stopReason) return;
    stopReason = why;
    log(why === 'durduruldu' ? 'Durdurma isteği alındı.' : 'Süre doldu; iş durduruluyor.');
    session?.stop();
  };
  const beat = setInterval(save, HEARTBEAT_MS);
  const watch = setInterval(() => {
    if (existsSync(marker)) stop('durduruldu');
    if (Date.now() >= deadline) stop('suresi-doldu');
  }, 2000);
  process.on('SIGINT', () => stop('durduruldu'));
  process.on('SIGTERM', () => stop('durduruldu'));

  try {
    const resumed = !!st.oturum;
    if (st.oturum) {
      session = AgentSession.load(root, st.oturum, cfg, host);
    } else {
      session = AgentSession.create(root, isMode(st.mod) ? st.mod : 'otomatik', cfg, host, isEffort(st.efor) ? st.efor : 'derin');
      st.oturum = session.id;
      save();
    }
    if (session.effort !== st.efor && isEffort(st.efor)) session.setEffort(st.efor);
    home.indexSession(session.id, root);
    log(resumed ? `Oturum sürdürülüyor: ${session.id}` : `Oturum: ${session.id}`);

    let text = resumed
      ? 'İş yeniden başlatıldı (önceki çalıştırıcı süreç kesildi ya da durduruldu). Kaldığın yerden devam et: önce görev listeni ve şimdiye kadar değiştirdiğin dosyaları gözden geçir, sonra işi tamamla.'
      : st.gorev;
    let ekler = resumed ? [] : (st.ekler ?? []);
    for (;;) {
      if (Date.now() >= deadline) stop('suresi-doldu');
      if (stopReason) break;
      await session.send(text, ekler);
      ekler = [];
      const last = [...session.events].reverse().find((e) => e.t === 'turn_end');
      const s = last && last.t === 'turn_end' ? last.summary : null;
      if (stopReason) break;
      if (s?.error) {
        st.durum = 'hata';
        st.hata = s.error;
        break;
      }
      if (s?.stepLimit) {
        st.devam++;
        const left = deadline - Date.now();
        log(`Adım sınırı: iş kendiliğinden sürüyor (${st.devam}. devam, kalan süre ${fmtSpan(left)}).`);
        text =
          `[Otomatik devam] Bu turun adım sınırına ulaşıldı. İşe kaldığın yerden devam et; tamamlanınca ayrıntılı raporu yaz. ` +
          `Kalan süre yaklaşık ${fmtSpan(left)}.`;
        continue;
      }
      st.durum = 'bitti';
      break;
    }
    if (stopReason) st.durum = stopReason;
  } catch (err) {
    st.durum = 'hata';
    st.hata = (err as Error).message;
    log(`✗ Çalıştırıcı hatası: ${st.hata}`);
  } finally {
    clearInterval(beat);
    clearInterval(watch);
  }
  st.bitis = new Date().toISOString();
  st.pid = null;
  st.sonEtkinlik = `İş ${JOB_STATUS_LABEL[st.durum]}`;
  save();
  try {
    writeReport(st, lastAnswer);
  } catch (err) {
    log(`Rapor yazılamadı: ${(err as Error).message}`);
  }
  log(`İş ${JOB_STATUS_LABEL[st.durum]} · ${st.tur} tur · ${st.adim} adım · ${st.degisenDosyalar.length} dosya · rapor.md yazıldı`);
  if (existsSync(marker)) unlinkSync(marker);
  return st.durum === 'hata' ? 1 : 0;
}

// ---------------------------------------------------------------- komut satırı

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const sgr = (code: string) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const c = { dim: sgr('2'), bold: sgr('1'), red: sgr('31'), green: sgr('32'), yellow: sgr('33'), accent: sgr('38;5;173') };

function statusColor(s: JobStatus): (x: string) => string {
  if (s === 'bitti') return c.green;
  if (s === 'hata' || s === 'kesildi') return c.red;
  if (s === 'calisiyor' || s === 'basliyor') return c.accent;
  return c.yellow;
}

function progress(st: JobState): string {
  const start = Date.parse(st.baslangic);
  const end = Date.parse(st.bitisHedefi);
  const now = st.bitis ? Date.parse(st.bitis) : Date.now();
  return `${fmtSpan(now - start)} / ${fmtSpan(end - start)}`;
}

function printJob(st: JobState): void {
  console.log(`${c.bold(st.id)}  ${statusColor(st.durum)(JOB_STATUS_LABEL[st.durum])}`);
  console.log(`  Görev        ${clip(st.gorev.replace(/\s+/g, ' '), 160)}`);
  console.log(`  Efor / mod   ${EFFORT_LABEL[st.efor]} / ${st.mod}`);
  console.log(`  Süre         ${progress(st)} ${c.dim(`(sınır ${fmtTime(st.bitisHedefi)})`)}`);
  console.log(`  İlerleme     ${st.tur} tur · ${st.adim} adım · ${st.komutlar} komut · token ${st.token.istem}/${st.token.uretim}`);
  if (st.kopma || st.devam || st.yenidenBaslatma) console.log(`  Dayanıklılık ${st.kopma} kopma · ${st.devam} otomatik devam · ${st.yenidenBaslatma} yeniden başlatma`);
  if (st.degisenDosyalar.length) console.log(`  Dosyalar     ${st.degisenDosyalar.slice(0, 12).join(', ')}${st.degisenDosyalar.length > 12 ? ` … +${st.degisenDosyalar.length - 12}` : ''}`);
  if (st.sonEtkinlik) console.log(c.dim(`  Son          ${st.sonEtkinlik}`));
  if (st.hata) console.log(c.red(`  Hata         ${st.hata}`));
  const rapor = path.join(jobDir(st.kok, st.id), 'rapor.md');
  if (existsSync(rapor) && !isActive(st)) console.log(c.dim(`  Rapor        ${rapor}`));
  if (st.durum === 'kesildi' || st.durum === 'hata' || st.durum === 'durduruldu' || st.durum === 'suresi-doldu') {
    console.log(c.dim(`  Sürdürmek    yonga is devam ${st.id} [--sure 4sa]`));
  }
}

export interface JobsCliOptions {
  home: Home;
  root: string;
  args: string[];
  flags: Map<string, string | true>;
  /** `--ek` ile verilen dosyalar. */
  ekler?: string[];
}

const USAGE = `Kullanım:
  yonga is baslat "görev" [--efor derin] [--sure 12sa] [--mod otomatik] [--ek <dosya>]
  yonga is liste                 bu klasördeki işler
  yonga is durum [kimlik]        ayrıntı (--json ile durum.json)
  yonga is izle [kimlik]         günlüğü canlı izle (Ctrl+C izlemeyi bırakır, işi durdurmaz)
  yonga is durdur [kimlik]       işi düzgünce durdur
  yonga is devam [kimlik]        kesilen/durdurulan işi aynı oturumdan sürdür [--sure 4sa]
Kimlik verilmezse bu klasördeki en son iş kullanılır; kimliğin sonu ya da başı da yeter.`;

export async function runJobsCli(o: JobsCliOptions): Promise<number> {
  const [sub, ...rest] = o.args;
  const json = o.flags.has('json');
  const flagStr = (k: string) => (typeof o.flags.get(k) === 'string' ? (o.flags.get(k) as string) : undefined);
  try {
    switch (sub) {
      case '_calistir':
        return await runJobProcess(o.home, o.root, rest[0] ?? '');
      case 'baslat': {
        const task = rest.join(' ').trim();
        if (!task) {
          console.error(USAGE);
          return 2;
        }
        const effortFlag = flagStr('efor');
        if (effortFlag !== undefined && !isEffort(effortFlag)) {
          console.error('Geçersiz --efor. Seçenekler: hizli, normal, yuksek, derin');
          return 2;
        }
        const modeFlag = flagStr('mod');
        if (modeFlag !== undefined && !isMode(modeFlag)) {
          console.error('Geçersiz --mod. Seçenekler: sor, otomatik, plan');
          return 2;
        }
        const dur = parseDuration(flagStr('sure') ?? o.home.config.isSuresi);
        if (!dur) {
          console.error('Geçersiz --sure. Örnek: 12sa, 90dk, 1.5sa');
          return 2;
        }
        const mode: AgentMode = isMode(modeFlag) ? modeFlag : 'otomatik';
        const server = flagStr('sunucu');
        const model = flagStr('model') ?? (o.home.config.model && o.home.config.model !== 'otomatik' ? o.home.config.model : undefined);
        const st = startJob({
          home: o.home,
          root: o.root,
          task,
          ekler: (kok, alt) => yoldanEkler(kok, alt, o.ekler ?? []),
          effort: isEffort(effortFlag) ? effortFlag : o.home.config.efor,
          mode,
          durationMs: dur,
          ...(server ? { server } : {}),
          ...(model ? { model } : {}),
        });
        if (json) {
          console.log(JSON.stringify(st));
          return 0;
        }
        console.log(`${c.accent('■')} İş başlatıldı: ${c.bold(st.id)}  ${c.dim(`efor ${EFFORT_LABEL[st.efor]} · mod ${st.mod} · süre ${fmtSpan(dur)}`)}`);
        if (mode === 'sor') console.log(c.yellow('  Uyarı: SOR modunda her dosya değişikliği onay ister; arka plan işinde bunlar reddedilir. --mod otomatik önerilir.'));
        console.log(c.dim(`  Terminali kapatabilirsiniz; iş arka planda sürer.`));
        console.log(c.dim(`  İzlemek: yonga is izle ${st.id}   Durum: yonga is durum ${st.id}   Durdurmak: yonga is durdur ${st.id}`));
        return 0;
      }
      case 'liste':
      case undefined: {
        if (sub === undefined && !json) {
          console.log(USAGE + '\n');
        }
        const jobs = listJobs(o.root);
        if (json) {
          console.log(JSON.stringify(jobs));
          return 0;
        }
        if (!jobs.length) console.log('Bu klasörde iş yok.');
        for (const j of jobs.slice(0, 50)) {
          console.log(
            `${j.id}  ${statusColor(j.durum)(JOB_STATUS_LABEL[j.durum].padEnd(12))}  ${EFFORT_LABEL[j.efor].padEnd(6)}  ${progress(j).padEnd(16)}  ${clip(j.gorev.replace(/\s+/g, ' '), 60)}`,
          );
        }
        return 0;
      }
      case 'durum': {
        const id = resolveJobId(o.root, rest[0]);
        const st = readJob(o.root, id)!;
        if (json) console.log(JSON.stringify(st));
        else printJob(st);
        return 0;
      }
      case 'izle': {
        const id = resolveJobId(o.root, rest[0]);
        const file = path.join(jobDir(o.root, id), 'gunluk.txt');
        let pos = 0;
        const pump = () => {
          if (!existsSync(file)) return;
          const size = statSync(file).size;
          if (size <= pos) return;
          const fd = openSync(file, 'r');
          try {
            const buf = Buffer.alloc(size - pos);
            readSync(fd, buf, 0, buf.length, pos);
            pos = size;
            process.stdout.write(buf.toString('utf8'));
          } finally {
            closeSync(fd);
          }
        };
        // Uzun günlükte yalnızca son kısım.
        if (existsSync(file) && statSync(file).size > 64 * 1024) {
          process.stdout.write(c.dim('… (günlüğün başı atlandı)\n') + readTail(file, 64 * 1024));
          pos = statSync(file).size;
        }
        let stopped = false;
        process.once('SIGINT', () => {
          stopped = true;
        });
        for (;;) {
          pump();
          const st = readJob(o.root, id);
          if (!st || !isActive(st) || stopped) {
            pump();
            if (st && !stopped) console.log(`\n${statusColor(st.durum)(`İş ${JOB_STATUS_LABEL[st.durum]}.`)}${st.hata ? ` ${st.hata}` : ''}`);
            if (stopped) console.log(c.dim('\nİzleme bırakıldı; iş sürüyor.'));
            return 0;
          }
          await new Promise((r) => setTimeout(r, 700));
        }
      }
      case 'durdur': {
        const id = resolveJobId(o.root, rest[0]);
        console.log(c.dim('Durduruluyor…'));
        const st = await stopJob(o.root, id);
        console.log(`İş ${JOB_STATUS_LABEL[st.durum]}: ${st.id}`);
        return 0;
      }
      case 'devam': {
        const id = resolveJobId(o.root, rest[0]);
        const sure = flagStr('sure');
        const dur = sure ? parseDuration(sure) : null;
        if (sure && !dur) {
          console.error('Geçersiz --sure. Örnek: 12sa, 90dk');
          return 2;
        }
        const st = resumeJob(o.home, o.root, id, dur);
        if (json) console.log(JSON.stringify(st));
        else console.log(`İş sürdürülüyor: ${c.bold(st.id)} ${c.dim(`(yeni süre sınırı ${fmtTime(st.bitisHedefi)})`)}`);
        return 0;
      }
      default:
        console.error(USAGE);
        return 2;
    }
  } catch (err) {
    console.error(c.red((err as Error).message));
    return 1;
  }
}
