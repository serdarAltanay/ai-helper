// claude-code hedefi: Claude Code CLI'yi görev klasöründe başsız çalıştırır (döngü + model referansı).
//   claude -p --output-format stream-json --verbose --permission-mode acceptEdits --allowedTools "..." [--model m]
// İstem stdin'den verilir (çok satırlı metin Windows kabuğunda bağımsız değişken olarak taşınamaz).
// Son satır {"type":"result", duration_ms, num_turns, total_cost_usd, usage, is_error, ...}.
import { surecCalistir, type SurecSonucu } from './calistir.ts';

export interface ClaudeCodeSonucu extends SurecSonucu {
  tur: number;
  istem: number;
  uretim: number;
  onbellekOkuma: number;
  onbellekYazma: number;
  maliyetUsd: number | null;
  basari: boolean;
  aracCagrisi: number;
  aracHatasi: number;
  sonucVar: boolean;
  hataMesaji?: string;
}

/** Ajanın "otomatik" moduna denk izinler: dosya düzenleme ve komut çalıştırma önceden onaylı. */
export const CLAUDE_CODE_ARACLARI = 'Bash Read Edit MultiEdit Write Glob Grep TodoWrite';

export function claudeCodeKomutu(model: string | null): string {
  const k = process.env.OLCUM_CLAUDE_KOMUT ?? 'claude';
  return `${k} -p --output-format stream-json --verbose --permission-mode acceptEdits --allowedTools "${CLAUDE_CODE_ARACLARI}"${model ? ` --model ${model}` : ''}`;
}

export async function claudeCodeCalistir(
  istem: string,
  calisma: string,
  o: { model: string | null; zamanAsimiMs: number; env: NodeJS.ProcessEnv; satir?: (s: string) => void; hataCiktisi?: (s: string) => void },
): Promise<ClaudeCodeSonucu> {
  const s: Omit<ClaudeCodeSonucu, keyof SurecSonucu> = {
    tur: 0,
    istem: 0,
    uretim: 0,
    onbellekOkuma: 0,
    onbellekYazma: 0,
    maliyetUsd: null,
    basari: false,
    aracCagrisi: 0,
    aracHatasi: 0,
    sonucVar: false,
  };
  const r = await surecCalistir(claudeCodeKomutu(o.model), [], {
    cwd: calisma,
    env: o.env,
    zamanAsimiMs: o.zamanAsimiMs,
    kabuk: true,
    girdi: istem,
    hataCiktisi: o.hataCiktisi,
    satir: (satir) => {
      o.satir?.(satir);
      let e: Record<string, unknown>;
      try {
        e = JSON.parse(satir) as Record<string, unknown>;
      } catch {
        return;
      }
      const icerik = ((e.message as { content?: unknown } | undefined)?.content ?? []) as Record<string, unknown>[];
      if (e.type === 'assistant' && Array.isArray(icerik)) s.aracCagrisi += icerik.filter((b) => b?.type === 'tool_use').length;
      if (e.type === 'user' && Array.isArray(icerik)) s.aracHatasi += icerik.filter((b) => b?.type === 'tool_result' && b.is_error === true).length;
      if (e.type === 'result') {
        s.sonucVar = true;
        const u = (e.usage ?? {}) as Record<string, number>;
        s.tur = Number(e.num_turns ?? 0) || 0;
        s.onbellekOkuma = u.cache_read_input_tokens ?? 0;
        s.onbellekYazma = u.cache_creation_input_tokens ?? 0;
        s.istem = (u.input_tokens ?? 0) + s.onbellekOkuma + s.onbellekYazma;
        s.uretim = u.output_tokens ?? 0;
        s.maliyetUsd = typeof e.total_cost_usd === 'number' ? e.total_cost_usd : null;
        s.basari = e.is_error !== true && (e.subtype === undefined || e.subtype === 'success');
        if (!s.basari) s.hataMesaji = String(e.result ?? e.subtype ?? 'hata').slice(0, 400);
      }
    },
  });
  return { ...r, ...s };
}
