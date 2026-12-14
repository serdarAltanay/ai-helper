import { useEffect, useRef, useState } from 'react';
import type { Collection } from '@yonga/protocol';
import { api } from '../api.ts';
import { IconCheck } from '../icons.tsx';

interface Props {
  selected: string[];
  onChange: (ids: string[]) => void;
}

/** Sohbet yanıtlarına kaynak olacak doküman koleksiyonlarının seçimi. */
export function SourcePicker({ selected, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Collection[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api
      .collections()
      .then(setList)
      .catch(() => setList([]));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Silinmiş koleksiyonlar seçimden düşer.
  const known = list ? selected.filter((id) => list.some((c) => c.id === id)) : selected;
  const toggle = (id: string) => onChange(known.includes(id) ? known.filter((x) => x !== id) : [...known, id]);

  if (list && list.length === 0 && !known.length) return null;

  return (
    <div className="src-picker" ref={ref}>
      <button
        className={`btn sm src-btn${known.length ? ' on' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Yanıtları kurum dokümanlarına dayandır"
      >
        Kaynaklar{known.length ? ` · ${known.length}` : ''}
      </button>
      {open && (
        <div className="src-pop" role="listbox" aria-multiselectable="true">
          <div className="src-pop-head">Seçilen koleksiyonlarda her soru için arama yapılır; bulunan parçalar yanıta [n] alıntısıyla eklenir.</div>
          {!list && <div className="src-pop-head">Yükleniyor…</div>}
          {list?.map((c) => {
            const on = known.includes(c.id);
            return (
              <button key={c.id} role="option" aria-selected={on} className={`src-opt${on ? ' on' : ''}`} onClick={() => toggle(c.id)}>
                <span className="src-check">{on && <IconCheck size={11} />}</span>
                <span>
                  <span className="src-opt-name">{c.name}</span>
                  <span className="src-opt-meta">
                    {c.documentCount} doküman · {c.chunkCount} parça{c.pendingCount ? ` · ${c.pendingCount} işleniyor` : ''}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
