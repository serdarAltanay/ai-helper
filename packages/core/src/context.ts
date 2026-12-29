// Bağlam yönetimi — ajanın uzun oturumda kullanıcının niyetini, kendi önerilerini ve yazdığı kodu kaybetmemesi için.
//
// Katmanlar (sırayla, yalnızca gerektiğinde):
//  1. Tam geçmiş: kullanıcı mesajları, ajan yanıtları, araç çağrıları (yazılan kod dahil) olduğu gibi gönderilir.
//  2. Kalıcı kısaltma (prune): eski turların ARAÇ ÇIKTILARI (dosya okuma, arama, komut çıktısı) kısa bir notla
//     değiştirilir — bunlar yeniden okunabilir. Kullanıcı/ajan mesajlarına ve araç argümanlarına dokunulmaz.
//     Bir kez yapılır ve kaydedilir; böylece sunucudaki önek önbelleği (prefix cache) her istekte bozulmaz.
//  3. Özetleme (compact): eski turlar, (a) olaylardan kodla üretilen kayıpsız OTURUM DEFTERİ (kullanıcının tüm
//     istekleri, tur tur değişen dosyalar ve komutlar, görev listesi) ve (b) ana modelin yazdığı yapılandırılmış
//     özetle değiştirilir. Son turlar kelimesi kelimesine kalır.
//  4. Hatırlama araçları: session_search (tam döküm diskte) ve session_diff (yazılan kodun birebir hâli).
import type { AgentEvent, TodoItem } from '@yonga/protocol';
import type { ChatMessage } from './model.ts';
import { clip } from './text.ts';

export interface HistItem {
  turn: number;
  msg: ChatMessage;
  /** Ek/@ içeriği taşıyan kullanıcı mesajının içeriksiz hâli: kısaltmada (`ek:<tur>`) ve özetlemede bu kullanılır. */
  kisa?: string;
}

/** Ek içerikli kullanıcı mesajının kısaltma kimliği ('prune' olayı). */
export const ekKimligi = (turn: number) => `ek:${turn}`;

/** Bağlam tahmininde bir görselin karşılığı (karakter): 1600 piksellik görsel ~2000 token. */
const GORSEL_KARAKTER = 6000;

export const PRUNED_STUB =
  '[Bu eski araç çıktısı bağlamı korumak için kaldırıldı. Gerekirse aracı yeniden çalıştır (ör. dosyayı yeniden oku).]';

/** Araç çağrısı/yanıt eşleşmesi bozuksa (yarıda kesilmiş tur) API'nin kabul edeceği biçime getirir. */
export function sanitize(items: HistItem[]): HistItem[] {
  const out: HistItem[] = [];
  let open: { turn: number; pending: string[] } | null = null;
  const close = () => {
    if (!open) return;
    for (const id of open.pending) {
      out.push({ turn: open.turn, msg: { role: 'tool', tool_call_id: id, content: '[İşlem tamamlanmadı: oturum durduruldu veya kesildi.]' } });
    }
    open = null;
  };
  for (const it of items) {
    if (it.msg.role === 'tool') {
      const id = it.msg.tool_call_id ?? '';
      // Karşılığı olmayan (yetim) araç yanıtı atılır.
      if (!open || !open.pending.includes(id)) continue;
      open.pending = open.pending.filter((x) => x !== id);
      out.push(it);
      continue;
    }
    close();
    out.push(it);
    if (it.msg.role === 'assistant' && it.msg.tool_calls?.length) {
      open = { turn: it.turn, pending: it.msg.tool_calls.map((c) => c.id) };
    }
  }
  close();
  return out;
}

/** Modele verilecek görseller: en yeni `enCok` tane; `turdan` öncekiler hiç verilmez. Anahtar: `<tur>:<yol>`. */
export function gorselSec(items: HistItem[], enCok: number, turdan = 0): Set<string> {
  const out = new Set<string>();
  for (const h of [...items].reverse()) {
    if (h.turn < turdan) continue;
    for (const y of [...(h.msg.gorseller ?? [])].reverse()) if (out.size < enCok) out.add(`${h.turn}:${y}`);
  }
  return out;
}

/**
 * İsteğe gidecek mesajlar: kısaltılmış çıktılar not ile, düşünme metni yalnızca içinde bulunulan turda.
 * `gorseller` dışında kalan görsellerin yerine not yazılır (verilmezse hiçbiri gönderilmez).
 */
