import { memo, useState } from 'react';
import type { Diagnostic, MemoryReport, TestReport, ToolDisplay } from '@yonga/protocol';

type Check = Extract<ToolDisplay, { kind: 'check' }>;

const kb = (n: number) => (Math.abs(n) >= 1024 ? `${(n / 1024).toFixed(n % 1024 ? 1 : 0)} KB` : `${n} B`);
const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(8, '0')}`;

/** Araç satırının sağındaki kısa bilgi. */
export function checkMeta(d: Check): { text: string; bad: boolean } {
  if (d.what === 'bellek' && d.memory) {
    const top = [...d.memory.regions].sort((a, b) => b.used / (b.size || 1) - a.used / (a.size || 1))[0];
    return top ? { text: `${top.name} %${((top.used / top.size) * 100).toFixed(1)}`, bad: top.used / top.size >= 0.9 } : { text: kb(d.memory.totals.image), bad: false };
  }
  if ((d.what === 'test' || d.what === 'simulasyon') && d.tests) return { text: `${d.tests.passed}/${d.tests.total} geçti`, bad: d.tests.failed > 0 || !d.ok };
  if (d.what === 'simulasyon') return { text: `${d.ok ? 'başarılı' : 'başarısız'} · ${(d.durationMs / 1000).toFixed(1)} sn`, bad: !d.ok };
  if (d.timedOut) return { text: 'zaman aşımı', bad: true };
  const parts = [`${d.errors} hata`, `${d.warnings} uyarı`];
  return { text: parts.join(' · '), bad: !d.ok || d.errors > 0 };
}

function DiagList({ items }: { items: Diagnostic[] }) {
  const [all, setAll] = useState(false);
  const sorted = [...items].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'hata' ? -1 : b.severity === 'hata' ? 1 : 0));
  const shown = all ? sorted : sorted.slice(0, 40);
  return (
    <div className="diags">
      {shown.map((d, i) => (
        <div key={i} className={`diag sev-${d.severity}`}>
          <span className="diag-sq" />
          <span className="diag-loc mono">{d.file ? `${d.file}${d.line ? `:${d.line}${d.col ? `:${d.col}` : ''}` : ''}` : d.tool}</span>
          <span className="diag-msg">
            {d.message}
            {d.code && <span className="diag-code mono"> [{d.code}]</span>}
            {d.notes?.map((n, j) => (
              <span key={j} className="diag-note">
                {n}
              </span>
            ))}
          </span>
        </div>
      ))}
      {sorted.length > shown.length && (
        <button className="diff-more" onClick={() => setAll(true)}>
          {sorted.length - shown.length} bulgu daha
        </button>
      )}
    </div>
  );
}

function Tests({ t }: { t: TestReport }) {
  return (
    <div className="tests">
      <div className="tests-sum">
        <span className="ok-text">{t.passed} geçti</span>
        <span className={t.failed ? 'err-text' : 'faint'}>{t.failed} başarısız</span>
        <span className="faint">{t.skipped} atlandı</span>
        <span className="grow" />
        <span className="faint mono">{t.framework}</span>
      </div>
      {t.failures.map((f) => (
        <div key={f.name} className="diag sev-hata">
          <span className="diag-sq" />
          <span className="diag-loc mono">{f.name}</span>
          <span className="diag-msg">{f.message}</span>
        </div>
      ))}
    </div>
  );
}

function Memory({ m }: { m: MemoryReport }) {
  const [syms, setSyms] = useState(false);
  return (
    <div className="mem">
      <div className="mem-head faint mono">
        {m.elf} · {m.arch}
        {m.linkerScript ? ` · ${m.linkerScript}` : ''}
      </div>
      {m.regions.length ? (
        m.regions.map((g) => {
          const frac = g.size ? g.used / g.size : 0;
          return (
            <div key={g.name} className="mem-row" title={`${hex(g.origin)} – ${hex(g.origin + g.size)}`}>
              <span className="mem-name mono">{g.name}</span>
              <span className="mem-bar">
                <span className={frac >= 0.9 ? 'hi' : frac >= 0.75 ? 'mid' : ''} style={{ width: `${Math.min(100, frac * 100)}%` }} />
              </span>
              <span className="mem-num mono">
                {kb(g.used)} / {kb(g.size)}
              </span>
              <span className="mem-pct mono">{(frac * 100).toFixed(1)}%</span>
              <span className={`mem-delta mono${g.delta && g.delta > 0 ? ' up' : g.delta && g.delta < 0 ? ' down' : ''}`}>
                {g.delta ? `${g.delta > 0 ? '+' : '−'}${kb(Math.abs(g.delta))}` : ''}
              </span>
            </div>
          );
        })
      ) : (
        <div className="mem-row">
          <span className="faint">
            Görüntü {kb(m.totals.image)} · RAM {kb(m.totals.ram)} (linker script bulunamadı, bölge doluluğu hesaplanamadı)
          </span>
        </div>
      )}
      {m.top.length > 0 && (
        <>
          <button className="mem-toggle" onClick={() => setSyms(!syms)} aria-expanded={syms}>
            {syms ? 'En büyük sembolleri gizle' : `En büyük ${m.top.length} sembol`}
          </button>
          {syms && (
            <div className="mem-syms">
              {m.top.map((s) => (
                <div key={s.name} className="mem-sym">
                  <span className="mono mem-sym-size">{kb(s.size)}</span>
                  <span className="faint">{s.kind}</span>
                  <span className="mono mem-sym-name">{s.name}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Derleme, statik analiz, test, bellek ve simülasyon sonucu. */
export const CheckView = memo(function CheckView({ d }: { d: Check }) {
  const [raw, setRaw] = useState(false);
  if (d.what === 'simulasyon') {
    // Simülasyonda çıktının kendisi sonuçtur (UART / semihosting): gizlenmez.
    return (
      <div className="chkv">
        {d.command && <pre className="cmd">{d.command}</pre>}
        {d.tests && <Tests t={d.tests} />}
        {!d.tests && <div className={`chkv-empty ${d.ok ? 'ok-text' : 'err-text'}`}>{d.ok ? 'Simülasyon başarılı.' : 'Simülasyon başarısız.'}</div>}
        <pre className="out">{d.output || '(çıktı yok)'}</pre>
      </div>
    );
  }
  return (
    <div className="chkv">
      {d.command && <pre className="cmd">{d.command}</pre>}
      {d.tests && <Tests t={d.tests} />}
      {d.diagnostics.length > 0 && <DiagList items={d.diagnostics} />}
      {d.what !== 'bellek' && !d.diagnostics.length && !d.tests && (
        <div className={`chkv-empty ${d.ok ? 'ok-text' : 'err-text'}`}>{d.ok ? 'Bulgu yok.' : 'Hata biçimi tanınmadı; ham çıktıya bakın.'}</div>
      )}
      {d.memory && <Memory m={d.memory} />}
      {d.output && (
        <>
          <button className="mem-toggle" onClick={() => setRaw(!raw)} aria-expanded={raw}>
            {raw ? 'Ham çıktıyı gizle' : 'Ham çıktı'}
          </button>
          {raw && <pre className="out">{d.output}</pre>}
        </>
      )}
    </div>
  );
});
