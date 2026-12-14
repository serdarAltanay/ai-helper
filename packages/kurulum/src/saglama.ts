// Kurulumdan sonra Gateway'i yönetim API'siyle ayarlar: yönetici parolası (ilk kurulum yalnızca localhost'tan),
// izinli ağ, model sunucuları, profil zincirleri ve profil ayarları (efor). Web'deki Yönetim ekranında elle
// yapılanın aynısıdır ve denetim kaydına düşer. Tekrar çalıştırılabilir: var olan kayıt güncellenir, kopyası açılmaz.
import os from 'node:os';
import { PackageError } from './manifest.ts';
import { ROLLER, type RolAdi } from './katalog.ts';
import type { SavedPlan } from './paketler.ts';

type Log = (s: string) => void;

/** PUT /api/admin/profiles/:id/ayarlar gövdesi (P2 sözleşmesi). */
export interface ProfilAyarlari {
  /** İstek gövdesine (istemci aynı alanı vermediyse) derin birleştirilir. */
  varsayilan: Record<string, unknown>;
  /** x-yonga-efor: yuksek başlığında varsayılanın üstüne eklenir. */
  yuksek: Record<string, unknown>;
  /** Düşünme bütçesi (token): 0 kapalı, -1 sınırsız, >0 Gateway sınırlar. */
  dusunmeButcesi: number;
  yuksekDusunmeButcesi: number;
  /** İlk yanıt başlığına kadar en uzun bekleme. */
  baslikZamanAsimiSn: number;
  /** Akışta iki parça arası en uzun sessizlik. */
  durmaZamanAsimiSn: number;
}

/**
 * Efor seviyeleri (her biri kendi profili ve zinciri; katmanda eforun ayrı modeli olabilir): hızlı = hizli (düşünme
 * kapalı) · normal = sohbet/ajan · yüksek = yuksek (uzun düşünme; eski istemcilerin sohbet/ajan + x-yonga-efor: yuksek
 * isteklerinde o profilin "yuksek" alanları geçerli) · derin = derin (sınırsız düşünme, saatlerce sürebilen iş).
 */
export const PROFIL_AYARLARI: Record<string, ProfilAyarlari> = {
  hizli: { varsayilan: {}, yuksek: {}, dusunmeButcesi: 0, yuksekDusunmeButcesi: 0, baslikZamanAsimiSn: 300, durmaZamanAsimiSn: 120 },
  sohbet: { varsayilan: {}, yuksek: { max_tokens: 32768 }, dusunmeButcesi: 4096, yuksekDusunmeButcesi: 16384, baslikZamanAsimiSn: 900, durmaZamanAsimiSn: 300 },
  ajan: { varsayilan: {}, yuksek: { max_tokens: 65536 }, dusunmeButcesi: 4096, yuksekDusunmeButcesi: 32768, baslikZamanAsimiSn: 1800, durmaZamanAsimiSn: 600 },
  yuksek: { varsayilan: { max_tokens: 65536 }, yuksek: { max_tokens: 65536 }, dusunmeButcesi: 32768, yuksekDusunmeButcesi: 32768, baslikZamanAsimiSn: 1800, durmaZamanAsimiSn: 600 },
  derin: { varsayilan: {}, yuksek: {}, dusunmeButcesi: -1, yuksekDusunmeButcesi: -1, baslikZamanAsimiSn: 3600, durmaZamanAsimiSn: 1800 },
};

/** Bu bilgisayarın yerel ağları (ör. 192.168.1.0/24); sanal bağdaştırıcılar ve otomatik adresler hariç. */
export function localNetworks(ifaces = os.networkInterfaces()): { cidr: string; ad: string; adres: string }[] {
  const out: { cidr: string; ad: string; adres: string }[] = [];
  for (const [name, list] of Object.entries(ifaces)) {
    if (/vEthernet|VirtualBox|VMware|WSL|Hyper-V|Loopback|docker|Tailscale|ZeroTier/i.test(name)) continue;
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      const prefix = Number(a.cidr?.split('/')[1] ?? 24);
      const net = networkAddress(a.address, prefix);
      if (!out.some((o) => o.cidr === net)) out.push({ cidr: net, ad: name, adres: a.address });
    }
  }
  return out;
}

export function networkAddress(ip: string, prefix: number): string {
  const n = ip.split('.').reduce((acc, p) => (acc << 8) | Number(p), 0) >>> 0;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const v = (n & mask) >>> 0;
  return `${[24, 16, 8, 0].map((s) => (v >>> s) & 255).join('.')}/${prefix}`;
}

interface Backend {
  id: number;
  /** Gateway şema 4+ */
  etiket?: string;
  name: string;
  baseUrl: string;
  model: string;
  enabled: boolean;
}

