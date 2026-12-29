// Ajan oturumu: model → araç çağrıları → sonuçlar → model … döngüsü.
// Tüm durum değişiklikleri olay (AgentEvent) olarak kaydedilir ve AYNI `apply` fonksiyonundan geçer;
// böylece diskten yüklenen oturum, canlı oturumla birebir aynı geçmişi (bağlamı) kurar.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type {
  AgentEffort,
  AgentEvent,
  AgentMode,
  AgentSessionInfo,
  AgentToolCall,
  CommandRecord,
  FileChangeStat,
  PermissionDecision,
  PermissionRequest,
  TodoItem,
  ToolchainEntry,
  TurnSummary,
  UndoResult,
} from '@yonga/protocol';
import { completeChat, DEFAULT_LOOP_GUARD, profileMeta, selectableModels, streamChat, usableContext, type ChatMessage, type ModelEndpoint, type ProfileMeta, type RetryPolicy } from './model.ts';
import { cliKaynagi, cliMi, completeCli, streamCli } from './cli-model.ts';
import { EFFORT_DEFAULTS, effortRoute } from './effort.ts';
import { PathGuard } from './paths.ts';
import { Checkpoints } from './checkpoint.ts';
import { decide, type ActionKind, type Grants } from './permissions.ts';
import { isInputError, type DocsHooks, type EmbeddedEnv, type GateRequest, type GateResult, type ToolContext, type ToolOutcome } from './tools.ts';
import { findTool, toolsFor, type Caps } from './registry.ts';
import { C_SOURCE_RE, detectProject, discoverTools, inferCommands, isCProject, quickCheck, toolPath, toolPathDirs, type QuickCheckResult } from '@yonga/embedded';
import { checkNote, isCodePath, nudgeText, TurnVerify } from './verify.ts';
import { agentSystemPrompt, embeddedPromptInfo, readProjectNotes } from './prompt.ts';
import { auditAppend, newSessionId, readSessionEvents, SessionLog, titleFrom } from './store.ts';
import { clip, decodeText } from './text.ts';
import { anmalar, baglamHazirla, GORSEL_SAYISI, type HazirBaglam } from './ekler.ts';
import { gorselBasligi } from './gorsel.ts';
import { diffLines, unifiedDiff } from './diff.ts';
import {
  buildLedger,
  COMPACT_INSTRUCTIONS,
  gorselSec,
  messageChars,
  pruneCandidates,
  renderTranscript,
  searchEvents,
  toWire,
  type HistItem,
} from './context.ts';

export interface AgentConfig {
  /** Gateway kök adresi. */
  server: string;
  /** Normal ve yüksek eforun profili (Gateway'deki model zinciri). */
  profile: string;
  /** Hızlı eforun profili. */
  fastProfile: string;
  /** Yüksek eforun profili ('' = normal profil + x-yonga-efor: yuksek). */
  highProfile: string;
  /** Derin eforun profili. */
  deepProfile: string;
  /** Özetleme ana modelle yapılamazsa kullanılacak profil. */
  summaryProfile: string;
  /** Yeni oturumların eforu. */
  effort: AgentEffort;
  /**
   * Modelin bağlam penceresi (token). null: Gateway'in `/v1/models` ile bildirdiği `context_length`
   * (güvenlik payı düşülerek); o da yoksa 131072.
   */
  contextTokens: number | null;
  /** Bir turdaki en fazla model çağrısı. null: efora göre. */
  maxSteps: number | null;
  /** Model isteğinde ilk veri parçasına kadar bekleme (sn). null: efora göre, 0: sınırsız. */
  firstByteTimeoutSec: number | null;
  /** Akış sürerken iki parça arası en fazla sessizlik (sn). null: efora göre, 0: sınırsız. */
  idleTimeoutSec: number | null;
  /** Geçici model hatalarında (ağ, 5xx, kopma) ilk hatadan itibaren yeniden deneme penceresi (sn). */
  retryWindowSec: number;
  /** Her model isteğine eklenen başlıklar (ör. arka plan işinde x-yonga-oncelik). */
  extraHeaders?: Record<string, string>;
  /** Gözetimsiz çalışma (arka plan işi): onay gerektiren işlemler sorulmadan reddedilir, nedeni modele bildirilir. */
  unattended?: boolean;
  /** Arka plan işi bilgisi (sistem istemine girer). */
  jobInfo?: { deadline: string } | null;
  /** Kod inceleme kipi: inceleme istemi ve report_finding aracı (plan modunda). */
  review?: boolean;
  /** Profili doğrudan seç (efor eşlemesinin yerine; ör. yonga incele --profil). */
  profileOverride?: string | null;
  /**
   * Elle seçilen model (Gateway'deki sunucu adı, GET /api/modeller). null: efora göre. İstek x-yonga-model başlığıyla
   * gider; seçilen model önce denenir, yanıt vermezse eforun zinciri sürer. Düşünme ve zaman aşımı efordan gelir.
   * "cli:<ad>[/<model>]": bu bilgisayardaki harici CLI (cli-model.ts); istek Gateway'e gitmez.
   */
  model?: string | null;
  /** Ayar klasörü: cli.json ve CLI çalışma klasörü burada. Verilmezse CLI kaynakları kullanılamaz. */
  cliDir?: string;
  commandTimeoutSec: number;
  newFileEol: '\n' | '\r\n';
  /** Düşünen modellerde aynı tur içindeki düşünme metnini geri gönder. */
  sendReasoning: boolean;
  appName: string;
  version: string;
  /** Araç yolu ayarları: araç kimliği → çalıştırılabilir dosya (config.json "araclar"). */
  tools?: Record<string, string>;
  /** Kurulum paketiyle gelen araç klasörleri. */
  bundledToolDirs?: string[];
}

/** Gateway bağlam uzunluğunu bildirmezse ve config'te verilmemişse. */
export const FALLBACK_CONTEXT_TOKENS = 131_072;

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  server: 'http://127.0.0.1:8780',
  profile: 'ajan',
  fastProfile: 'hizli',
  highProfile: 'yuksek',
  deepProfile: 'derin',
  summaryProfile: 'hizli',
  effort: 'normal',
  contextTokens: null,
  maxSteps: null,
  firstByteTimeoutSec: null,
  idleTimeoutSec: null,
  retryWindowSec: 120,
  commandTimeoutSec: 300,
  newFileEol: '\n',
  sendReasoning: true,
  appName: 'Yonga',
  version: '0.5.0',
};

export interface PermissionAnswer {
  decision: PermissionDecision;
  note?: string;
}

