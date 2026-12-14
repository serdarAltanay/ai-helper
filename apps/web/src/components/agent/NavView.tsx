import { memo, useState } from 'react';
import type { NavItem, ToolDisplay } from '@yonga/protocol';

type Nav = Extract<ToolDisplay, { kind: 'nav' }>;

/** Araç satırının sağındaki kısa bilgi. */
export function navMeta(d: Nav): string {
  switch (d.action) {
    case 'definition':
      return d.items[0] ? `${d.items[0].file}:${d.items[0].line}` : 'bulunamadı';
    case 'references':
      return `${d.total} başvuru`;
    case 'outline':
      return `${d.total} sembol`;
    case 'search':
      return `${d.total} sonuç`;
    case 'callers':
      return `${d.total} çağıran`;
    case 'callees':
      return `${d.total} çağrılan`;
    case 'hover':
      return d.text ? (d.text.split('\n')[0] ?? '').replace(/`/g, '') : 'bilgi yok';
    default:
      return '';
  }
}

function byFile(items: NavItem[]): [string, NavItem[]][] {
  const m = new Map<string, NavItem[]>();
  for (const it of items) {
    const g = m.get(it.file) ?? [];
    g.push(it);
    m.set(it.file, g);
  }
  return [...m];
}

const PAGE = 60;

/** clangd kod gezinme sonucu: konum listesi, dosya taslağı ya da tip bilgisi. */
export const NavView = memo(function NavView({ d }: { d: Nav }) {
  const [all, setAll] = useState(false);
  const items = all ? d.items : d.items.slice(0, PAGE);
  const hidden = d.items.length - items.length;
  return (
    <div className="navv">
      {d.action === 'hover' ? (
        <>
          {d.items[0] && (
            <div className="navv-loc mono faint">
              {d.items[0].file}:{d.items[0].line}
            </div>
          )}
          <pre className="out">{d.text ?? 'Bilgi yok.'}</pre>
        </>
      ) : d.action === 'outline' ? (
        <div className="navv-list">
          {items.map((it, i) => (
            <div key={i} className="navv-row" style={{ paddingLeft: 10 + (it.depth ?? 0) * 16 }}>
              <span className="navv-line mono">{it.line}</span>
              <span className="navv-label mono">{it.label}</span>
              <span className="navv-text mono faint">{it.text}</span>
            </div>
          ))}
        </div>
      ) : items.length ? (
        <div className="navv-list">
          {byFile(items).map(([file, list]) => (
            <div key={file} className="navv-file">
              <div className="navv-fname mono">{file}</div>
              {list.map((it, i) => (
                <div key={i} className={`navv-row${it.label ? '' : ' bare'}`}>
                  <span className="navv-line mono">{it.line}</span>
                  {it.label && <span className="navv-label mono">{it.label}</span>}
                  <span className="navv-text mono">{it.text}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="chkv-empty faint">Sonuç yok.</div>
      )}
      {hidden > 0 && (
        <button className="diff-more" onClick={() => setAll(true)}>
          {hidden} sonuç daha
        </button>
      )}
      {d.total > d.items.length && <div className="faint navv-note">Toplam {d.total}; ilk {d.items.length} gösteriliyor.</div>}
      {d.note && <div className="faint navv-note">{d.note}</div>}
    </div>
  );
});
