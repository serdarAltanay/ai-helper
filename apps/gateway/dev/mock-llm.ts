/**
 * Sahte OpenAI uyumlu model sunucusu — GPU olmadan Gateway'i ve arayüzü test etmek için.
 * Kullanım:  node dev/mock-llm.ts [port] [gecikme_ms] [models_max]
 * Bakım sırasında da işe yarar: gerçek sunucu yerine bunu zincire koyup Gateway'in çalıştığını doğrulayabilirsiniz.
 *
 * Senaryolar (son kullanıcı mesajında geçen işaret, akışlı istekte):
 *   [uzun-dusunme]  durmadan düşünür; POST /v1/chat/completions/control {id, action:"reasoning_end"} gelince yanıta geçer
 *   [durgun]        bir parça gönderir, sonra bağlantıyı açık tutup susar (durma zaman aşımı denemesi)
 *   [kopma]         birkaç parçadan sonra bağlantıyı koparır
 *   [yavas]         kısa yanıtı yavaş (15 parça, parça başına 100 ms) gönderir (kuyruk denemesi)
 * llama-server benzeri uçlar: GET /props, GET /models (router biçimi), POST /models/load | /models/unload.
 * models_max > 0: router gibi, sohbet isteği gelen model yüklenir, sınır aşılırsa diğerleri boşaltılır
 * (Gateway'in aynı router'da model değişimi beklemesini denemek için; 0 = durumlar yalnızca load/unload ile değişir).
 * Testler `startMockLlm()` ile aynı süreçte başlatır ve `istekler` listesinden gelen istekleri okur.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

let port = 8790;
let tokenDelayMs = 18;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => (s += c));
    req.on('end', () => resolve(s));
    req.on('error', reject);
  });
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

// ---------------------------------------------------------------- sahte embedding / rerank
// Belirlenimci "torba" vektörü: sözcük ve harf üçlülerinin özetleri 256 boyuta dağıtılır. Anlamsal değildir ama
// ortak terim içeren metinleri yakın bulur; arama hattını GPU olmadan uçtan uca sınamaya yeter.

function tokens(s: string): string[] {
  return (s.replace(/^Instruct:[^\n]*\nQuery:\s*/, '').toLocaleLowerCase('tr').match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length > 1);
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function mockEmbedding(text: string): number[] {
  const v = new Array<number>(256).fill(0);
  for (const t of tokens(text)) {
    v[hash(t) % 256]! += 1;
    for (let i = 0; i + 3 <= t.length; i++) v[hash(`#${t.slice(i, i + 3)}`) % 256]! += 0.3;
  }
  return v;
}

/** Sohbette <kaynaklar> verilmişse ona dayanan, [n] alıntılı örnek yanıt. */
function answerWithSources(lastUser: string): { reasoning: string; text: string } | null {
  const m = /<kaynaklar>\n([\s\S]*?)\n<\/kaynaklar>\n\n([\s\S]*)$/.exec(lastUser);
  if (!m) return null;
  const blocks = m[1]!.split(/\n\n(?=\[\d+\] )/).filter((b) => /^\[\d+\] /.test(b));
  if (!blocks.length) {
    return {
      reasoning: 'Kaynak bulunamamış; uydurmamalıyım.',
      text: 'Seçili koleksiyonlarda bu soruyla ilgili bir parça bulunamadı. Doğru bilgi için ilgili datasheet ya da başvuru kılavuzunun register bölümüne bakılmalı; tahmin yürütmüyorum.',
    };
  }
  const lines = blocks.slice(0, 3).map((b) => {
    const [head, ...rest] = b.split('\n');
    const n = /^\[(\d+)\]/.exec(head!)![1];
    const body = rest.join(' ').replace(/\s+/g, ' ').slice(0, 180);
    return `- ${body}… [${n}]`;
  });
  return {
    reasoning: 'Kaynak parçalarını okuyup soruya ilgili olanları seçiyorum.',
    text: [`Sorunuz: _${m[2]!.trim().slice(0, 120)}_`, '', 'Koleksiyondaki dokümanlara göre:', '', ...lines, '', `(Bu yanıt **mock-llm** tarafından ${blocks.length} kaynak parçasından üretildi.)`].join('\n'),
  };
}