export function toWire(items: HistItem[], pruned: Set<string>, currentTurn: number, sendReasoning: boolean, gorseller = new Set<string>()): ChatMessage[] {
  return sanitize(items).map(({ turn, msg, kisa }) => {
    if (msg.role === 'user' && (kisa !== undefined || msg.gorseller)) {
      const { gorseller: g = [], ...rest } = msg;
      const kisaltildi = kisa !== undefined && pruned.has(ekKimligi(turn));
      const ver = kisaltildi ? [] : g.filter((y) => gorseller.has(`${turn}:${y}`));
      const eksik = g.filter((y) => !ver.includes(y));
      const not = eksik.length ? `[Önceki görsel bu istekte yeniden verilmedi: ${eksik.join(', ')}]\n\n` : '';
      return { ...rest, content: not + (kisaltildi ? kisa : (msg.content ?? '')), ...(ver.length ? { gorseller: ver } : {}) };
    }
    if (msg.role === 'tool' && msg.tool_call_id && pruned.has(msg.tool_call_id)) return { ...msg, content: PRUNED_STUB };
    if (msg.role === 'assistant' && msg.reasoning_content !== undefined) {
      const { reasoning_content, ...rest } = msg;
      return sendReasoning && turn === currentTurn && reasoning_content ? { ...rest, reasoning_content } : rest;
    }
    return msg;
  });
}

export function messageChars(msgs: ChatMessage[]): number {
  let n = 0;
  for (const m of msgs) {
    n += (m.content?.length ?? 0) + 8 + (m.gorseller?.length ?? 0) * GORSEL_KARAKTER;
    if (m.reasoning_content) n += m.reasoning_content.length;
    for (const c of m.tool_calls ?? []) n += c.function.name.length + c.function.arguments.length + 16;
  }
  return n;
}

/**
 * Kısaltılabilecek araç çıktıları (en eski önce). `keepTurnFrom` ve sonrası korunur; `keepLast` kadar son çıktı da.
 * Eski turların ek içerikleri de kısaltılır (dosyalar projede durur); içinde bulunulan turunkine dokunulmaz.
 */
export function pruneCandidates(items: HistItem[], pruned: Set<string>, keepTurnFrom: number, keepLast: number): string[] {
  const tools = items.filter((h) => h.msg.role === 'tool' && h.msg.tool_call_id && !pruned.has(h.msg.tool_call_id));
  const protectedIds = new Set((keepLast > 0 ? tools.slice(-keepLast) : []).map((h) => h.msg.tool_call_id!));
  const sonTur = items.at(-1)?.turn ?? 0;
  const ekler = items.filter((h) => h.kisa !== undefined && h.turn < Math.min(keepTurnFrom, sonTur) && !pruned.has(ekKimligi(h.turn))).map((h) => ekKimligi(h.turn));
  return [
    ...ekler,
    ...tools
      .filter((h) => h.turn < keepTurnFrom && !protectedIds.has(h.msg.tool_call_id!) && (h.msg.content?.length ?? 0) > 300)
      .map((h) => h.msg.tool_call_id!),
  ];
}

// ---------------------------------------------------------------- oturum defteri (kayıpsız, kodla üretilir)

