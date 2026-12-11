// Görev koşusu hedefleri:
//   profil:<ad>                bizim sistem (Gateway profili); "profil:" ya da "profil:otomatik" → ajanın seçtiği profil kalır
//   ollama:<model>             Ollama'nın OpenAI uyumlu ucu (varsayılan http://127.0.0.1:11434/v1)
//   openai:<url>#<model>       OpenAI uyumlu herhangi bir uç (llama-server, LM Studio …)
//   claude:<model-id>          Anthropic API (aynı ajan döngüsü → yalnızca model farkı); ANTHROPIC_API_KEY gerekir
//   claude-code[:<model-id>]   Claude Code CLI (döngü + model referansı)
import { VARSAYILAN_CLAUDE } from './claude.ts';

export type Hedef =
  | { tur: 'profil'; ad: string | null; sunucu: string; etiket: string }
  | { tur: 'ollama'; model: string; url: string; etiket: string }
  | { tur: 'openai'; model: string; url: string; etiket: string }
  | { tur: 'claude'; model: string; url: string; etiket: string }
  | { tur: 'claude-code'; model: string | null; etiket: string };

export const OLLAMA_URL = 'http://127.0.0.1:11434/v1';

export interface HedefSecenekleri {
  /** profil hedefi için Gateway adresi. */
  gateway?: string;
  ollamaUrl?: string;
  /** Testlerde sahte Anthropic sunucusu. */
  anthropicUrl?: string;
}

export function hedefCoz(spec: string, o: HedefSecenekleri = {}): Hedef {
  const s = spec.trim();
  if (s === 'claude-code' || s.startsWith('claude-code:')) {
    const m = s.slice('claude-code'.length).replace(/^:/, '') || null;
    return { tur: 'claude-code', model: m, etiket: m ? `claude-code:${m}` : 'claude-code' };
  }
  const i = s.indexOf(':');
  if (i < 0) throw new Error(`Hedef biçimi: profil:<ad> | ollama:<model> | openai:<url>#<model> | claude:<model-id> | claude-code (verilen: ${spec})`);
  const tur = s.slice(0, i);
  const geri = s.slice(i + 1);
  switch (tur) {
    case 'profil': {
      const ad = !geri || geri === 'otomatik' ? null : geri;
      return { tur: 'profil', ad, sunucu: (o.gateway ?? 'http://127.0.0.1:8780').replace(/\/+$/, ''), etiket: `profil:${ad ?? 'otomatik'}` };
    }
    case 'ollama':
      if (!geri) throw new Error('ollama:<model> — model adı gerekli (ör. ollama:qwen3.5:9b)');
      return { tur: 'ollama', model: geri, url: (o.ollamaUrl ?? OLLAMA_URL).replace(/\/+$/, ''), etiket: `ollama:${geri}` };
    case 'openai': {
      const j = geri.lastIndexOf('#');
      if (j <= 0 || j === geri.length - 1) throw new Error('openai:<url>#<model> — ör. openai:http://127.0.0.1:8800/v1#qwen3.5-9b');
      const url = geri.slice(0, j).replace(/\/+$/, '');
      const model = geri.slice(j + 1);
      if (!/^https?:\/\//.test(url)) throw new Error(`openai: adres http(s):// ile başlamalı (${url})`);
      return { tur: 'openai', model, url, etiket: `openai:${model}` };
    }
    case 'claude': {
      const model = geri || VARSAYILAN_CLAUDE;
      if (!/^claude-[a-z0-9.-]+$/.test(model)) throw new Error(`Geçersiz Claude model kimliği: ${model}`);
      return { tur: 'claude', model, url: (o.anthropicUrl ?? process.env.OLCUM_ANTHROPIC_URL ?? 'https://api.anthropic.com').replace(/\/+$/, ''), etiket: `claude:${model}` };
    }
    default:
      throw new Error(`Bilinmeyen hedef türü: ${tur}`);
  }
}

/** Hedef ücretli bir buluta mı gidiyor? */
export function ucretliMi(h: Hedef): boolean {
  return h.tur === 'claude' || h.tur === 'claude-code';
}

/** Dosya adında kullanılabilir kısa etiket. */
export function dosyaEtiketi(h: Hedef): string {
  return h.etiket.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}