function answerFor(lastUser: string): { reasoning: string; text: string } {
  const withSources = answerWithSources(lastUser);
  if (withSources) return withSources;
  const quoted = lastUser.length > 120 ? lastUser.slice(0, 117) + '…' : lastUser;
  return {
    reasoning: 'Kullanıcının isteğini inceliyorum. Bu bir sahte sunucu olduğu için örnek bir gömülü C++ yanıtı üreteceğim.',
    text: [
      `Bu yanıt **mock-llm** (port ${port}) tarafından üretildi. Mesajınız: _"${quoted}"_`,
      '',
      'Örnek olarak, kesme (ISR) ile ana döngü arasında güvenli veri paylaşımı:',
      '',
      '```cpp',
      '#include <atomic>',
      '#include <cstdint>',
      '',
      'namespace drv {',
      '',
      '// ISR yazar, ana döngü okur. Tek üretici / tek tüketici halka tampon.',
      'template <typename T, std::size_t N>',
      'class SpscRing {',
      '    static_assert((N & (N - 1)) == 0, "N ikinin kuvveti olmalı");',
      'public:',
      '    bool push(const T& v) noexcept {            // ISR bağlamı',
      '        const auto h = head_.load(std::memory_order_relaxed);',
      '        const auto next = (h + 1) & (N - 1);',
      '        if (next == tail_.load(std::memory_order_acquire)) return false;',
      '        buf_[h] = v;',
      '        head_.store(next, std::memory_order_release);',
      '        return true;',
      '    }',
      '    bool pop(T& out) noexcept {                 // ana döngü',
      '        const auto t = tail_.load(std::memory_order_relaxed);',
      '        if (t == head_.load(std::memory_order_acquire)) return false;',
      '        out = buf_[t];',
      '        tail_.store((t + 1) & (N - 1), std::memory_order_release);',
      '        return true;',
      '    }',
      'private:',
      '    T buf_[N]{};',
      '    std::atomic<std::uint32_t> head_{0};',
      '    std::atomic<std::uint32_t> tail_{0};',
      '};',
      '',
      '} // namespace drv',
      '```',
      '',
      'Dikkat edilecekler:',
      '',
      '1. Dinamik bellek yok; tampon boyutu derleme anında sabit.',
      '2. `std::atomic<uint32_t>` Cortex-M3 ve üstünde kilitsizdir; Cortex-M0 için `is_always_lock_free` kontrol edilmeli.',
      '3. Tampon doluysa ISR veriyi düşürür — taşma sayacı eklemek iyi olur.',
      '',
      '| Konu | Durum |',
      '|------|-------|',
      '| Heap kullanımı | Yok |',
      '| ISR güvenli | Evet |',
      '| MISRA notu | Şablon kullanımı kurum kuralına göre kontrol edilmeli |',
    ].join('\n'),
  };
}

// ---------------------------------------------------------------- ajan senaryosu (araç çağrıları)
// İstekte `tools` varsa, gerçek bir ajan modelini taklit eden sabit bir senaryo oynatılır:
//   list_dir → read_file → todo_write → edit_file → run_command → özet
// Plan modunda (edit_file sunulmadıysa): list_dir → read_file → plan metni.
// Kullanıcı mesajı "hatırla <sözcükler>" içeriyorsa: session_search → yanıt.

interface WireMsg {
  role: string;
  content: string | null;
  tool_calls?: { id: string; function: { name: string; arguments: string } }[];
}
interface AgentStep {
  reasoning: string;
  text: string;
  call?: { name: string; args: Record<string, unknown> };
}

