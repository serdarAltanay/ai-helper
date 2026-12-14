import { memo, useMemo, useState, type MouseEvent } from 'react';
import type { ChatSource } from '@yonga/protocol';
import { renderMarkdown } from '../markdown.ts';
import { copyText } from '../util.ts';

export interface UiMessage {
  key: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning: string;
  backend: string | null;
  incomplete: boolean;
  /** Yanıt hâlâ akıyor. */
  streaming?: boolean;
  error?: string;
  /** Modele verilen doküman parçaları ([n] alıntıları). */
  sources?: ChatSource[] | null;
  sourceNote?: string | null;
}

function Sources({ sources, note }: { sources: ChatSource[]; note: string | null | undefined }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="sources">
      <div className="sources-head">
        <span className="label">Kaynaklar</span>
        {!sources.length && <span className="faint" style={{ fontSize: 12.5 }}>Seçili koleksiyonlarda ilgili parça bulunamadı.</span>}
      </div>
      {note && <div className="notice" style={{ margin: '0 0 8px' }}>{note}</div>}
      {sources.map((s) => (
        <div key={s.n} className={`source${open === s.n ? ' open' : ''}`}>
          <button className="source-line" onClick={() => setOpen(open === s.n ? null : s.n)} aria-expanded={open === s.n}>
            <span className="source-n">[{s.n}]</span>
            <span className="source-doc">{s.documentName}</span>
            {s.pageFrom && (
              <span className="mono faint">
                s. {s.pageFrom}
                {s.pageTo && s.pageTo !== s.pageFrom ? `–${s.pageTo}` : ''}
              </span>
            )}
            <span className="source-heading">{s.heading}</span>
          </button>
          {open === s.n && <pre className="out">{s.text}</pre>}
        </div>
      ))}
    </div>
  );
}

async function onProseClick(e: MouseEvent<HTMLDivElement>) {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-copy]');
  if (!btn) return;
  const code = btn.closest('.codeblock')?.querySelector('code');
  if (!code) return;
  const ok = await copyText(code.textContent ?? '');
  btn.textContent = ok ? 'Kopyalandı' : 'Kopyalanamadı';
  setTimeout(() => (btn.textContent = 'Kopyala'), 1500);
}

export function AssistantBody({ content }: { content: string }) {
  const html = useMemo(() => renderMarkdown(content), [content]);
  return <div className="prose" onClick={onProseClick} dangerouslySetInnerHTML={{ __html: html }} />;
}

export const Message = memo(function Message({ m }: { m: UiMessage }) {
  if (m.role === 'user') {
    return (
      <div className="turn turn-user">
        <div className="user-msg">{m.content}</div>
      </div>
    );
  }

  const waiting = m.streaming && !m.content && !m.reasoning;
  return (
    <div className="turn">
      <div className="asst-head">
        <span className={`sq${m.streaming ? ' busy' : ''}`} />
        <span className="label">{m.backend ?? (waiting ? 'bağlanıyor' : 'asistan')}</span>
      </div>

      {m.reasoning && (
        <details className="reasoning" open={m.streaming && !m.content}>
          <summary className="label">Düşünme · {m.reasoning.length} karakter</summary>
          <div className="reasoning-body">{m.reasoning}</div>
        </details>
      )}

      {m.content && <AssistantBody content={m.content} />}

      {m.sources && !m.streaming && <Sources sources={m.sources} note={m.sourceNote} />}

      {m.error && <div className="notice error">{m.error}</div>}
      {!m.error && m.incomplete && !m.streaming && (
        <div className="notice">Yanıt yarıda kesildi. Aynı soruyu yeniden gönderebilirsiniz.</div>
      )}
    </div>
  );
});