class Client {
  private cookie = '';
  private readonly base: string;
  constructor(base: string, cookie = '') {
    this.base = base;
    this.cookie = cookie;
  }
  async call<T = unknown>(method: string, path: string, body?: unknown): Promise<{ status: number; json: T }> {
    let res: Response;
    try {
      res = await fetch(this.base + path, {
        method,
        headers: { 'content-type': 'application/json', ...(this.cookie ? { cookie: this.cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      throw new PackageError(`Gateway'e bağlanılamadı (${this.base}): ${(err as Error).message}`);
    }
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0]!;
    const text = await res.text();
    let json: unknown = text;
    try {
      json = JSON.parse(text);
    } catch {
      /* düz metin */
    }
    return { status: res.status, json: json as T };
  }
}

const errText = (j: unknown) => (j && typeof j === 'object' && 'error' in j ? String((j as { error: unknown }).error) : JSON.stringify(j));

export interface ProvisionResult {
  parolaBelirlendi: boolean;
  sunucular: Record<string, number>;
  uyarilar: string[];
}

/**
 * plan: kaydedilmiş motor planı (sunucu\motor\plan.json). networks: kullanıcı rolüyle izin verilecek ağlar (CIDR).
 * Gateway "derin" profilini ya da profil ayarlarını tanımıyorsa (eski sürüm) uyarı verilir, kurulum sürer.
 */
/**
 * Gateway'i kurulum planına göre ayarlar: yönetici parolası, izinli ağlar, model sunucuları, zincirler, efor ayarları.
 * `plan` null ise (model yok) yalnızca parola, ağlar ve efor ayarları yazılır; kurulumun önceki sunucuları kapatılır.
 * `modeller: false`: yalnızca parola ve ağlar (model sunucularını denetleyici tanımlar: yerel-saglama.ts).
 * Kimlik: `password` (ilk kurulumda belirlenir, sonra giriş) ya da `oturum` (yerel yönetici oturumu, yerel-saglama.ts).
 */
export async function provisionGateway(o: {
  url: string;
  password?: string | null;
  oturum?: string | null;
  plan: SavedPlan | null;
  networks: string[];
  log: Log;
  modeller?: boolean;
}): Promise<ProvisionResult> {
  const { log, plan } = o;
  const c = new Client(o.url.replace(/\/+$/, ''), o.oturum ? `yonga_admin=${o.oturum}` : '');
  const uyarilar: string[] = [];

  const me = await c.call<{ admin?: { setupRequired?: boolean } }>('GET', '/api/me');
  if (me.status !== 200) throw new PackageError(`Gateway yanıt vermedi (/api/me ${me.status}).`);
  let parolaBelirlendi = false;
  if (o.oturum) {
    /* yerel oturum: parola adımı yok */
  } else if (!o.password) {
    throw new PackageError('Yönetici parolası gerekli.');
  } else if (me.json.admin?.setupRequired) {
    const r = await c.call('POST', '/api/admin/setup', { password: o.password });
    if (r.status !== 200) throw new PackageError(`Yönetici parolası belirlenemedi: ${errText(r.json)}`);
    parolaBelirlendi = true;
    log('Yönetici parolası belirlendi.');
  } else {
    const r = await c.call('POST', '/api/admin/login', { password: o.password });
    if (r.status !== 200) throw new PackageError(`Yönetici girişi başarısız (parola daha önce belirlenmiş): ${errText(r.json)}`);
    log('Yönetici girişi yapıldı (parola daha önce belirlenmişti).');
  }

  try {
    // İzinli ağlar
    const ips = await c.call<{ address: string }[]>('GET', '/api/admin/ips');
    const have = new Set((Array.isArray(ips.json) ? ips.json : []).map((i) => i.address));
    for (const net of o.networks) {
      if (have.has(net)) continue;
      const r = await c.call('POST', '/api/admin/ips', { address: net, label: 'Kurulum: yerel ağ', role: 'user', enabled: true });
      if (r.status === 201 || r.status === 200) log(`İzinli ağ eklendi: ${net}`);
      else uyarilar.push(`İzinli ağ eklenemedi (${net}): ${errText(r.json)}`);
    }

    if (o.modeller === false) return { parolaBelirlendi, sunucular: {}, uyarilar };

    // Model sunucuları (aynı sunucuyu gösteren roller tek kayıt)
    const list = await c.call<Backend[]>('GET', '/api/admin/backends');
    const existing = Array.isArray(list.json) ? list.json : [];
    const ids: Record<string, number> = {};
    const byName = new Map<string, NonNullable<SavedPlan['roller'][RolAdi]>>();
    for (const r of Object.values(plan?.roller ?? {})) if (r && !byName.has(r.sunucuAdi)) byName.set(r.sunucuAdi, r);
    if (!plan) log('Model yok: model sunucuları ve zincirler tanımlanmadı (model eklenince: yonga-kurulum modeller-ekle <klasör> ya da modeller-kur <paket>).');
    for (const [name, r] of byName) {
      // etiket: model seçicide görünen ad (eski Gateway bilinmeyen alanı yok sayar)
      const body = { name, baseUrl: r.baseUrl, model: r.model, enabled: true, etiket: r.modelAdi };
      const found = existing.find((b) => b.name === name);
      let id: number;
      if (found) {
        id = found.id;
        if (found.baseUrl !== r.baseUrl || found.model !== r.model || !found.enabled || (found.etiket !== undefined && found.etiket !== r.modelAdi)) {
          const u = await c.call('PATCH', `/api/admin/backends/${id}`, body);
          if (u.status !== 200) throw new PackageError(`${name} güncellenemedi: ${errText(u.json)}`);
          log(`Model sunucusu güncellendi: ${name} → ${r.baseUrl} (${r.model})`);
        }
      } else {
        const a = await c.call<{ id: number; status?: string }>('POST', '/api/admin/backends', body);
        if (a.status !== 201) throw new PackageError(`${name} eklenemedi: ${errText(a.json)}`);
        id = a.json.id;
        log(`Model sunucusu eklendi: ${name} → ${r.baseUrl} (${r.model}: ${r.modelAdi})`);
      }
      ids[name] = id;
      // Eşzamanlılık ve bağlam (P2 sütunları). Eski Gateway bilinmeyen alanları yok sayar.
      const extra = await c.call('PATCH', `/api/admin/backends/${id}`, { maxConcurrent: r.paralel, contextLength: r.baglam });
      if (extra.status !== 200) uyarilar.push(`${name}: eşzamanlılık/bağlam yazılamadı (${extra.status}).`);
    }
    // Önceki planda olup bu planda modeli olmayan kurulum sunucuları kapatılır (silinmez: model gelince açılır).
    const kurulumAdlari = new Set(ROLLER.map((rol) => `yerel-${rol}`));
    for (const b of existing) {
      if (!kurulumAdlari.has(b.name) || byName.has(b.name) || !b.enabled) continue;
      const u = await c.call('PATCH', `/api/admin/backends/${b.id}`, { enabled: false });
      if (u.status === 200) log(`Model sunucusu kapatıldı (modeli bu planda yok): ${b.name}`);
      else uyarilar.push(`${b.name} kapatılamadı: ${errText(u.json)}`);
    }

    // Profil zincirleri
    for (const [profile, roles] of Object.entries(plan?.zincirler ?? {})) {
      const chain = [...new Set(roles.map((rol) => ids[plan!.roller[rol]!.sunucuAdi]!))];
      const r = await c.call('PUT', `/api/admin/profiles/${profile}/chain`, { chain });
      if (r.status === 200) log(`Zincir: ${profile} → ${roles.map((rol) => plan!.roller[rol]!.sunucuAdi).join(' → ') || '(boş: bu iş için model yok)'}`);
      else if (r.status === 404) uyarilar.push(`Gateway "${profile}" profilini tanımıyor (bu sürümde yok); zincir yazılmadı.`);
      else throw new PackageError(`${profile} zinciri yazılamadı: ${errText(r.json)}`);
    }

    // Profil ayarları (efor)
    let ayarYazildi = 0;
    for (const [profile, ayar] of Object.entries(PROFIL_AYARLARI)) {
      const r = await c.call('PUT', `/api/admin/profiles/${profile}/ayarlar`, ayar);
      if (r.status === 200) {
        ayarYazildi++;
        continue;
      }
      if (r.status === 404 && ayarYazildi === 0) {
        // İlk profilde bile yok: bu Gateway sürümünde profil ayarları uç noktası yok.
        uyarilar.push('Gateway profil ayarlarını (efor, düşünme bütçesi, zaman aşımları) desteklemiyor; varsayılanlar geçerli.');
        break;
      }
      uyarilar.push(r.status === 404 ? `Gateway "${profile}" profilini tanımıyor; profil ayarları yazılmadı.` : `${profile} profil ayarları yazılamadı: ${errText(r.json)}`);
    }
    if (ayarYazildi) log(`Profil ayarları (efor): ${ayarYazildi} profil`);
    return { parolaBelirlendi, sunucular: ids, uyarilar };
  } finally {
    await c.call('POST', '/api/admin/logout').catch(() => {});
  }
}

/** Parola gücü: Gateway'in kuralıyla aynı alt sınır (en az 10 karakter); asıl denetimi Gateway yapar. */
export function passwordProblem(p: string): string | null {
  if (p.length < 10) return 'Parola en az 10 karakter olmalı.';
  return null;
}