function agentStep(messages: WireMsg[], toolNames: string[]): AgentStep {
  const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
  const userText = String(messages[lastUserIdx]?.content ?? '');
  const after = messages.slice(lastUserIdx + 1);
  const results = after.filter((m) => m.role === 'tool').map((m) => String(m.content ?? ''));
  const step = results.length;
  const ps = String(messages[0]?.content ?? '').includes('PowerShell');
  const plan = !toolNames.includes('edit_file');

  const recall = /hatırla\s+(.+)/i.exec(userText);
  if (recall) {
    if (step === 0) return { reasoning: 'Kullanıcı önceki bir şeye atıf yapıyor; oturum dökümünde arayayım.', text: 'Oturum geçmişinde arıyorum.', call: { name: 'session_search', args: { query: recall[1]!.trim() } } };
    return { reasoning: 'Arama sonucunu özetliyorum.', text: `Oturum dökümünde bulduğum:\n\n> ${(results[0] ?? '').split('\n').slice(0, 4).join('\n> ')}` };
  }
  if (/sadece yanıt|selam|merhaba/i.test(userText)) {
    return { reasoning: 'Araç gerekmiyor.', text: 'Merhaba, bu klasörde çalışmaya hazırım. Ne yapmamı istersiniz?' };
  }
  // Gömülü araç senaryoları (Faz 4: C/C++ projesinde sunulur).
  const embedded: [RegExp, string, Record<string, unknown>, string][] = [
    [/^\s*(projeyi )?(derle|build)/i, 'build', {}, 'Projeyi derliyorum.'],
    [/^\s*(statik analiz|analiz|misra)/i, 'analyze', /misra/i.test(userText) ? { all: true, misra: true } : { all: true }, 'Statik analiz çalıştırıyorum.'],
    [/^\s*test/i, 'run_tests', {}, 'Birim testlerini çalıştırıyorum.'],
    [/^\s*(bellek|flash|ram)/i, 'memory_report', {}, 'ELF\'ten bellek kullanımına bakıyorum.'],
  ];
  const emb = embedded.find(([re, tool]) => re.test(userText) && toolNames.includes(tool));
  if (emb) {
    if (step === 0) return { reasoning: `${emb[1]} aracı bu iş için uygun.`, text: emb[3], call: { name: emb[1], args: emb[2] } };
    const head = (results[0] ?? '').split('\n').filter((l) => l.trim()).slice(0, 8);
    return { reasoning: 'Sonucu özetliyorum.', text: `Sonuç:\n\n${head.map((l) => `> ${l}`).join('\n')}` };
  }
  // Doküman senaryoları (Faz 3 araçları sunulduysa).
  const docFile = /([\w./\\-]+\.(?:pdf|docx|xlsx))\b/i.exec(userText)?.[1];
  if (docFile && /oku|incele|özetle/i.test(userText) && toolNames.includes('read_document')) {
    if (step === 0) return { reasoning: 'Kullanıcı yerel bir dokümanı soruyor; önce okuyayım.', text: `${docFile} dosyasını okuyorum.`, call: { name: 'read_document', args: { path: docFile } } };
    const head = (results[0] ?? '').split('\n').filter((l) => l.trim()).slice(0, 6);
    return { reasoning: 'Okuduğumu özetliyorum.', text: `**${docFile}** özeti (ilk satırlar):\n\n${head.map((l) => `> ${l}`).join('\n')}` };
  }
  if (/rapor|docx|word belgesi/i.test(userText) && toolNames.includes('write_docx')) {
    if (step === 0) {
      return {
        reasoning: 'İstenen raporu Markdown olarak hazırlayıp Word belgesine yazacağım.',
        text: 'Raporu Word belgesi olarak hazırlıyorum.',
        call: {
          name: 'write_docx',
          args: {
            path: 'docs/inceleme-raporu.docx',
            title: 'UART Sürücüsü İnceleme Raporu',
            markdown: '## Özet\n\nUSART2 sürücüsü **115200 baud** ile çalışıyor.\n\n## Bulgular\n\n1. `USART_CR1` yazımı tek adımda yapılıyor.\n2. Taşma (ORE) durumu işlenmiyor.\n\n| Register | Değer |\n|---|---|\n| BRR | 0x0683 |\n| CR1 | UE \\| TE \\| RE |\n\n## Öneri\n\n- ORE için hata sayacı eklenmeli.\n',
          },
        },
      };
    }
    return { reasoning: 'Belge yazıldı.', text: `Rapor yazıldı: \`docs/inceleme-raporu.docx\`.\n\n${(results[0] ?? '').split('\n')[0]}` };
  }
  if (/datasheet|kılavuz|dokümanlarda|koleksiyon|register/i.test(userText) && toolNames.includes('search_docs')) {
    if (step === 0) return { reasoning: 'Kurum doküman koleksiyonlarında arayayım.', text: 'Doküman koleksiyonlarında arıyorum.', call: { name: 'search_docs', args: { query: userText.slice(0, 200) } } };
    const first = (results[0] ?? '').split('\n').filter((l) => l.trim()).slice(0, 5);
    return { reasoning: 'Bulunan parçaları özetliyorum.', text: `Koleksiyonlarda bulduğum:\n\n${first.map((l) => `> ${l}`).join('\n')}` };
  }

  const listing = results[0] ?? '';
  const names = listing.split('\n').map((l) => l.trim().split(/\s{2,}/)[0]!);
  const file = names.find((n) => /\.(c|cc|cpp|h|hpp)$/i.test(n)) ?? names.find((n) => /\.(md|txt)$/i.test(n));
  switch (step) {
    case 0:
      return { reasoning: 'Önce proje yapısını görmem gerekiyor.', text: 'Önce proje yapısına bakıyorum.', call: { name: 'list_dir', args: { path: '.' } } };
    case 1:
      if (file) return { reasoning: `${file} dosyası ilgili görünüyor.`, text: '', call: { name: 'read_file', args: { path: file } } };
      return { reasoning: 'Kaynak dosya yok.', text: 'Klasörde kaynak dosya bulamadım. Hangi dosyalarla çalışmamı istersiniz?' };
    case 2:
      if (plan) {
        return {
          reasoning: 'Plan modundayım, değişiklik yapmadan plan sunacağım.',
          text: `## Plan\n\n1. \`${file}\` içindeki başlatma kodunu ayrı bir fonksiyona taşı.\n2. ISR ile paylaşılan değişkenleri \`std::atomic\` yap.\n3. \`cmake --build build\` ile derleyip host testlerini çalıştır.\n\nOnaylarsanız SOR veya OTOMATİK modda uygularım.`,
        };
      }
      return {
        reasoning: 'Çok adımlı iş; görev listesi tutayım.',
        text: '',
        call: {
          name: 'todo_write',
          args: { items: [{ text: `${file} dosyasını incele`, status: 'tamam' }, { text: 'Açıklama satırı ekle', status: 'suruyor' }, { text: 'Derlemeyi doğrula', status: 'bekliyor' }] },
        },
      };
    case 3: {
      const read = results[1] ?? '';
      const first = read
        .split('\n')
        .map((l) => /^\s*\d+\t(.*)$/.exec(l)?.[1])
        .find((l): l is string => !!l && l.trim().length > 0);
      if (!first) return { reasoning: 'Dosya boş.', text: 'Dosya boş görünüyor; değişiklik yapmadım.' };
      return {
        reasoning: 'İlk satırın altına açıklama ekleyeceğim.',
        text: 'Dosyaya kısa bir açıklama ekliyorum.',
        call: { name: 'edit_file', args: { path: file, old_string: first, new_string: `${first}\n// ajan: gözden geçirildi (mock)` } },
      };
    }
    case 4:
      return {
        reasoning: 'Derlemeyi doğrulamalıyım.',
        text: '',
        call: { name: 'run_command', args: { command: ps ? "Write-Output 'derleme: 0 hata, 0 uyarı'" : "echo 'derleme: 0 hata, 0 uyarı'" } },
      };
    default:
      return {
        reasoning: 'İş bitti, özetliyorum.',
        text: `Tamamlandı.\n\n**Değişen:** \`${file}\` — ilk satırın altına açıklama eklendi.\n\n**Doğrulama:** derleme komutu çalıştı (0 hata).\n\n**Açık risk:** bu bir sahte model yanıtıdır; gerçek modelle tekrar deneyin.`,
      };
  }
}

