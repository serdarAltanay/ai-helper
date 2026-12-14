// Ajanın doküman yetenekleri: yerel PDF/DOCX/XLSX okuma ve DOCX yazma (@yonga/documents), koleksiyon araması (Gateway).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { DocsHooks } from '@yonga/core';
import type { RagSearchResult } from '@yonga/protocol';
import { extractDocument, formatExtracted, markdownToDocx } from '@yonga/documents';

export function docsHooks(server: string): DocsHooks {
  return {
    async read(abs, opts) {
      const doc = await extractDocument(readFileSync(abs), path.basename(abs), opts);
      return { text: formatExtracted(doc), kind: doc.kind, pages: doc.pages, warnings: doc.warnings };
    },
    writeDocx(markdown, title) {
      return markdownToDocx(markdown, { title, author: 'Yonga' });
    },
    async search(query, collections, k, signal) {
      let res: Response;
      try {
        res = await fetch(`${server.replace(/\/+$/, '')}/api/rag/search`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query, collections, k }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
        });
      } catch (err) {
        const c = (err as { cause?: { code?: string } }).cause;
        throw new Error(`Gateway'e ulaşılamadı (${server}): ${c?.code ?? (err as Error).message}`);
      }
      const data = (await res.json().catch(() => null)) as (RagSearchResult & { error?: string }) | null;
      if (!res.ok || !data) throw new Error(data?.error ?? `HTTP ${res.status}`);
      return data;
    },
  };
}