export interface AgentHost {
  /** Kalıcı ve geçici tüm olaylar. */
  emit(ev: AgentEvent): void;
  /** Kullanıcıya sor. `signal` iptal edilirse reddedilmiş sayılır. */
  askPermission(req: PermissionRequest, signal: AbortSignal): Promise<PermissionAnswer>;
  /** Doküman okuma/yazma ve koleksiyon araması (yoksa bu araçlar sunulmaz). */
  docs?: DocsHooks;
}

interface TurnStats {
  toolCalls: number;
  denied: number;
  commands: CommandRecord[];
  steps: number;
  tokens: { prompt: number; completion: number };
  stepLimit: boolean;
  retries: number;
  verify: TurnVerify;
}

interface ModelReply {
  calls: AgentToolCall[];
  /** Yanıt uzunluk sınırında kesildiği için argümanları yarım kalan araç çağrıları (çalıştırılmaz). */
  truncated: Set<string>;
  finish: string | null;
}

/** Yanıt uzunluk sınırında kesilip araç çağrısı yoksa modelden devam etmesi en çok bu kadar istenir (tur başına). */
const MAX_LENGTH_CONTINUES = 3;

const LENGTH_TOOL_NOTE =
  '[Çalıştırılmadı: yanıtın üretim sınırına (max_tokens) takıldı ve bu araç çağrısının argümanları yarım kaldı. ' +
  'Aynı işi daha küçük parçalarla yeniden dene — ör. büyük dosyayı önce kısa bir write_file ile oluştur, kalanını birkaç edit_file ile ekle.]';

const LENGTH_TEXT_NOTE =
  '[Sistem notu: önceki yanıtın üretim sınırına (max_tokens) takılıp kesildi. Kaldığın yerden kısaca devam et; ' +
  'uzun içerik yazacaksan parçalara böl.]';

/** Bağlam sınırının mesaj ekleri ve @ anmaları için kullanılabilecek kısmı. */
const EK_PAYI = 0.35;

/** Model çağrısı yeniden denemelere rağmen tekrar döngüsünde kaldı (ModelReply.finish). */
const LOOP_FINISH = 'repetition';

/** Döngüde kalan yanıttan sonra modelden en çok bu kadar devam istenir (tur başına; araç çağrısı yapınca sıfırlanır). */
const MAX_LOOP_CONTINUES = 2;

const LOOP_TEXT_NOTE =
  '[Sistem notu: önceki yanıtın aynı metni tekrar tekrar yazan bir döngüye girdi ve tekrarlanan kısmı atıldı. ' +
  'Aynı cümleleri yineleme; kaldığın yerden kısaca devam et. Takıldıysan farklı bir yol dene ya da bir araçla bilgi topla.]';

const rand = () => randomBytes(4).toString('hex');

export class AgentSession {
  readonly id: string;
  readonly root: string;
  readonly created: string;
  mode: AgentMode;
  effort: AgentEffort;
  title = '';
  todos: TodoItem[] = [];
  turn = 0;
  /** Diske yazılmış olaylar (seq = indeks + 1). */
  readonly events: AgentEvent[] = [];
  /** Akış sürerken o ana kadarki yanıt (yeniden bağlanan arayüz için). */
  partial: { content: string; reasoning: string } | null = null;
  lastContext: { used: number; limit: number } | null = null;
  host: AgentHost;

  private readonly cfg: AgentConfig;
  private readonly guard: PathGuard;
  private readonly log: SessionLog;
  private readonly checkpoints: Checkpoints;
  private history: HistItem[] = [];
  private readonly pruned = new Set<string>();
  private pendingNotes: string[] = [];
  private readonly grants: Grants = { files: new Set(), commands: new Set() };
  private readonly readState = new Map<string, number>();
  private abort: AbortController | null = null;
  private charsPerToken = 3;
  /** Etkin bağlam sınırı (her turun başında config ya da Gateway'den belirlenir). */
  private contextLimit: number;
  /** Elle seçilen model (oturum boyunca; /model). */
  private modelChoice: string | null;
  /** Gateway yüksek eforun profilini tanımıyor (eski sürüm). */
  private highMissing = false;
  /** Bu turun görselleri seçili modelden başka, görsel destekli bir modele gidiyor: onun bağlam sınırı (bilinmiyorsa 0). */
  private gorselModeli: { baglam: number } | null = null;
  /** Bu turdan önceki görseller modele yeniden verilmez (0: en yeni GORSEL_SAYISI tanesi her turda verilir). */
  private gorselTurdan = 0;
  private updatedAt: string;
  /** Araç zinciri ve proje (oturumun ilk turunda bir kez; sistem istemi sabit kalsın diye). */
  private env: { embedded: EmbeddedEnv | null; tools: ToolchainEntry[]; extraPath: string[]; promptInfo: string | null; caps: Caps } | null = null;

  private constructor(root: string, id: string, cfg: AgentConfig, host: AgentHost, created: string, mode: AgentMode) {
    this.guard = new PathGuard(root);
    this.root = this.guard.root;
    this.id = id;
    this.cfg = cfg;
    this.host = host;
    this.created = created;
    this.updatedAt = created;
    this.mode = mode;
    this.effort = cfg.effort;
    this.modelChoice = cfg.model || null;
    this.contextLimit = cfg.contextTokens ?? FALLBACK_CONTEXT_TOKENS;
    this.log = new SessionLog(this.root, id);
    this.checkpoints = new Checkpoints(this.root, id);
  }

  static create(root: string, mode: AgentMode, cfg: AgentConfig, host: AgentHost, effort: AgentEffort = cfg.effort): AgentSession {
    const s = new AgentSession(root, newSessionId(), cfg, host, new Date().toISOString(), mode);
    s.record({ t: 'session', id: s.id, root: s.root, mode, created: s.created, version: cfg.version, effort });
    return s;
  }

  static load(root: string, id: string, cfg: AgentConfig, host: AgentHost): AgentSession {
    const evs = readSessionEvents(root, id);
    const head = evs.find((e) => e.t === 'session');
    if (!head || head.t !== 'session') throw new Error('Oturum kaydı bozuk (başlık yok)');
    const s = new AgentSession(root, id, cfg, host, head.created, head.mode);
    for (const ev of evs) {
      s.apply(ev);
      s.events.push(ev);
      if (ev.t === 'user') s.updatedAt = ev.at;
    }
    return s;
  }

  get busy(): boolean {
    return this.abort !== null;
  }

  info(): AgentSessionInfo {
    return {
      id: this.id,
      root: this.root,
      title: this.title || 'Yeni oturum',
      mode: this.mode,
      created: this.created,
      updated: this.updatedAt,
      turns: this.turn,
      busy: this.busy,
      effort: this.effort,
      model: this.modelChoice,
    };
  }

  /** Elle seçilen model (Gateway sunucu adı); null = efora göre. */
  get model(): string | null {
    return this.modelChoice;
  }

