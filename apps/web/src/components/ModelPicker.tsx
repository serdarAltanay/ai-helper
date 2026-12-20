import { useEffect, useState } from 'react';
import type { Efor, SecilebilirModel } from '@yonga/protocol';
import { api } from '../api.ts';

const MODEL_KEY = 'ajan.model';

/** Son seçilen model (sunucu adı); null = efora göre. Sohbet ve ajan ekranı aynı seçimi paylaşır. */
export function lastModel(): string | null {
  try {
    const v = localStorage.getItem(MODEL_KEY);
    return v && v !== 'otomatik' ? v : null;
  } catch {
    return null;
  }
}

export function rememberModel(v: string | null): void {
  try {
    if (v) localStorage.setItem(MODEL_KEY, v);
    else localStorage.removeItem(MODEL_KEY);
  } catch {
    /* depolama kapalı olabilir */
  }
}

interface Props {
  value: string | null;
  onChange: (v: string | null) => void;
  /** "Otomatik" seçeneğinde bu eforun varsayılan modeli gösterilir. */
  efor: Efor;
  disabled?: boolean;
}

/**
 * Model seçici: "Otomatik" eforun modelini kullanır (katmana göre hızlı küçük, derin büyük model); elle seçilen model
 * her eforda önce denenir. Düşünme ve zaman aşımları yine efordan gelir. Liste Gateway'den: GET /api/modeller.
 */
export function ModelPicker({ value, onChange, efor, disabled }: Props) {
  const [models, setModels] = useState<SecilebilirModel[] | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .modeller()
        .then((m) => live && setModels(m))
        .catch(() => live && setModels((old) => old ?? []));
    void load();
    const t = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);

  // Eski Gateway (liste yok) ya da hiç model yok: seçici gereksiz. Tek model olsa da gösterilir: hangi modelin
  // çalıştığı görünsün.
  if (!models || (models.length === 0 && !value)) return null;

  const auto = models.find((m) => m.eforlar.includes(efor));
  const selected = value ? models.find((m) => m.ad === value) : undefined;
  const missing = value !== null && !selected;

  return (
    <select
      className="model-secici"
      aria-label="Model"
      value={value ?? ''}
      disabled={disabled}
      title={
        value
          ? `Elle seçilen model: ${selected?.etiket ?? value}. Her eforda önce bu model denenir; düşünme süresi efordan gelir.`
          : `Otomatik: efora göre model${auto ? ` (şu an ${auto.etiket})` : ''}. "görsel" işaretli modeller görsel okuyabilir.`
      }
      onChange={(e) => onChange(e.target.value || null)}
    >
      <option value="">Otomatik{auto ? ` · ${auto.etiket}` : ''}</option>
      {models.map((m) => (
        <option key={m.ad} value={m.ad}>
          {m.etiket}
          {m.gorsel ? ' · görsel' : ''}
          {m.durum === 'down' ? ' (yanıt vermiyor)' : ''}
        </option>
      ))}
      {missing && <option value={value}>{value} (artık yok)</option>}
    </select>
  );
}