function chunkText(s: string): string[] {
  // Gerçek modellere benzer küçük parçalar
  return s.match(/\s*\S+|\s+/g) ?? [s];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));


// ---------------------------------------------------------------- sunucu

export interface MockIstek {
  yontem: string;
  yol: string;
  govde: Record<string, unknown> | null;
  basliklar: IncomingMessage['headers'];
  zaman: number;
}

export interface MockLlm {
  server: Server;
  port: number;
  url: string;
  /** Gelen istekler (geliş sırasıyla). */
  istekler: MockIstek[];
  /** Alınan control istekleri. */
  kontroller: { id: string; action: string; model?: string }[];
  close(): Promise<void>;
}

export interface MockSecenekleri {
  port?: number;
  tokenDelayMs?: number;
  /** router: llama-server router modu (GET /models durumlu, /props ?model= ister); tek: tek model. */
  mod?: 'router' | 'tek';
  /** Bağlam uzunluğu (props / router modelleri). */
  nCtx?: number;
  /** Router modunda bellekte aynı anda en çok kaç model; 0 = istekler model durumunu değiştirmez. */
  modelsMax?: number;
  /**
   * Görsel girdi: router'da görsel destekli model adları, tek modelde true/false. Verilmezse eski davranış (bilgi yok,
   * görsel kabul edilir). Destek yoksa görselli istek llama-server gibi 500 "image input is not supported" alır.
   */
  gorsel?: string[] | boolean;
  /** Görsel desteği /models ve /props'ta bildirilmez (eski llama-server) ama yine uygulanır. */
  gorselBilgisiGizli?: boolean;
  sessiz?: boolean;
}