export function buildLedger(events: AgentEvent[], upToTurn: number, todos: TodoItem[]): string {
  const users = events.filter((e): e is Extract<AgentEvent, { t: 'user' }> => e.t === 'user' && e.turn < upToTurn);
  const total = users.reduce((n, u) => n + u.text.length, 0);
  const lines: string[] = ['## Kullanıcının bu oturumdaki istekleri (birebir, eski → yeni)'];
  users.forEach((u, i) => {
    const recent = i >= users.length - 6;
    const max = total < 16_000 ? 4000 : recent ? 2500 : 500;
    const text = u.text.length > max ? `${u.text.slice(0, max)}… [kısaltıldı; tamamı için session_search]` : u.text;
    const ekler = u.ekler?.length ? ` [ekler: ${u.ekler.map((e) => e.yol).join(', ')}]` : '';
    lines.push(`- Tur ${u.turn}: ${text.replace(/\n/g, '\n  ')}${ekler}`);
  });

  lines.push('', '## Ajanın yaptığı değişiklikler ve doğrulamalar');
  let any = false;
  for (const e of events) {
    if (e.t === 'turn_end' && e.summary.turn < upToTurn) {
      const s = e.summary;
      const parts: string[] = [];
      if (s.files.length) parts.push(s.files.map((f) => `${f.path} (${f.kind}, +${f.added} −${f.removed})`).join(', '));
      if (s.commands.length) parts.push(`komutlar: ${s.commands.map((c) => `\`${clip(c.command, 120)}\` → ${c.exitCode ?? 'yok'}`).join('; ')}`);
      if (s.stopped) parts.push('kullanıcı durdurdu');
      if (s.error) parts.push(`hata: ${clip(s.error, 200)}`);
      if (parts.length) {
        lines.push(`- Tur ${s.turn}: ${parts.join(' · ')}`);
        any = true;
      }
    } else if (e.t === 'undo' && e.turn < upToTurn + 1) {
      lines.push(`- Geri alma: ${e.turn}. turdan itibaren → ${e.restored.join(', ') || 'yok'}`);
      any = true;
    }
  }
  if (!any) lines.push('- (dosya değişikliği yok)');

  if (todos.length) {
    lines.push('', '## Güncel görev listesi');
    for (const t of todos) lines.push(`- [${t.status === 'tamam' ? 'x' : t.status === 'suruyor' ? '~' : ' '}] ${t.text}`);
  }
  return lines.join('\n');
}

export const COMPACT_INSTRUCTIONS = `Bir yazılım ajanının oturum belleğini hazırlıyorsun. Aşağıda kullanıcı ile ajan arasındaki oturumun ESKİ kısmı var.
Ajan bu bölümü artık göremeyecek; yalnızca senin özetini ve kodla üretilmiş oturum defterini (kullanıcı isteklerinin
birebir listesi, değişen dosyalar, komutlar) görecek. Çalışmaya kesintisiz devam edebilmesi için bilgi KAYBETME.

Şu başlıklarla yaz:
1. Kullanıcının amacı ve beklentileri — önemli talimatlar, tercihler, kısıtlar, "yapma" dedikleri (mümkünse kendi ifadeleriyle)
2. Alınan kararlar ve gerekçeleri (reddedilen seçenekler ve neden reddedildikleri dahil)
3. Ajanın önerdiği ama henüz uygulanmamış veya onaylanmamış şeyler — NUMARALI liste; kullanıcı sonra "2. öneriyi uygula" diyebilir
4. Yazılan/değiştirilen kod: dosya, ne değişti, neden; önemli fonksiyon, sınıf, makro, register adlarıyla
5. Doğrulamalar ve sonuçları (derleme/test/analiz; hata mesajlarının özü)
6. Açık sorunlar, riskler, sıradaki adımlar
7. Kullanıcı ile kurulan ortak terimler/kısaltmalar ("bu modül", "eski sürücü" gibi atıfların neyi kastettiği)

Kurallar: dosya yollarını, tanımlayıcıları, sayıları, sürüm ve register adlarını AYNEN koru. Varsayım ekleme.
Girdide daha önceki bir "OTURUM ÖZETİ" varsa onun içeriğini de kapsa (kümülatif). Türkçe yaz; en fazla ~900 kelime.`;

/** Özetleyiciye verilecek döküm (araç çıktıları kısa tutulur). */
export function renderTranscript(items: HistItem[], pruned: Set<string>): string {
  const out: string[] = [];
  for (const { turn, msg, kisa } of items) {
    if (msg.role === 'user') out.push(`### [Tur ${turn}] KULLANICI\n${kisa ?? msg.content ?? ''}`);
    else if (msg.role === 'assistant') {
      const calls = (msg.tool_calls ?? []).map((c) => `→ ${c.function.name}(${clip(c.function.arguments, 1500)})`);
      out.push(`### [Tur ${turn}] AJAN\n${msg.content ?? ''}${calls.length ? `\n${calls.join('\n')}` : ''}`);
    } else if (msg.role === 'tool') {
      const body = msg.tool_call_id && pruned.has(msg.tool_call_id) ? '[kısaltılmış çıktı]' : clip(msg.content ?? '', 1200);
      out.push(`(araç sonucu) ${body}`);
    }
  }
  return out.join('\n\n');
}

// ---------------------------------------------------------------- döküm araması

const lower = (s: string) => s.toLocaleLowerCase('tr');

function eventText(e: AgentEvent): { who: string; turn: number | null; text: string } | null {
  switch (e.t) {
    case 'user':
      return { who: 'kullanıcı', turn: e.turn, text: e.text };
    case 'baglam':
      return { who: 'ek içeriği', turn: e.turn, text: e.metin };
    case 'assistant': {
      const calls = e.toolCalls.map((c) => `→ ${c.name}(${clip(c.args, 3000)})`).join('\n');
      return { who: 'ajan', turn: e.turn, text: [e.content, calls].filter(Boolean).join('\n') };
    }
    case 'tool_result':
      return { who: `araç ${e.title}`, turn: null, text: e.output };
    case 'compact':
      return { who: 'özet', turn: e.upToTurn, text: e.summary };
    default:
      return null;
  }
}

/** `skipTurn`: içinde bulunulan tur (zaten bağlamda; kendi arama çağrısı eşleşmesin). */
export function searchEvents(events: AgentEvent[], query: string, limit: number, skipTurn = -1): string {
  const terms = lower(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return 'Arama metni boş.';
  const hits: string[] = [];
  let turn = 0;
  const all: { who: string; turn: number; text: string }[] = [];
  for (const e of events) {
    if (e.t === 'user') turn = e.turn;
    const t = eventText(e);
    if (t) all.push({ who: t.who, turn: t.turn ?? turn, text: t.text });
  }
  for (let i = all.length - 1; i >= 0 && hits.length < limit; i--) {
    const it = all[i]!;
    if (it.turn === skipTurn) continue;
    const low = lower(it.text);
    if (!terms.every((t) => low.includes(t))) continue;
    const pos = Math.max(0, low.indexOf(terms[0]!) - 400);
    const max = it.who === 'kullanıcı' || it.who === 'ajan' ? 2500 : 1200;
    const snippet = it.text.slice(pos, pos + max);
    hits.push(`[Tur ${it.turn} · ${it.who}]${pos > 0 ? ' …' : ''}\n${snippet}${pos + max < it.text.length ? ' …' : ''}`);
  }
  return hits.length ? hits.join('\n\n---\n\n') : `"${query}" için eşleşme yok.`;
}
