/**
 * OpenAI uyumlu SSE akışını ayrıştırır: her `data:` satırının JSON yükünü verir.
 * `[DONE]` gelince biter. Satırlar parça sınırlarında bölünebileceği için tampon tutulur.
 */
export async function* readSseData(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).replace(/\r$/, '');
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      if (payload === '[DONE]') return;
      try {
        yield JSON.parse(payload);
      } catch {
        // bozuk satır: atla
      }
    }
  }
}

interface DeltaChunk {
  choices?: { delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null } }[];
  error?: { message?: string };
}

/** Bir akış parçasından metin ve düşünme (reasoning) içeriğini çıkarır. vLLM/SGLang/llama.cpp farklı alan adları kullanabilir. */
export function extractDelta(chunk: unknown): { text: string; reasoning: string; error?: string } {
  const c = chunk as DeltaChunk;
  if (c?.error) return { text: '', reasoning: '', error: c.error.message ?? 'Model sunucusu hata döndürdü.' };
  const d = c?.choices?.[0]?.delta;
  return {
    text: d?.content ?? '',
    reasoning: d?.reasoning_content ?? d?.reasoning ?? '',
  };
}