  /** Sonraki model çağrılarından itibaren geçerli. null ya da "otomatik": efora göre. */
  setModel(name: string | null): void {
    const n = name?.trim();
    this.modelChoice = n && n.toLowerCase() !== 'otomatik' ? n : null;
  }

  /** Etkin bağlam sınırı (token). */
  get contextTokens(): number {
    return this.contextLimit;
  }

  // ------------------------------------------------------------ olaylar

  private emit(ev: AgentEvent): void {
    try {
      this.host.emit(ev);
    } catch {
      /* arayüz hatası ajanı durdurmamalı */
    }
  }

  private record(ev: AgentEvent): void {
    this.log.append(ev);
    this.apply(ev);
    this.events.push(ev);
    this.emit(ev);
  }

  /** Olayın oturum durumuna (özellikle model geçmişine) etkisi. Canlı ve yükleme için ortak. */
  private apply(ev: AgentEvent): void {
    switch (ev.t) {
      case 'session':
        this.mode = ev.mode;
        if (ev.effort) this.effort = ev.effort;
        break;
      case 'mode':
        this.mode = ev.mode;
        break;
      case 'effort':
        this.effort = ev.effort;
        break;
      case 'steer':
        this.history.push({ turn: ev.turn, msg: { role: 'user', content: ev.text } });
        break;
      case 'user': {
        this.turn = ev.turn;
        if (!this.title) this.title = titleFrom(ev.text);
        const notes = this.pendingNotes.splice(0);
        const content = notes.length ? `${notes.join('\n')}\n\n${ev.text}` : ev.text;
        const gorseller = (ev.ekler ?? []).filter((e) => e.tur === 'gorsel' && !e.uyari).map((e) => e.yol);
        const yollar = (ev.ekler ?? []).map((e) => e.yol).join(', ');
        this.history.push({
          turn: ev.turn,
          msg: { role: 'user', content, ...(gorseller.length ? { gorseller } : {}) },
          ...(yollar ? { kisa: `[Bu mesajın eklerinin içeriği bağlamı korumak için kaldırıldı: ${yollar}. Gerekirse yeniden oku.]\n\n${content}` } : {}),
        });
        break;
      }
      case 'baglam': {
        const h = this.history.findLast((x) => x.turn === ev.turn && x.msg.role === 'user');
        if (h) h.msg.content = `${ev.metin}\n\n${h.msg.content ?? ''}`;
        break;
      }
      case 'assistant': {
        const msg: ChatMessage = { role: 'assistant', content: ev.content };
        if (ev.reasoning) msg.reasoning_content = ev.reasoning;
        if (ev.toolCalls.length) {
          msg.tool_calls = ev.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args } }));
        }
        this.history.push({ turn: ev.turn, msg });
        break;
      }
      case 'tool_result':
        this.history.push({ turn: this.turn, msg: { role: 'tool', tool_call_id: ev.id, content: ev.output } });
        break;
      case 'todo':
        this.todos = ev.items;
        break;
      case 'prune':
        for (const id of ev.ids) this.pruned.add(id);
        break;
      case 'compact':
        this.history = [
          { turn: ev.upToTurn - 1, msg: { role: 'user', content: ev.summary } },
          { turn: ev.upToTurn - 1, msg: { role: 'assistant', content: 'Oturum özetini ve defteri okudum; kaldığımız yerden devam ediyorum.' } },
          ...this.history.filter((h) => h.turn >= ev.upToTurn),
        ];
        break;
      case 'undo':
        this.pendingNotes.push(
          `[Not: kullanıcı ${ev.turn}. turdan itibaren yaptığın dosya değişikliklerini geri aldı: ${ev.restored.join(', ') || '—'}` +
            `${ev.conflicts.length ? `; elle değiştirildiği için geri alınmayanlar: ${ev.conflicts.join(', ')}` : ''}. Bu dosyaları yeniden okumadan düzenleme.]`,
        );
        break;
      case 'turn_end':
        if (ev.summary.context) this.lastContext = ev.summary.context;
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------ kullanıcı eylemleri

  setMode(mode: AgentMode): void {
    if (mode !== this.mode) this.record({ t: 'mode', mode });
  }

  /** Sonraki model çağrılarından itibaren geçerli (çalışan istek etkilenmez). */
  setEffort(effort: AgentEffort): void {
    if (effort !== this.effort) this.record({ t: 'effort', effort });
  }

  /** Seçilen model harici bir CLI ise kaynağı (ayar her çağrıda taze okunur); değilse null. Kapalıysa hata fırlatır. */
  private cliSecimi(): ReturnType<typeof cliKaynagi> | null {
    if (!cliMi(this.modelChoice)) return null;
    if (!this.cfg.cliDir) throw new Error('Bu ortamda CLI kaynakları kullanılamıyor.');
    return cliKaynagi(this.cfg.cliDir, this.modelChoice);
  }

  /** Etkin efora göre model ucu, yeniden deneme politikası ve adım sınırı. */
  modelPlan(): { ep: ModelEndpoint; policy: RetryPolicy; maxSteps: number } {
    const c = this.cfg;
    // Eski Gateway'de "yuksek" profili yoksa yüksek efor normal profile x-yonga-efor: yuksek başlığıyla gider
    const route = effortRoute(this.effort, { normal: c.profile, hizli: c.fastProfile, yuksek: this.highMissing ? undefined : c.highProfile, derin: c.deepProfile });
    const d = EFFORT_DEFAULTS[this.effort];
    const ms = (v: number | null, def: number) => Math.max(0, v ?? def) * 1000;
    return {
      ep: {
        server: c.server,
        profile: c.profileOverride || route.profile,
        headers: { ...route.headers, ...c.extraHeaders, ...(this.modelChoice && !cliMi(this.modelChoice) ? { 'x-yonga-model': this.modelChoice } : {}) },
        firstByteTimeoutMs: ms(c.firstByteTimeoutSec, d.firstByteSec),
        idleTimeoutMs: ms(c.idleTimeoutSec, d.idleSec),
      },
      policy: { windowMs: Math.max(0, c.retryWindowSec) * 1000 },
      maxSteps: c.maxSteps ?? d.maxSteps,
    };
  }

  /**
   * Bağlam sınırını belirle: config'te açıkça verildiyse o; yoksa Gateway'in bildirdiği context_length (payla).
   * Gateway'in profil listesine göre yüksek eforun profili de burada belirlenir.
   */
  private async resolveContext(): Promise<void> {
    await this.modelBaglami();
    if (this.gorselModeli?.baglam) this.contextLimit = Math.min(this.contextLimit, usableContext(this.gorselModeli.baglam));
  }

  private async modelBaglami(): Promise<void> {
    const cli = this.cliSecimi();
    if (cli) {
      // Araç tanımları istem metninin içindedir ve CLI çoğu zaman kullanım bildirmez: payı baştan düşülür.
      const araclar = Math.ceil(JSON.stringify(toolsFor(this.mode, this.caps()).map((t) => t.spec)).length / 3);
      this.contextLimit = this.cfg.contextTokens ?? Math.max(2048, usableContext(cli.kaynak.baglam) - araclar);
      return;
    }
    let meta: ProfileMeta[] | null = null;
    try {
      meta = await profileMeta(this.cfg.server);
    } catch {
      meta = null;
    }
    this.highMissing = !!meta && meta.length > 0 && !meta.some((p) => p.id === this.cfg.highProfile);
    const profile = this.modelPlan().ep.profile;
    if (this.cfg.contextTokens) {
      this.contextLimit = this.cfg.contextTokens;
      return;
    }
    try {
      // Elle seçilen modelin bağlamı profilinkinden farklı olabilir (ör. hızlı eforun küçük modeli)
      if (this.modelChoice) {
        const sec = (await selectableModels(this.cfg.server))?.find((m) => m.ad === this.modelChoice);
        if (sec?.baglam) {
          this.contextLimit = usableContext(sec.baglam);
          return;
        }
      }
      const m = meta?.find((p) => p.id === profile);
      this.contextLimit = m?.contextLength ? usableContext(m.contextLength) : FALLBACK_CONTEXT_TOKENS;
    } catch {
      this.contextLimit = FALLBACK_CONTEXT_TOKENS;
    }
  }

  stop(): void {
    this.abort?.abort();
  }

  undoableTurns(): number[] {
    return this.checkpoints.turns();
  }

  undo(turn?: number, force = false): UndoResult {
    if (this.busy) throw new Error('Ajan çalışırken geri alma yapılamaz; önce durdurun.');
    const turns = this.checkpoints.turns();
    if (!turns.length) throw new Error('Geri alınacak dosya değişikliği yok.');
    const from = turn ?? turns[0]!;
    const r = this.checkpoints.undo(from, force);
    for (const rel of r.restored) this.readState.delete(path.join(this.root, ...rel.split('/')));
    this.record({ t: 'undo', turn: from, restored: r.restored, conflicts: r.conflicts });
    return r;
  }

  /**
   * Mesajın eklerini ve @ ile anılan dosyaları okur. Hata fırlatmaz: okunamayan dosyanın nedeni eke yazılır.
   * Bütçe modelin bağlamına göredir; uzun dosyanın sığmayan kısmını model araçlarıyla okur.
   */
  private async baglamKur(turn: number, text: string, dosyalar: string[]): Promise<HazirBaglam> {
    this.gorselModeli = null;
    this.gorselTurdan = 0;
    let sorgu: ReturnType<AgentSession['gorselYetenegi']> | null = null;
    const yetenek = () => (sorgu ??= this.gorselYetenegi());
    if (this.history.some((h) => h.msg.gorseller)) {
      // Görselleri başka bir model okuyorsa yalnızca bu turunkiler verilir: sonraki turlar seçili modele döner.
      const g = await yetenek();
      this.gorselTurdan = g.engel ? Infinity : g.baska ? turn : 0;
    }
    if (!dosyalar.length && !anmalar(text, this.guard).length) return { ekler: [], metin: '' };
    await this.resolveContext().catch(() => {}); // aynı hata turun içinde yeniden alınır ve bildirilir
    const r = await baglamHazirla({
      guard: this.guard,
      text,
      dosyalar,
      docs: this.host.docs,
      readState: this.readState,
      butce: Math.floor(this.contextLimit * EK_PAYI * this.charsPerToken),
      gorselEngeli: async () => (await yetenek()).engel,
    });
    if (r.ekler.some((e) => e.tur === 'gorsel' && !e.uyari)) this.gorselModeli = (await yetenek()).baska;
    return r;
  }

  /** Görsel verilebilir mi? Seçili model göremiyorsa Gateway isteği görsel destekli modele yönlendirir (`baska`). */
  private async gorselYetenegi(): Promise<{ engel: string | null; baska: { baglam: number } | null }> {
    if (cliMi(this.modelChoice)) return { engel: 'seçili CLI modeline görsel aktarılamıyor', baska: null };
    const l = await selectableModels(this.cfg.server).catch(() => null);
    if (!l) return { engel: 'model sunucusundan görsel desteği öğrenilemedi', baska: null };
    const secili = this.modelChoice ? l.find((m) => m.ad === this.modelChoice) : l.find((m) => m.eforlar.includes(this.effort));
    if (secili?.gorsel === true) return { engel: null, baska: null };
    const goren = l.filter((m) => m.gorsel === true);
    if (goren.length) {
      const baglamlar = goren.map((m) => m.baglam).filter((b) => b !== null);
      return { engel: null, baska: { baglam: baglamlar.length ? Math.min(...baglamlar) : 0 } };
    }
    // Destek henüz sorgulanmamış olabilir: karar Gateway'in.
    if (l.some((m) => m.gorsel === null)) return { engel: null, baska: null };
    return { engel: 'kurulu modellerin hiçbiri görsel okuyamıyor', baska: null };
  }

  /**
   * Bir kullanıcı turu: görev bitene, kullanıcı durdurana ya da adım sınırına kadar.
   * `dosyalar`: mesaja eklenen, proje içindeki dosyalar (dışarıdan gelenler önce ekiProjeyeAl ile alınır).
   */
  async send(text: string, dosyalar: string[] = []): Promise<void> {
    if (this.abort) throw new Error('Ajan şu anda çalışıyor.');
    const ac = new AbortController();
    this.abort = ac;
    const started = Date.now();
    const turn = this.turn + 1;
    const stats: TurnStats = { toolCalls: 0, denied: 0, commands: [], steps: 0, tokens: { prompt: 0, completion: 0 }, stepLimit: false, retries: 0, verify: new TurnVerify() };
    let error: string | undefined;
    this.updatedAt = new Date().toISOString();
    try {
      const { ekler, metin } = await this.baglamKur(turn, text, dosyalar);
      this.record({ t: 'user', turn, text, at: this.updatedAt, ...(ekler.length ? { ekler } : {}) });
      if (metin) this.record({ t: 'baglam', turn, metin });
      if (this.gorselModeli) this.record({ t: 'notice', text: 'Seçili model görsel okuyamıyor; bu turun istekleri görsel destekli modele gidiyor.' });
      await this.prepareEnv();
      await this.upgradeEnv();
      await this.resolveContext();
      let lengthContinues = 0;
      let loopContinues = 0;
      for (let step = 0; ; step++) {
        if (ac.signal.aborted) break;
        const maxSteps = this.modelPlan().maxSteps;
        if (step >= maxSteps) {
          stats.stepLimit = true;
          this.record({
            t: 'notice',
            text: this.cfg.unattended
              ? `Bu turdaki adım sınırına ulaşıldı (${maxSteps}).`
              : `Bu turdaki adım sınırına ulaşıldı (${maxSteps}). Devam etmesi için "devam et" yazın.`,
          });
          break;
        }
        await this.manageContext(turn, ac.signal, stats);
        stats.steps++;
        const reply = await this.callModel(turn, ac.signal, stats);
        if (!reply.calls.length) {
          // Metin yanıtı uzunluk sınırında kesildi: modelden kaldığı yerden devam etmesini iste.
          if (reply.finish === 'length' && !ac.signal.aborted && lengthContinues < MAX_LENGTH_CONTINUES) {
            lengthContinues++;
            this.record({ t: 'notice', text: 'Model yanıtı uzunluk sınırında kesildi; devam etmesi isteniyor.' });
            this.record({ t: 'steer', turn, text: LENGTH_TEXT_NOTE });
            continue;
          }
          // Yeniden denemelerde de tekrar döngüsünde kaldı: tekrarlanan kısım atıldı; devam iste, olmazsa turu hata ile bitir.
          if (reply.finish === LOOP_FINISH && !ac.signal.aborted) {
            if (loopContinues >= MAX_LOOP_CONTINUES) {
              throw new Error(
                'Model aynı metni tekrar eden bir döngüden çıkamadı; tur durduruldu. Görevi daha küçük adımlara bölerek ya da ' +
                  'başka bir efor/modelle yeniden deneyebilirsiniz.',
              );
            }
            loopContinues++;
            this.record({ t: 'notice', text: 'Model tekrar döngüsünden çıkamadı; tekrarlanan kısım atıldı, modelden yinelemeden devam etmesi istendi.' });
            this.record({ t: 'steer', turn, text: LOOP_TEXT_NOTE });
            continue;
          }
          // Kod değişti ama derlenmedi / derleyici hatası kaldı: bir kez uyar, devam ettir.
          if (!ac.signal.aborted && stats.verify.lastChange) {
            await stats.verify.refresh((rel) => this.recheck(rel, ac.signal));
            if (this.mode !== 'plan' && !stats.verify.nudged && stats.verify.pending()) {
              stats.verify.nudged = true;
              await this.upgradeEnv();
              this.record({ t: 'notice', text: 'Değiştirilen kod doğrulanmadı; modelden derleyip hataları düzeltmesi istendi.' });
              this.record({ t: 'steer', turn, text: nudgeText(stats.verify, this.buildHint()) });
              continue;
            }
          }
          break;
        }
        lengthContinues = 0;
        loopContinues = 0;
        for (const call of reply.calls) {
          if (ac.signal.aborted) {
            this.record({ t: 'tool_result', id: call.id, name: call.name, title: call.name, ok: false, denied: false, output: '[Kullanıcı durdurdu; çalıştırılmadı.]' });
            continue;
          }
          if (reply.truncated.has(call.id)) {
            this.record({ t: 'tool_result', id: call.id, name: call.name, title: call.name, ok: false, denied: false, output: LENGTH_TOOL_NOTE });
            continue;
          }
          await this.runTool(call, turn, stats, ac.signal);
        }
      }
    } catch (err) {
      if (!ac.signal.aborted) {
        error = (err as Error).message;
        this.record({ t: 'error', message: error });
      }
    } finally {
      this.partial = null;
      this.record({ t: 'turn_end', summary: this.summarize(turn, stats, started, ac.signal.aborted, error) });
      this.abort = null;
    }
  }

  // ------------------------------------------------------------ doğrulama (derleyici denetimi)

  /** Yazılan C/C++ dosyasını derleyiciyle denetler; derleme komutlarını ve derleme aracını izler. */
  private async afterTool(name: string, args: Record<string, unknown>, out: ToolOutcome, stats: TurnStats, commandsBefore: number, signal: AbortSignal): Promise<ToolOutcome> {
    const v = stats.verify;
    v.commands(stats.commands.slice(commandsBefore));
    if (name === 'build' && out.ok) v.built();
    if ((name !== 'write_file' && name !== 'edit_file') || !out.ok || typeof args.path !== 'string') return out;
    let abs: string;
    try {
      abs = this.guard.resolve(args.path);
    } catch {
      return out;
    }
    const rel = this.guard.rel(abs);
    if (!isCodePath(rel)) return out;
    v.codeChanged();
    // Boş klasörde başlayan tur kod/CMake yazınca derleme araçları bir sonraki adımdan itibaren sunulur.
    const note = (await this.upgradeEnv()) ? `\n[Klasör artık bir C/C++ projesi: derlemek için build, testler için run_tests aracını kullan.]` : '';
    if (!C_SOURCE_RE.test(rel)) return note ? { ...out, output: out.output + note } : out;
    const r = await this.quickCheckFile(abs, signal);
    if (!r) return note ? { ...out, output: out.output + note } : out;
    // Derleyici kurulumu eksikse (standart kütüphane yok) hata sayısı kodun durumu değildir.
    if (!r.timedOut && !r.toolchainMissing) v.checked(rel, r.errors);
    return { ...out, output: out.output + checkNote(r, v.shown) + note };
  }

  private async quickCheckFile(abs: string, signal: AbortSignal): Promise<QuickCheckResult | null> {
    if (!this.env?.tools.length || signal.aborted) return null;
    try {
      return await quickCheck({ root: this.root, file: abs, project: detectProject(this.root), tools: this.env.tools, extraPath: this.env.extraPath, signal, timeoutMs: 30_000 });
    } catch {
      return null;
    }
  }

  /** Hata kaydı olan dosyanın güncel hata sayısı (dosya silindiyse 0, denetlenemezse null). */
  private async recheck(rel: string, signal: AbortSignal): Promise<number | null> {
    const abs = path.join(this.root, ...rel.split('/'));
    if (!existsSync(abs)) return 0;
    const r = await this.quickCheckFile(abs, signal);
    return r && !r.timedOut && !r.toolchainMissing ? r.errors : null;
  }

  /** Uyarıda modele önerilen derleme yolu. */
  private buildHint(): string {
    try {
      const p = detectProject(this.root);
      const cmd = p.commands.derleme ?? inferCommands(p, this.env?.tools ?? []).derleme;
      if (this.env?.caps.cpp) return `build aracıyla derle${cmd ? ` (komut: ${cmd})` : ''}`;
      if (cmd) return `run_command ile derle: \`${cmd}\``;
    } catch {
      /* proje okunamadı */
    }
    return 'değişen dosyaları run_command ile derleyiciyle derle (proje çok dosyalıysa bir CMakeLists.txt de yaz ve onunla derle)';
  }

  /** Oturum boş/C dışı bir klasörde başladıysa ve sonradan C/C++ projesi olduysa derleme araçlarını açar (açtıysa true). */
  private async upgradeEnv(): Promise<boolean> {
    if (!this.env || this.env.caps.cpp) return false;
    try {
      if (!isCProject(detectProject(this.root))) return false;
    } catch {
      return false;
    }
    this.env = null;
    await this.prepareEnv();
    return !!(this.env as { caps: Caps } | null)?.caps.cpp; // prepareEnv this.env'i yeniden kurar
  }

  // ------------------------------------------------------------ ortam (araç zinciri, proje)

  private async prepareEnv(): Promise<void> {
    if (this.env) return;
    try {
      const tools = await discoverTools({ overrides: this.cfg.tools, bundledDirs: this.cfg.bundledToolDirs });
      const p = detectProject(this.root);
      const cpp = isCProject(p);
      this.env = {
        tools,
        extraPath: toolPathDirs(tools),
        embedded: cpp ? { tools, changedFiles: () => this.checkpoints.paths() } : null,
        promptInfo: cpp ? embeddedPromptInfo(p, tools) : null,
        // Oturum boyunca sabit (önbellek öneki): araç listesi oturum başındaki keşfe göre belirlenir.
        caps: {
          cpp,
          clangd: cpp && !!toolPath(tools, 'clangd'),
          sim: cpp && (!!toolPath(tools, 'qemu-system-arm') || !!toolPath(tools, 'renode') || !!p.commands.simulasyon),
        },
      };
    } catch {
      this.env = { tools: [], extraPath: [], embedded: null, promptInfo: null, caps: {} };
    }
  }

  private caps(): Caps {
    return { docs: !!this.host.docs, review: !!this.cfg.review, ...this.env?.caps };
  }

  // ------------------------------------------------------------ model

  private wire(turn: number): ChatMessage[] {
    const system = agentSystemPrompt({
      appName: this.cfg.appName,
      root: this.root,
      mode: this.mode,
      platform: process.platform,
      projectNotes: readProjectNotes(this.root),
      docs: !!this.host.docs,
      embedded: this.env?.promptInfo ?? null,
      job: this.cfg.unattended ? (this.cfg.jobInfo ?? { deadline: null }) : null,
      review: !!this.cfg.review,
    });
    const gorseller = cliMi(this.modelChoice) ? undefined : gorselSec(this.history, GORSEL_SAYISI, this.gorselTurdan);
    return [{ role: 'system', content: system }, ...toWire(this.history, this.pruned, turn, this.cfg.sendReasoning, gorseller)];
  }

  /** Görselleri çok parçalı içeriğe çevirir (dosyadan, her istekte). */
  private gorselliMesajlar(messages: ChatMessage[]): unknown[] {
    return messages.map((m) => {
      if (!m.gorseller) return m;
      const { gorseller, ...rest } = m;
      const parcalar: unknown[] = [];
      let not = '';
      for (const y of gorseller) {
        try {
          const b = readFileSync(this.guard.resolve(y));
          parcalar.push({ type: 'image_url', image_url: { url: `data:${gorselBasligi(b)?.mime ?? 'image/png'};base64,${b.toString('base64')}` } });
        } catch {
          not += `[Görsel dosyası bulunamadı: ${y}]\n`;
        }
      }
      return parcalar.length ? { ...rest, content: [...parcalar, { type: 'text', text: not + (rest.content ?? '') }] } : { ...rest, content: not + (rest.content ?? '') };
    });
  }

  private estimate(turn: number): number {
    return Math.round(messageChars(this.wire(turn)) / this.charsPerToken);
  }

  private async callModel(turn: number, signal: AbortSignal, stats: TurnStats): Promise<ModelReply> {
    const messages = this.wire(turn);
    const limit = this.contextLimit;
    const plan = this.modelPlan();
    this.lastContext = { used: Math.round(messageChars(messages) / this.charsPerToken), limit };
    this.emit({ t: 'usage', ...this.lastContext });
    this.emit({ t: 'assistant_start', turn });
    let partial = { content: '', reasoning: '' };
    this.partial = partial;
    let backend: string | null = null;
    let finish: string | null = null;
    let usage: { prompt: number; completion: number } | null = null;
    const acc = new Map<number, { id: string; name: string; args: string }>();

    try {
      const tools = toolsFor(this.mode, this.caps()).map((t) => t.spec);
      const cli = this.cliSecimi();
      const stream = cli
        ? streamCli({ ...cli, messages, tools, dir: this.cfg.cliDir!, politika: plan.policy }, signal)
        : streamChat(plan.ep, { messages: this.gorselliMesajlar(messages), tools, tool_choice: 'auto' }, signal, plan.policy, DEFAULT_LOOP_GUARD);
      for await (const p of stream) {
        switch (p.type) {
          case 'backend':
            backend = p.name;
            break;
          case 'delta':
            partial.content += p.text;
            this.emit({ t: 'delta', text: p.text });
            break;
          case 'reasoning':
            partial.reasoning += p.text;
            this.emit({ t: 'reasoning', text: p.text });
            break;
          case 'tool': {
            let t = acc.get(p.index);
            if (!t) {
              t = { id: '', name: '', args: '' };
              acc.set(p.index, t);
            }
            if (p.id && !t.id) t.id = p.id;
            if (p.name && !t.name) t.name = p.name;
            if (p.args) t.args += p.args;
            break;
          }
          case 'usage':
            usage = { prompt: p.prompt, completion: p.completion };
            if (p.prompt > 0) {
              // Gerçek token sayısıyla karakter/token oranını kalibre et.
              this.charsPerToken = Math.min(6, Math.max(1.5, messageChars(messages) / p.prompt));
              this.lastContext = { used: p.prompt + p.completion, limit };
              this.emit({ t: 'usage', ...this.lastContext });
            }
            break;
          case 'finish':
            finish = p.reason;
            break;
          case 'loop':
            // Yeniden denemelerde de döngüye girdi: tekrarlanan kısım atılır, döngüden önceki metin tutulur.
            if (p.channel === 'content') partial.content = partial.content.slice(0, p.keep);
            else partial.reasoning = partial.reasoning.slice(0, p.keep);
            finish = LOOP_FINISH;
            break;
          case 'retry':
            // Kopan denemenin kısmi çıktısı atılır; yeni deneme sıfırdan başlar.
            stats.retries++;
            partial = { content: '', reasoning: '' };
            this.partial = partial;
            acc.clear();
            finish = null;
            usage = null;
            this.record({ t: 'model_retry', turn, attempt: p.attempt, reason: p.reason, waitMs: p.waitMs, discarded: p.partial });
            this.emit({ t: 'assistant_start', turn });
            break;
        }
      }
    } catch (err) {
      this.partial = null;
      if (!signal.aborted) {
        if (partial.content || partial.reasoning) {
          this.record({ t: 'assistant', turn, content: partial.content, reasoning: partial.reasoning, toolCalls: [], backend });
        }
        throw err;
      }
    }
    this.partial = null;
    if (usage) {
      stats.tokens.prompt += usage.prompt;
      stats.tokens.completion += usage.completion;
    }

    const calls: AgentToolCall[] = signal.aborted
      ? []
      : [...acc.entries()]
          .sort(([a], [b]) => a - b)
          .map(([, t], i) => ({ id: t.id || `call_${turn}_${i}_${rand()}`, name: t.name || 'bilinmeyen', args: t.args || '{}' }));
    const truncated = new Set<string>();
    if (finish === 'length' || finish === LOOP_FINISH) {
      for (const c of calls) {
        try {
          JSON.parse(c.args);
        } catch {
          truncated.add(c.id);
          // Yarım JSON geçmişe girmesin: bazı sohbet şablonları argümanları ayrıştırır ve bozuk JSON'da istek düşer.
          c.args = '{}';
        }
      }
    }
    if (signal.aborted && !partial.content && !partial.reasoning) return { calls: [], truncated, finish };
    this.record({ t: 'assistant', turn, content: partial.content, reasoning: partial.reasoning, toolCalls: calls, backend });
    return { calls, truncated, finish };
  }

  // ------------------------------------------------------------ bağlam yönetimi

  private async manageContext(turn: number, signal: AbortSignal, stats: TurnStats): Promise<void> {
    const limit = this.contextLimit;
    if (this.estimate(turn) < limit * 0.55) return;

    // 1) Önceki turların araç çıktıları (konuşma ve yazılan kod korunur).
    let ids = pruneCandidates(this.history, this.pruned, turn - 1, 6);
    if (ids.length) this.record({ t: 'prune', ids });
    if (this.estimate(turn) < limit * 0.55) return;
    ids = pruneCandidates(this.history, this.pruned, turn + 1, 6);
    if (ids.length) this.record({ t: 'prune', ids });
    if (this.estimate(turn) < limit * 0.7) return;

    // 2) Eski turları özetle; son turlar kelimesi kelimesine kalır.
    await this.compact(turn, signal, stats);

    // 3) Tek bir tur bile sığmıyorsa son birkaç çıktı dışında kısalt.
    if (this.estimate(turn) > limit * 0.85) {
      ids = pruneCandidates(this.history, this.pruned, turn + 1, 2);
      if (ids.length) this.record({ t: 'prune', ids });
    }
  }

  private async compact(turn: number, signal: AbortSignal, stats: TurnStats): Promise<void> {
    const limit = this.contextLimit;
    const cpt = this.charsPerToken;
    const tokensBefore = this.estimate(turn);
    const chars = (items: HistItem[]) => messageChars(toWire(items, this.pruned, turn, false));

    // Korunacak son turlar: bağlamın ~%30'una kadar, içinde bulunulan tur her zaman.
    const turns = [...new Set(this.history.map((h) => h.turn))].sort((a, b) => a - b);
    let upTo = turn;
    let kept = chars(this.history.filter((h) => h.turn >= turn));
    for (let i = turns.length - 1; i >= 0; i--) {
      const t = turns[i]!;
      if (t >= turn) continue;
      const c = chars(this.history.filter((h) => h.turn === t));
      if ((kept + c) / cpt > limit * 0.3) break;
      kept += c;
      upTo = t;
    }
    const old = this.history.filter((h) => h.turn < upTo);
    if (!old.length) return;

    this.emit({ t: 'notice', text: 'Bağlam doluyor: eski turlar özetleniyor…' });
    const transcript = clip(renderTranscript(old, this.pruned), Math.floor(limit * 0.5 * cpt));
    let summary = '';
    const plan = this.modelPlan();
    const cli = this.cliSecimi();
    const istek: ChatMessage[] = [
      { role: 'system', content: COMPACT_INSTRUCTIONS },
      { role: 'user', content: transcript },
    ];
    // CLI seçiliyse özet de CLI'dan istenir (Gateway'e düşülmez); alınamazsa yalnızca oturum defteri kalır.
    for (const profile of cli ? ['cli'] : [plan.ep.profile, this.cfg.summaryProfile]) {
      try {
        const r = cli
          ? await completeCli({ ...cli, messages: istek, dir: this.cfg.cliDir!, politika: plan.policy }, signal)
          : await completeChat({ ...plan.ep, profile, headers: profile === plan.ep.profile ? plan.ep.headers : this.cfg.extraHeaders }, istek, signal, 4000, plan.policy);
        if (r.usage) {
          stats.tokens.prompt += r.usage.prompt;
          stats.tokens.completion += r.usage.completion;
        }
        summary = r.content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
        if (summary) break;
      } catch (err) {
        if (signal.aborted) throw err;
      }
    }
    if (!summary) summary = '(Model özeti üretilemedi; yalnızca oturum defteri var. Ayrıntılar için session_search kullan.)';

    const ledger = buildLedger(this.events, upTo, this.todos);
    const text =
      `[OTURUM ÖZETİ — ${upTo}. turdan önceki konuşma bağlam sınırı nedeniyle özetlendi. ` +
      `Tam döküm diskte duruyor: ayrıntı için session_search, yazdığın kod için session_diff kullan.]\n\n` +
      `${ledger}\n\n## Özet\n${summary}`;
    this.record({ t: 'compact', upToTurn: upTo, summary: text, tokensBefore });
  }

  // ------------------------------------------------------------ araçlar

  private async runTool(call: AgentToolCall, turn: number, stats: TurnStats, signal: AbortSignal): Promise<void> {
    const def = findTool(call.name, this.mode, this.caps());
    let args: Record<string, unknown> = {};
    let argError: string | null = null;
    try {
      const parsed: unknown = call.args.trim() ? JSON.parse(call.args) : {};
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed as Record<string, unknown>;
      else argError = 'Argümanlar bir JSON nesnesi olmalı.';
    } catch (err) {
      argError = `Argümanlar geçerli JSON değil (${(err as Error).message}). Aracı geçerli JSON ile yeniden çağır.`;
    }
    let title = call.name;
    try {
      if (def) title = def.title(args);
    } catch {
      /* başlık üretilemedi */
    }
    this.record({ t: 'tool_start', id: call.id, name: call.name, title });
    stats.toolCalls++;

    const ctx: ToolContext = {
      guard: this.guard,
      turn,
      signal,
      checkpoints: this.checkpoints,
      readState: this.readState,
      gate: (action, req) => this.gate(call.id, action, req, signal),
      onCommand: (rec) => stats.commands.push(rec),
      onTodo: (items) => this.record({ t: 'todo', items }),
      searchSession: (q, n) => searchEvents(this.events, q, n, turn),
      turnDiff: (t) => this.turnDiff(t),
      commandTimeoutSec: this.cfg.commandTimeoutSec,
      newFileEol: this.cfg.newFileEol,
      docs: this.host.docs,
      embedded: this.env?.embedded ?? undefined,
      extraPath: this.env?.extraPath ?? [],
    };

    const commandsBefore = stats.commands.length;
    let out: ToolOutcome;
    if (!def) out = { ok: false, output: `Bilinmeyen veya bu modda kullanılamayan araç: ${call.name}` };
    else if (argError) out = { ok: false, output: argError };
    else {
      try {
        out = await def.run(args, ctx);
      } catch (err) {
        out = { ok: false, output: isInputError(err) ? (err as Error).message : `Hata: ${(err as Error).message}` };
      }
    }
    if (out.denied) stats.denied++;
    out = await this.afterTool(call.name, args, out, stats, commandsBefore, signal);
    this.record({
      t: 'tool_result',
      id: call.id,
      name: call.name,
      title,
      ok: out.ok,
      denied: !!out.denied,
      output: clip(out.output, 60_000),
      display: out.display,
    });
    auditAppend(this.root, {
      at: new Date().toISOString(),
      session: this.id,
      tool: call.name,
      target: clip(title, 300),
      verdict: out.denied ? 'reddedildi' : 'izin',
      ok: out.ok,
    });
  }

  private async gate(toolId: string, action: ActionKind, req: GateRequest, signal: AbortSignal): Promise<GateResult> {
    const verdict = decide(this.mode, action, this.grants);
    if (verdict === 'izin') return { ok: true };
    if (verdict === 'red') {
      return {
        ok: false,
        denied: true,
        message:
          this.mode === 'plan'
            ? 'PLAN modundasın: bu işlem yapılamaz (salt okunur). Değişikliği planında öner.'
            : 'Bu işleme izin verilmiyor.',
      };
    }
    if (this.cfg.unattended) {
      // Arka plan işinde soracak kimse yok: reddet ve nedenini modele açıkça bildir.
      const why = req.warning ?? (action.kind === 'dosya' ? `${this.mode.toUpperCase()} modunda dosya değişikliği onay ister` : 'onay gerektiren işlem');
      this.record({ t: 'notice', text: `Arka plan işi: "${clip(req.title, 120)}" onay gerektirdiği için reddedildi (${why}).` });
      return {
        ok: false,
        denied: true,
        message:
          `Bu bir arka plan işi; onay verecek kullanıcı yok. İşlem reddedildi: ${why}. ` +
          'Aynı işlemi tekrar deneme. Güvenli bir alternatif kullan (ör. özyinelemeli silme yerine tek tek dosya, ağ yerine yerel kaynak) ' +
          'ya da bu adımı bitiş özetine "kullanıcının yapması gerekenler" olarak yaz.',
      };
    }
    const full: PermissionRequest = {
      reqId: `${toolId}-${rand()}`,
      toolId,
      kind: req.kind,
      title: req.title,
      path: req.path,
      command: req.command,
      diff: req.diff ? clip(req.diff, 200_000) : undefined,
      warning: req.warning,
      allowSession: req.allowSession ?? true,
    };
    this.record({ t: 'permission', req: full });
    let ans: PermissionAnswer;
    try {
      ans = await this.host.askPermission(full, signal);
    } catch {
      ans = { decision: 'hayir' };
    }
    if (signal.aborted) ans = { decision: 'hayir', note: 'Kullanıcı ajanı durdurdu.' };
    this.record({ t: 'permission_result', reqId: full.reqId, decision: ans.decision, note: ans.note });

    switch (ans.decision) {
      case 'evet':
        return { ok: true };
      case 'oturum':
        if (action.kind === 'dosya') this.grants.files.add(action.path);
        if (action.kind === 'komut' && !action.cls.dangerous) this.grants.commands.add(action.command.trim());
        return { ok: true };
      case 'hepsi':
        this.setMode('otomatik');
        return { ok: true };
      case 'hayir':
        return {
          ok: false,
          denied: true,
          message:
            `Kullanıcı bu işlemi reddetti.${ans.note ? ` Kullanıcının notu: "${ans.note}"` : ''} ` +
            'Reddedilen işlemi aynen tekrarlama; notu dikkate alarak farklı bir yol izle veya kullanıcıya sor.',
        };
    }
  }

  // ------------------------------------------------------------ özet ve diff

  private turnDiff(turn: number | null): string {
    const turns = turn === null ? [...this.checkpoints.turns()].reverse() : [turn];
    const parts: string[] = [];
    for (const t of turns) {
      for (const f of this.checkpoints.turnFiles(t)) {
        const before = f.before ? (decodeText(f.before)?.text ?? '[ikili dosya]') : null;
        const after = f.after ? (decodeText(f.after)?.text ?? '[ikili dosya]') : null;
        const d = unifiedDiff(f.path, before, after);
        parts.push(`## Tur ${t}: ${f.path}\n${d.diff || '(net değişiklik yok)'}`);
      }
    }
    if (!parts.length) {
      return turn === null ? 'Bu oturumda (geri alınmamış) dosya değişikliği yok.' : `${turn}. turda dosya değişikliği yok (veya geri alındı).`;
    }
    return clip(parts.join('\n\n'), 60_000);
  }

  private summarize(turn: number, stats: TurnStats, started: number, stopped: boolean, error?: string): TurnSummary {
    const files: FileChangeStat[] = [];
    for (const f of this.checkpoints.turnFiles(turn)) {
      const tb = f.before ? decodeText(f.before) : null;
      const ta = f.after ? decodeText(f.after) : null;
      if ((f.before && !tb) || (f.after && !ta)) {
        // İkili dosya (ör. .docx): satır istatistiği yok, yalnızca değişti mi.
        if (f.before && f.after && f.before.equals(f.after)) continue;
        files.push({ path: f.path, kind: !f.before ? 'olusturuldu' : !f.after ? 'silindi' : 'degisti', added: 0, removed: 0 });
        continue;
      }
      const before = tb?.text ?? null;
      const after = ta?.text ?? null;
      const d = diffLines(before ?? '', after ?? '');
      if (before !== null && after !== null && d.added === 0 && d.removed === 0) continue;
      files.push({
        path: f.path,
        kind: before === null ? 'olusturuldu' : after === null ? 'silindi' : 'degisti',
        added: d.added,
        removed: d.removed,
      });
    }
    return {
      turn,
      files,
      commands: stats.commands,
      toolCalls: stats.toolCalls,
      denied: stats.denied,
      durationMs: Date.now() - started,
      stopped,
      error,
      context: this.lastContext,
      steps: stats.steps,
      tokens: stats.tokens,
      stepLimit: stats.stepLimit,
      retries: stats.retries,
      dogrulama: stats.verify.status(),
      effort: this.effort,
    };
  }
}
