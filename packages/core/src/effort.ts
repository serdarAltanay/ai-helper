// Efor seviyeleri → Gateway profili, istek başlıkları ve ajan varsayılanları.
//
// Gateway sözleşmesi (P2):
//   hizli  → model: <hizli profili>             (katmanın küçük modeli ya da ana model; düşünme kapalı)
//   normal → model: <ajan profili>
//   yuksek → model: <yuksek profili> + başlık x-yonga-efor: yuksek   (uzun düşünme / max_tokens; katmanda ayrı model)
//   derin  → model: <derin profili>              (en güvenilir/büyük model, sınırsız düşünme; ilk token dakikalar sürebilir)
// Her profilin zinciri o eforun modelini gösterir; katmana göre farklı boyutta modeller (docs/MODELLER.md §2.1).
// Profil adları config.json'dan değiştirilebilir (profil, hizliProfili, yuksekProfili, derinProfili).
import type { AgentEffort } from '@yonga/protocol';

export const EFFORTS: readonly AgentEffort[] = ['hizli', 'normal', 'yuksek', 'derin'];

export const isEffort = (v: unknown): v is AgentEffort => typeof v === 'string' && (EFFORTS as readonly string[]).includes(v);

export interface EffortProfiles {
  /** normal ve yüksek eforun profili (varsayılan "ajan"). */
  normal: string;
  hizli: string;
  /** Yüksek eforun profili; boşsa normal profil + x-yonga-efor: yuksek (eski Gateway). */
  yuksek?: string;
  derin: string;
}

export interface EffortRoute {
  profile: string;
  headers: Record<string, string>;
}

export function effortRoute(effort: AgentEffort, p: EffortProfiles): EffortRoute {
  switch (effort) {
    case 'hizli':
      return { profile: p.hizli, headers: {} };
    case 'normal':
      return { profile: p.normal, headers: {} };
    case 'yuksek':
      return { profile: p.yuksek || p.normal, headers: { 'x-yonga-efor': 'yuksek' } };
    case 'derin':
      return { profile: p.derin, headers: {} };
  }
}

export interface EffortDefaults {
  /** Bir turdaki en fazla model çağrısı. */
  maxSteps: number;
  /** İstekten ilk veri parçasına kadar bekleme (sn). Büyük istemde istem işleme bu süreye girer. */
  firstByteSec: number;
  /** Akış sürerken iki parça arası en fazla sessizlik (sn). */
  idleSec: number;
}

/**
 * Config'te açıkça verilmeyen değerler efora göre ölçeklenir. Derin eforda büyük model RAM'de çalışabilir:
 * 100K+ token'lık istemin işlenmesi dakikalar (yarım saati aşabilir) sürer, bu yüzden ilk yanıt süresi uzundur.
 *
 * Süreler Gateway'in profil zaman aşımlarından (P1 kurulumu: hizli 300/120, ajan 1800/600, derin 3600/1800 sn) biraz
 * uzun tutulur: önce Gateway'in açıklayıcı hatası gelsin, istemci erken vazgeçmesin.
 */
export const EFFORT_DEFAULTS: Record<AgentEffort, EffortDefaults> = {
  hizli: { maxSteps: 40, firstByteSec: 360, idleSec: 180 },
  normal: { maxSteps: 80, firstByteSec: 1920, idleSec: 660 },
  yuksek: { maxSteps: 150, firstByteSec: 2400, idleSec: 900 },
  derin: { maxSteps: 300, firstByteSec: 7200, idleSec: 2100 },
};

export const EFFORT_LABEL: Record<AgentEffort, string> = {
  hizli: 'hızlı',
  normal: 'normal',
  yuksek: 'yüksek',
  derin: 'derin',
};
