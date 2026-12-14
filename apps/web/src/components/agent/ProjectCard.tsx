import { useCallback, useEffect, useState } from 'react';
import type { FolderInspection } from '@yonga/protocol';
import { agentApi } from '../../api.ts';
import type { Notify } from '../../App.tsx';

/** Seçili klasörün kısa profili: derleme sistemi, hedef, komutlar, araç zinciri, YONGA.md. */
export function ProjectCard({ folder, notify }: { folder: string; notify: Notify }) {
  const [info, setInfo] = useState<FolderInspection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setInfo(await agentApi.inspect(folder));
    } catch (err) {
      setInfo(null);
      setError((err as Error).message);
    }
  }, [folder]);

  useEffect(() => {
    setInfo(null);
    void load();
  }, [load]);

  async function createYongaMd() {
    setCreating(true);
    try {
      await agentApi.initYongaMd(folder);
      notify('YONGA.md taslağı oluşturuldu. Hedef ve komutları kontrol edip düzeltin.');
      await load();
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setCreating(false);
    }
  }

  if (error) return <div className="pc pc-quiet faint">Proje incelenemedi: {error}</div>;
  if (!info) return <div className="pc pc-quiet faint">Proje inceleniyor…</div>;
  const p = info.project;
  if (!info.cpp) {
    return <div className="pc pc-quiet faint">C/C++ projesi algılanmadı; derleme, analiz ve test araçları bu klasörde sunulmaz.</div>;
  }

  const chips = [
    ...p.buildSystems,
    p.compiler,
    [p.mcu, p.cpu].filter(Boolean).join(' / ') || null,
    p.rtos,
    p.sdk,
  ].filter((x): x is string => !!x);
  const fromMd = Object.keys(p.commands).length > 0;
  const build = p.commands.derleme ?? info.inferred.derleme;
  const test = p.commands.test ?? info.inferred.test;
  const important = ['cmake', 'ninja', 'make', 'arm-none-eabi-gcc', 'clang-tidy', 'cppcheck', 'clangd'];
  const missingImportant = info.missing.filter((m) => important.includes(m));

  return (
    <div className="pc">
      <div className="pc-row">
        <span className="label pc-label">Proje</span>
        <span className="pc-chips">
          {chips.map((c) => (
            <span key={c} className="pc-chip mono">
              {c}
            </span>
          ))}
        </span>
      </div>
      <div className="pc-row">
        <span className="label pc-label">Derleme</span>
        <span className="pc-cmd mono" title={build ?? ''}>
          {build ?? 'tahmin edilemedi — YONGA.md "derleme:" satırı gerekli'}
        </span>
        {build && <span className={`badge ${fromMd ? 'plain' : ''}`}>{p.commands.derleme ? 'YONGA.md' : 'tahmin'}</span>}
      </div>
      {test && (
        <div className="pc-row">
          <span className="label pc-label">Test</span>
          <span className="pc-cmd mono" title={test}>
            {test}
          </span>
          <span className="badge plain">{p.commands.test ? 'YONGA.md' : 'tahmin'}</span>
        </div>
      )}
      <div className="pc-row">
        <span className="label pc-label">Araçlar</span>
        <button className="pc-tools" onClick={() => setToolsOpen(!toolsOpen)} aria-expanded={toolsOpen}>
          {info.tools.length} bulundu
          {missingImportant.length > 0 && <span className="pc-missing"> · eksik: {missingImportant.join(', ')}</span>}
        </button>
      </div>
      {toolsOpen && (
        <div className="pc-toollist">
          {info.tools.map((t) => (
            <div key={t.id} className="pc-tool" title={t.path}>
              <span className="mono">{t.id}</span>
              <span className="mono faint">{t.version ?? '?'}</span>
              <span className="faint">{t.source}</span>
            </div>
          ))}
          <div className="faint pc-hint">
            Bulunamayan bir aracın yolunu <span className="mono">~/.yonga/config.json</span> → <span className="mono">"araclar"</span> ile verin.
          </div>
        </div>
      )}
      {!p.hasYongaMd && (
        <div className="pc-row pc-yongamd">
          <span className="muted">YONGA.md yok. Hedefi, komutları ve proje kurallarını kalıcı yapmak için taslak oluşturun.</span>
          <span className="grow" />
          <button className="btn sm" disabled={creating} onClick={() => void createYongaMd()}>
            YONGA.md oluştur
          </button>
        </div>
      )}
    </div>
  );
}