function createMockServer(
  o: Required<Omit<MockSecenekleri, 'port' | 'sessiz' | 'gorsel' | 'gorselBilgisiGizli'>> & { gorsel?: string[] | boolean; gorselBilgisiGizli?: boolean },
  istekler: MockIstek[],
  kontroller: MockLlm['kontroller'],
): Server {
  const gorselVar = (model: string | undefined): boolean | null =>
    o.gorsel === undefined ? null : typeof o.gorsel === 'boolean' ? o.gorsel : o.gorsel.includes(model ?? 'mock-model');
  const delay = o.tokenDelayMs;
  /** Süren akışlar: control isteğiyle düşünmesi bitirilebilir. */
  const aktif = new Map<string, { dusunmeBitti: boolean }>();
  const routerModelleri = new Map<string, string>([
    ['mock-model', 'loaded'],
    ['mock-buyuk', 'unloaded'],
  ]);
  let sira = 0;

  return createServer(async (req, res) => {
    const url = req.url ?? '/';
    const raw = req.method === 'POST' ? await readBody(req) : '';
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }
    istekler.push({ yontem: req.method ?? '', yol: url, govde: parsed, basliklar: req.headers, zaman: Date.now() });

    // ------------------------------------------------ llama-server benzeri uçlar
    if (req.method === 'GET' && (url === '/props' || url.startsWith('/props?'))) {
      const model = new URL(url, 'http://x').searchParams.get('model');
      if (o.mod === 'router' && !model) return json(res, 400, { error: { message: 'router modunda model gerekli' } });
      const g = o.gorselBilgisiGizli ? null : gorselVar(model ?? undefined);
      return json(res, 200, { default_generation_settings: { n_ctx: o.nCtx }, model_path: model ?? 'mock-model.gguf', ...(g !== null ? { modalities: { vision: g } } : {}) });
    }
    if (req.method === 'GET' && url === '/models') {
      if (o.mod === 'tek') return json(res, 200, { object: 'list', data: [{ id: 'mock-model', object: 'model', owned_by: 'mock', meta: { n_ctx_train: 262144 } }] });
      return json(res, 200, {
        object: 'list',
        data: [...routerModelleri].map(([id, value]) => ({
          id,
          object: 'model',
          owned_by: 'llamacpp',
          status: { value },
          memory: { effective: { n_ctx: id === 'mock-buyuk' ? o.nCtx * 4 : o.nCtx } },
          ...(gorselVar(id) !== null && !o.gorselBilgisiGizli ? { architecture: { input_modalities: gorselVar(id) ? ['text', 'image'] : ['text'] } } : {}),
        })),
      });
    }
    if (req.method === 'POST' && (url === '/models/load' || url === '/models/unload')) {
      const model = String(parsed?.model ?? '');
      if (!routerModelleri.has(model)) return json(res, 404, { error: { message: `model yok: ${model}` } });
      routerModelleri.set(model, url.endsWith('/load') ? 'loaded' : 'unloaded');
      return json(res, 200, { success: true });
    }
    if (req.method === 'POST' && url === '/v1/chat/completions/control') {
      const id = String(parsed?.id ?? '');
      kontroller.push({ id, action: String(parsed?.action ?? ''), model: parsed?.model as string | undefined });
      const a = aktif.get(id);
      if (!a) return json(res, 404, { error: { message: 'akış bulunamadı' } });
      if (parsed?.action === 'reasoning_end') a.dusunmeBitti = true;
      return json(res, 200, { success: true });
    }

    // Router gibi: istenen model yüklenir; models-max aşılırsa diğerleri boşaltılır.
    if (req.method === 'POST' && url === '/v1/chat/completions' && o.mod === 'router' && o.modelsMax > 0) {
      const model = String(parsed?.model ?? '');
      if (routerModelleri.has(model) && routerModelleri.get(model) !== 'loaded') {
        const yuklu = [...routerModelleri].filter(([, v]) => v === 'loaded').map(([id]) => id);
        for (const id of yuklu.slice(0, Math.max(0, yuklu.length + 1 - o.modelsMax))) routerModelleri.set(id, 'unloaded');
        routerModelleri.set(model, 'loaded');
      }
    }

    // ------------------------------------------------ OpenAI uyumlu uçlar
    if (req.method === 'GET' && url === '/v1/models') {
      return json(res, 200, { object: 'list', data: [{ id: 'mock-model', object: 'model', owned_by: 'mock' }] });
    }
    if (req.method === 'POST' && url === '/v1/embeddings') {
      const body = parsed as { input: string | string[]; model?: string };
      const inputs = Array.isArray(body.input) ? body.input : [body.input];
      return json(res, 200, {
        object: 'list',
        data: inputs.map((t, i) => ({ object: 'embedding', index: i, embedding: mockEmbedding(t) })),
        model: body.model ?? 'mock-embed-256',
        usage: { prompt_tokens: inputs.join(' ').length / 4, total_tokens: inputs.join(' ').length / 4 },
      });
    }
    if (req.method === 'POST' && url === '/v1/rerank') {
      const body = parsed as { query: string; documents: string[]; top_n?: number };
      const q = new Set(tokens(body.query));
      const results = body.documents
        .map((d, index) => {
          const dt = tokens(d);
          const hit = dt.filter((t) => q.has(t)).length;
          return { index, relevance_score: Math.round((hit / Math.sqrt(dt.length + 1)) * 1000) / 1000 };
        })
        .sort((a, b) => b.relevance_score - a.relevance_score)
        .slice(0, body.top_n ?? body.documents.length);
      return json(res, 200, { id: `rerank-${Date.now()}`, results });
    }
    if (req.method === 'POST' && url === '/v1/chat/completions') {
      const body = (parsed ?? {}) as {
        messages?: WireMsg[];
        stream?: boolean;
        model?: string;
        tools?: { function: { name: string } }[];
      };
      const messages = body.messages ?? [];
      // Görselli mesaj (OpenAI içerik parçaları): metin parçaları birleşir, görseller sayılır.
      let gorselSayisi = 0;
      for (const m of messages) {
        if (!Array.isArray(m.content)) continue;
        const parts = m.content as unknown as { type: string; text?: string }[];
        gorselSayisi += parts.filter((p) => p.type === 'image_url').length;
        (m as { content: string | null }).content = parts.filter((p) => p.type === 'text').map((p) => p.text ?? '').join('\n');
      }
      if (gorselSayisi && gorselVar(body.model) === false) {
        return json(res, 500, { error: { code: 500, message: 'image input is not supported - hint: if this is unexpected, you may need to provide the mmproj', type: 'server_error' } });
      }
      const sonKullanici = String([...messages].reverse().find((m) => m.role === 'user')?.content ?? '');
      const lastUser = gorselSayisi ? `[${gorselSayisi} görsel] ${sonKullanici}` : sonKullanici;
      const id = `chatcmpl-mock-${Date.now()}-${++sira}`;
      const created = Math.floor(Date.now() / 1000);

      if (body.tools?.length && body.stream) {
        const st = agentStep(messages, body.tools.map((t) => t.function.name));
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        let closed = false;
        res.on('close', () => (closed = true));
        const send = (delta: Record<string, unknown>, finish: string | null = null) =>
          res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: body.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
        send({ role: 'assistant' });
        for (const part of chunkText(st.reasoning)) {
          if (closed) return;
          send({ reasoning_content: part });
          await sleep(delay);
        }
        for (const part of chunkText(st.text)) {
          if (closed) return;
          send({ content: part });
          await sleep(delay);
        }
        if (st.call) {
          const args = JSON.stringify(st.call.args);
          send({ tool_calls: [{ index: 0, id: `call_${Date.now()}`, type: 'function', function: { name: st.call.name, arguments: '' } }] });
          for (let i = 0; i < args.length; i += 16) {
            if (closed) return;
            send({ tool_calls: [{ index: 0, function: { arguments: args.slice(i, i + 16) } }] });
            await sleep(delay);
          }
        }
        send({}, st.call ? 'tool_calls' : 'stop');
        const promptChars = JSON.stringify(messages).length;
        res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: body.model, choices: [], usage: { prompt_tokens: Math.round(promptChars / 3.2), completion_tokens: 40 } })}\n\n`);
        res.write('data: [DONE]\n\n');
        return res.end();
      }

      const { reasoning, text } = answerFor(lastUser);

      if (!body.stream) {
        return json(res, 200, {
          id,
          object: 'chat.completion',
          created,
          model: body.model,
          choices: [{ index: 0, message: { role: 'assistant', content: text, reasoning_content: reasoning }, finish_reason: 'stop' }],
        });
      }

      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      let closed = false;
      res.on('close', () => (closed = true));
      const send = (delta: Record<string, string>, finish: string | null = null) =>
        res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: body.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
      const done = () => {
        send({}, 'stop');
        res.write('data: [DONE]\n\n');
        res.end();
      };
      send({ role: 'assistant' });

      if (lastUser.includes('[uzun-dusunme]')) {
        // Düşünme bütçesi: control gelene kadar (en fazla 5000 parça) düşün, sonra yanıtla.
        const st = { dusunmeBitti: false };
        aktif.set(id, st);
        res.on('close', () => aktif.delete(id));
        let n = 0;
        while (!st.dusunmeBitti && n < 5000) {
          if (closed) return;
          send({ reasoning_content: `adım ${++n}. ` });
          await sleep(Math.max(1, delay));
        }
        aktif.delete(id);
        for (const part of chunkText(`Düşünme ${n} parçadan sonra ${st.dusunmeBitti ? 'bütçe nedeniyle kesildi' : 'kendiliğinden bitti'}; yanıt veriyorum.`)) {
          if (closed) return;
          send({ content: part });
          await sleep(delay);
        }
        return done();
      }
      if (lastUser.includes('[durgun]')) {
        send({ content: 'Başladım, ' });
        // Bağlantıyı açık tutup sus: istemci ya da Gateway kesene kadar.
        await new Promise<void>((r) => res.on('close', () => r()));
        return;
      }
      if (lastUser.includes('[kopma]')) {
        for (const part of ['Yanıt ', 'yarıda ', 'kesilecek ']) {
          send({ content: part });
          await sleep(delay);
        }
        res.socket?.destroy();
        return;
      }
      if (lastUser.includes('[yavas]')) {
        // 1,5 sn: kuyrukta bekleyen isteğin bekleme süresi denetim kaydına düşecek kadar (> 1 sn) uzun
        for (let i = 1; i <= 15; i++) {
          if (closed) return;
          send({ content: `parça${i} ` });
          await sleep(100);
        }
        return done();
      }

      for (const part of chunkText(reasoning)) {
        if (closed) return;
        send({ reasoning_content: part });
        await sleep(delay);
      }
      for (const part of chunkText(text)) {
        if (closed) return;
        send({ content: part });
        await sleep(delay);
      }
      return done();
    }
    json(res, 404, { error: { message: 'bulunamadı' } });
  });
}

/** Sahte sunucuyu başlatır (port 0 = boş port). */
export async function startMockLlm(opts: MockSecenekleri = {}): Promise<MockLlm> {
  const istekler: MockIstek[] = [];
  const kontroller: MockLlm['kontroller'] = [];
  const server = createMockServer(
    { tokenDelayMs: opts.tokenDelayMs ?? 18, mod: opts.mod ?? 'router', nCtx: opts.nCtx ?? 32768, modelsMax: opts.modelsMax ?? 0, gorsel: opts.gorsel, gorselBilgisiGizli: opts.gorselBilgisiGizli },
    istekler,
    kontroller,
  );
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 0, '127.0.0.1', () => resolve());
  });
  const p = (server.address() as AddressInfo).port;
  port = p;
  if (!opts.sessiz) console.log(`[mock-llm] http://127.0.0.1:${p}/v1 hazır (token gecikmesi ${opts.tokenDelayMs ?? 18} ms)`);
  return {
    server,
    port: p,
    url: `http://127.0.0.1:${p}`,
    istekler,
    kontroller,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

if (import.meta.main) {
  tokenDelayMs = Number(process.argv[3] ?? 18);
  await startMockLlm({ port: Number(process.argv[2] ?? 8790), tokenDelayMs, modelsMax: Number(process.argv[4] ?? 0) });
}
