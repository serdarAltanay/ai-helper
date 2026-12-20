import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ChatStreamEvent, EkBilgisi, Efor, GorselUretimDurumu, ProfileId } from '@yonga/protocol';
import { api, ApiError, streamGorsel, streamMessage, uploadEk, type ChatProfile } from '../api.ts';
import { navigate } from '../router.ts';
import { Message, type MesajIslemleri, type UiMessage } from './Message.tsx';
import { Composer } from './Composer.tsx';
import { SourcePicker } from './SourcePicker.tsx';
import { lastModel, ModelPicker, rememberModel } from './ModelPicker.tsx';
import { ekHazirla, gorselMi } from '../ekHazirla.ts';
import { fmtBytes } from '../util.ts';
import { IconFile, IconImage, IconX } from '../icons.tsx';
import type { Notify } from '../App.tsx';

const SOURCES_KEY = 'ajan.kaynaklar';

function lastSources(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SOURCES_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

interface Props {
  conversationId: string | null;
  profiles: ChatProfile[];
  onConversationsChanged: () => void;
  notify: Notify;
}

/**
 * Efor → profil; her profilin zinciri o eforun modelini gösterir (katmana göre farklı boyutta modeller). Yüksek ayrıca
 * `x-yonga-efor: yuksek` gönderir: yüksek profili olmayan eski Gateway'de sohbet profilinin yüksek ayarları geçerli olur.
 */
const EFORLAR: { id: Efor; label: string; profile: ProfileId; title: string }[] = [
  { id: 'hizli', label: 'Hızlı', profile: 'hizli', title: 'Küçük ve hızlı model, düşünmeden kısa yanıt: soru-cevap, küçük düzeltme' },
  { id: 'normal', label: 'Normal', profile: 'sohbet', title: 'Günlük iş: kısa düşünme' },
  { id: 'yuksek', label: 'Yüksek', profile: 'yuksek', title: 'Zor hata, tasarım: daha güçlü model, uzun düşünme ve yanıt' },
  { id: 'derin', label: 'Derin', profile: 'derin', title: 'En güvenilir model, sınırsız düşünme; yanıt çok uzun sürebilir' },
];
const eforInfo = (e: Efor) => EFORLAR.find((x) => x.id === e)!;

const EFOR_KEY = 'ajan.efor';
const GORSEL_BOYUT_KEY = 'yonga.gorselBoyut';

function lastEfor(): Efor {
  try {
    const v = localStorage.getItem(EFOR_KEY);
    if (v === 'hizli' || v === 'normal' || v === 'yuksek' || v === 'derin') return v;
    // Önceki sürüm profil saklıyordu.
    if (localStorage.getItem('ajan.profil') === 'hizli') return 'hizli';
  } catch {
    /* depolama kapalı olabilir */
  }
  return 'normal';
}

function sakla(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* önemsiz */
  }
}

/** Kayıtlı sohbetin eforu (eski sohbetlerde profilden çıkarılır). */
function eforOf(profileId: ProfileId, efor: Efor | null | undefined): Efor {
  if (efor) return efor;
  if (profileId === 'hizli') return 'hizli';
  if (profileId === 'derin') return 'derin';
  if (profileId === 'yuksek') return 'yuksek';
  return 'normal';
}

/** Gönderilmeyi bekleyen ek (yükleniyor ya da yüklendi). */
interface BekleyenEk {
  key: string;
  ad: string;
  boyut: number;
  gorsel: boolean;
  /** Görselin yerel önizlemesi (nesne URL'si). */
  onizleme: string | null;
  durum: 'yukleniyor' | 'hazir' | 'hata';
  ek?: EkBilgisi;
  hata?: string;
  /** Tarayıcıdaki dönüştürme notu (ör. WebP → PNG). */
  not?: string | null;
  ac: AbortController;
}

let ekSayaci = 0;

export function ChatView({ conversationId, profiles, onConversationsChanged, notify }: Props) {
  const [title, setTitle] = useState('');
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [efor, setEfor] = useState<Efor>(lastEfor);
  const [model, setModel] = useState<string | null>(lastModel);
  const wanted = eforInfo(efor).profile;
  // Yüksek profili olmayan eski Gateway: sohbet profili + x-yonga-efor: yuksek
  const profileId: ProfileId = wanted === 'yuksek' && profiles.length > 0 && !profiles.some((p) => p.id === 'yuksek') ? 'sohbet' : wanted;
  const [streaming, setStreaming] = useState(false);
  /** Model sunucusu meşgulken Gateway kuyruğundaki bekleme nedeni (yanıt başlayınca silinir). */
  const [bekleme, setBekleme] = useState<string | null>(null);
  const [collections, setCollections] = useState<string[]>(lastSources);
  const [ekler, setEkler] = useState<BekleyenEk[]>([]);
  /** Sohbet ya da görsel üretimi. */
  const [mod, setMod] = useState<'sohbet' | 'gorsel'>('sohbet');
  const [gorselDurum, setGorselDurum] = useState<GorselUretimDurumu | null>(null);
  const [gorselBoyut, setGorselBoyut] = useState<string>(() => {
    try {
      return localStorage.getItem(GORSEL_BOYUT_KEY) ?? 'kare';
    } catch {
      return 'kare';
    }
  });
  const [istemIyilestir, setIstemIyilestir] = useState(true);

  const abortRef = useRef<AbortController | null>(null);
  /** Bu görünümün az önce oluşturduğu sohbet: rota değişince sunucudan yeniden yüklenmez. */
  const justCreatedRef = useRef<string | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const eklerRef = useRef(ekler);
  eklerRef.current = ekler;

  // Görünüm kapanırsa süren yanıtı durdur (sunucu yarım yanıtı kaydeder); gönderilmemiş ekleri bırak.
  useEffect(
    () => () => {
      abortRef.current?.abort();
      for (const e of eklerRef.current) ekBirak(e);
    },
    [],
  );

  useEffect(() => {
    let live = true;
    api
      .gorselDurum()
      .then((d) => live && setGorselDurum(d))
      .catch(() => live && setGorselDurum(null));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (conversationId && conversationId === justCreatedRef.current) {
      justCreatedRef.current = null;
      return;
    }
    abortRef.current?.abort();
    setStreaming(false);
    // Gönderilmemiş ekler önceki sohbete aitti
    if (eklerRef.current.length) {
      for (const e of eklerRef.current) ekBirak(e);
      setEkler([]);
    }
    setMod('sohbet');
    if (!conversationId) {
      setMessages([]);
      setTitle('');
      setCollections(lastSources());
      return;
    }
    let cancelled = false;
    api
      .conversation(conversationId)
      .then((c) => {
        if (cancelled) return;
        setTitle(c.title);
        setEfor(eforOf(c.profileId, c.efor));
        setCollections(c.collections ?? []);
        setMessages(
          c.messages.map((m) => ({
            key: `m${m.id}`,
            id: m.id,
            role: m.role,
            content: m.content,
            reasoning: m.reasoning ?? '',
            backend: m.backend,
            incomplete: m.incomplete,
            sources: m.sources,
            ekler: m.ekler ?? [],
            gorselIstegi: m.gorselIstegi ?? null,
          })),
        );
        stickRef.current = true;
      })
      .catch((err: Error) => {
        if (cancelled) return;
        notify(err.message, true);
        navigate({ name: 'new' }, true);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId, notify]);

  // En alttaysa yeni içerikle birlikte aşağı kaydır.
  useLayoutEffect(() => {
    const el = threadRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function chooseCollections(ids: string[]) {
    setCollections(ids);
    sakla(SOURCES_KEY, JSON.stringify(ids));
    if (conversationId) api.setConversationCollections(conversationId, ids).catch(() => {});
  }

  function chooseModel(v: string | null) {
    setModel(v);
    rememberModel(v);
  }

  function chooseEfor(e: Efor) {
    setEfor(e);
    sakla(EFOR_KEY, e);
  }

  // ------------------------------------------------------------ ekler

  function ekBirak(e: BekleyenEk) {
    e.ac.abort();
    if (e.onizleme) URL.revokeObjectURL(e.onizleme);
    if (e.ek) api.deleteEk(e.ek.id).catch(() => {});
  }

  function ekGuncelle(key: string, d: Partial<BekleyenEk>) {
    setEkler((es) => es.map((e) => (e.key === key ? { ...e, ...d } : e)));
  }

  function dosyalarEklendi(files: File[]) {
    if (mod === 'gorsel') return;
    const yer = 20 - eklerRef.current.length;
    if (yer <= 0) {
      notify('Bir mesaja en çok 20 dosya eklenebilir.', true);
      return;
    }
    if (files.length > yer) notify(`Bir mesaja en çok 20 dosya eklenebilir; ilk ${yer} dosya eklendi.`, true);
    for (const f of files.slice(0, yer)) {
      const key = `e${++ekSayaci}`;
      const gorsel = gorselMi(f);
      const yeni: BekleyenEk = {
        key,
        ad: f.name || 'yapistirilan.png',
        boyut: f.size,
        gorsel,
        onizleme: gorsel ? URL.createObjectURL(f) : null,
        durum: 'yukleniyor',
        ac: new AbortController(),
      };
      setEkler((es) => [...es, yeni]);
      void (async () => {
        try {
          const h = await ekHazirla(f.name ? f : new File([f], 'yapistirilan.png', { type: f.type }));
          const ek = await uploadEk(h.veri, h.ad, conversationId, yeni.ac.signal);
          // Kullanıcı yükleme sürerken eki kaldırdıysa sunucudaki kopyayı da sil
          if (!eklerRef.current.some((e) => e.key === key)) {
            api.deleteEk(ek.id).catch(() => {});
            return;
          }
          ekGuncelle(key, { durum: 'hazir', ek, ad: ek.ad, boyut: ek.boyut, not: h.not });
        } catch (err) {
          if (yeni.ac.signal.aborted) return;
          ekGuncelle(key, { durum: 'hata', hata: (err as Error).message });
        }
      })();
    }
  }

  function ekKaldir(key: string) {
    const e = eklerRef.current.find((x) => x.key === key);
    if (e) ekBirak(e);
    setEkler((es) => es.filter((x) => x.key !== key));
  }

  // ------------------------------------------------------------ akış

  /** Sohbet yoksa oluşturur. */
  async function sohbetHazirla(): Promise<string | null> {
    if (conversationId) return conversationId;
    try {
      const id = (await api.createConversation(profileId)).id;
      justCreatedRef.current = id;
      navigate({ name: 'chat', id });
      return id;
    } catch (err) {
      notify((err as Error).message, true);
      return null;
    }
  }

  /**
   * Kullanıcı mesajını ve boş asistan mesajını ekler (`yerine` verilirse o mesaj ve sonrası atılır), isteği çalıştırır,
   * olayları asistan mesajına yansıtır.
   */
  async function calistir(
    kullanici: Omit<UiMessage, 'key' | 'role' | 'reasoning' | 'backend' | 'incomplete'>,
    yerineKey: string | null,
    istek: (onEvent: (ev: ChatStreamEvent) => void, signal: AbortSignal) => Promise<void>,
  ) {
    const stamp = Date.now();
    const userKey = `u${stamp}`;
    const asstKey = `a${stamp}`;
    setMessages((ms) => {
      const kes = yerineKey ? ms.findIndex((m) => m.key === yerineKey) : -1;
      return [
        ...(kes >= 0 ? ms.slice(0, kes) : ms),
        { key: userKey, role: 'user', reasoning: '', backend: null, incomplete: false, ...kullanici },
        { key: asstKey, role: 'assistant', content: '', reasoning: '', backend: null, incomplete: false, streaming: true, ekler: [] },
      ];
    });
    setTitle((t) => t || kullanici.content.slice(0, 60));
    stickRef.current = true;

    const ac = new AbortController();
    abortRef.current = ac;
    setStreaming(true);

    // Parçalar birikir, ekrana kare başına en fazla bir kez yansıtılır.
    let content = '';
    let reasoning = '';
    let backend: string | null = null;
    let error: string | undefined;
    let incomplete = false;
    let sources: UiMessage['sources'] = null;
    let sourceNote: string | null = null;
    let notlar: string[] = [];
    let ilerleme: UiMessage['ilerleme'] = null;
    let asstEkler: EkBilgisi[] = [];
    let asstId: number | null = null;
    let raf = 0;
    const flush = () => {
      raf = 0;
      setMessages((ms) =>
        ms.map((m) => (m.key === asstKey ? { ...m, content, reasoning, backend, sources, sourceNote, notlar, ilerleme, ekler: asstEkler } : m)),
      );
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const kullaniciKimligi = (id: number) => setMessages((ms) => ms.map((m) => (m.key === userKey ? { ...m, id } : m)));

    try {
      await istek((ev) => {
        switch (ev.type) {
          case 'bekliyor':
            setBekleme(ev.message);
            break;
          case 'start':
            backend = ev.backend;
            kullaniciKimligi(ev.userMessageId);
            setBekleme(null);
            schedule();
            break;
          case 'sources':
            sources = ev.sources;
            sourceNote = ev.note;
            schedule();
            break;
          case 'not':
            notlar = [...notlar, ev.message];
            schedule();
            break;
          case 'reasoning':
            reasoning += ev.text;
            schedule();
            break;
          case 'delta':
            content += ev.text;
            schedule();
            break;
          case 'gorsel-ilerleme':
            ilerleme = { asama: ev.asama, mesaj: ev.mesaj, adim: ev.adim, toplam: ev.toplam };
            schedule();
            break;
          case 'gorsel':
            asstEkler = [...asstEkler, ev.ek];
            content = ev.metin;
            schedule();
            break;
          case 'error':
            error = ev.message;
            incomplete = true;
            break;
          case 'done':
            asstId = ev.messageId;
            setTitle(ev.title);
            break;
        }
      }, ac.signal);
    } catch (err) {
      if (ac.signal.aborted) incomplete = true;
      else {
        error = (err as Error).message;
        // İstek reddedildiyse (ör. görsel destekli model yok) kullanıcı mesajı yine kaydedilmiş olabilir
        const uid = err instanceof ApiError ? err.veri?.userMessageId : undefined;
        if (typeof uid === 'number') kullaniciKimligi(uid);
      }
    } finally {
      setBekleme(null);
      if (raf) cancelAnimationFrame(raf);
      setMessages((ms) =>
        ms.map((m) =>
          m.key === asstKey
            ? { ...m, id: asstId, content, reasoning, backend, sources, sourceNote, notlar, ilerleme: null, ekler: asstEkler, streaming: false, error, incomplete }
            : m,
        ),
      );
      if (abortRef.current === ac) {
        abortRef.current = null;
        setStreaming(false);
      }
      onConversationsChanged();
    }
  }

  async function mesajGonder(text: string, yerine: UiMessage | null = null): Promise<boolean> {
    if (streaming) return false;
    const bekleyen = yerine ? [] : eklerRef.current;
    if (bekleyen.some((e) => e.durum === 'yukleniyor')) return false;
    const hazir = bekleyen.filter((e) => e.durum === 'hazir' && e.ek).map((e) => e.ek!);
    if (!text && !hazir.length && !yerine) return false;
    const id = await sohbetHazirla();
    if (!id) return false;
    if (!yerine) {
      // Gönderilen ekler artık mesajın; hatalı olanlar atılır
      for (const e of bekleyen) {
        if (e.onizleme) URL.revokeObjectURL(e.onizleme);
        if (e.durum !== 'hazir') e.ac.abort();
      }
      setEkler([]);
    }
    const yerineGec = yerine?.id ?? undefined;
    const ekKimlikleri = hazir.map((e) => e.id);
    await calistir(
      { content: text, ekler: yerine ? (yerine.ekler ?? []) : hazir, gorselIstegi: null },
      yerine?.key ?? null,
      (onEvent, signal) =>
        streamMessage(id, text, profileId, collections, onEvent, signal, efor, model, {
          ...(ekKimlikleri.length ? { ekler: ekKimlikleri } : {}),
          ...(yerineGec !== undefined ? { yerineGec } : {}),
        }),
    );
    return true;
  }

  async function gorselUret(istem: string, yerine: UiMessage | null = null): Promise<boolean> {
    if (streaming) return false;
    if (!gorselDurum?.kullanilabilir) {
      notify(gorselDurum?.neden ?? 'Görsel üretimi bu sunucuda kullanılamıyor.', true);
      return false;
    }
    const id = await sohbetHazirla();
    if (!id) return false;
    const ayar = yerine?.gorselIstegi ?? { boyut: gorselBoyut, iyilestir: istemIyilestir };
    await calistir({ content: istem, ekler: [], gorselIstegi: ayar }, yerine?.key ?? null, (onEvent, signal) =>
      streamGorsel(
        id,
        { istem, ...(yerine ? {} : { boyut: gorselBoyut, iyilestir: istemIyilestir }), ...(yerine?.id ? { yerineGec: yerine.id } : {}) },
        onEvent,
        signal,
      ),
    );
    return true;
  }

  // ------------------------------------------------------------ düzenle / sil / yeniden üret

  const islemRef = useRef<Required<MesajIslemleri>>(null!);
  islemRef.current = {
    duzenle: (m, yeniMetin) => {
      if (streaming) return;
      if (m.gorselIstegi) void gorselUret(yeniMetin, m.id ? m : null);
      else if (m.id) void mesajGonder(yeniMetin, m);
      else {
        // Sunucuya kaydedilmemiş mesaj: yerel olarak çıkarıp yeniden gönder
        setMessages((ms) => ms.slice(0, ms.findIndex((x) => x.key === m.key)));
        void mesajGonder(yeniMetin);
      }
    },
    yenidenUret: (asistan) => {
      if (streaming) return;
      const i = messages.findIndex((x) => x.key === asistan.key);
      const soru = [...messages.slice(0, i)].reverse().find((x) => x.role === 'user');
      if (!soru) return;
      if (!soru.id) {
        notify('Bu soru sunucuya kaydedilmemiş; yeniden gönderin.', true);
        return;
      }
      if (soru.gorselIstegi) void gorselUret(soru.content, soru);
      else void mesajGonder(soru.content, soru);
    },
    sil: (m) => {
      if (streaming) return;
      const soru = m.role === 'user';
      if (!window.confirm(soru ? 'Bu soru ve yanıtı silinsin mi? Geri alınamaz.' : 'Bu yanıt silinsin mi? Geri alınamaz.')) return;
      const yerelSil = () =>
        setMessages((ms) => {
          const i = ms.findIndex((x) => x.key === m.key);
          if (i < 0) return ms;
          let son = i + 1;
          if (soru) while (son < ms.length && ms[son]!.role !== 'user') son++;
          return [...ms.slice(0, i), ...ms.slice(son)];
        });
      if (!m.id || !conversationId) {
        yerelSil();
        return;
      }
      api
        .deleteMessage(conversationId, m.id)
        .then(({ silinen }) => {
          const s = new Set(silinen);
          setMessages((ms) => ms.filter((x) => !(x.id && s.has(x.id))));
          onConversationsChanged();
        })
        .catch((err: Error) => notify(err.message, true));
    },
    bildir: (msg, error) => notify(msg, error),
  };
  // Message bileşeni memo'lu: işlemler nesnesi sabit kalır, çağrılar güncel kapanışa gider
  const islemler = useMemo<MesajIslemleri>(
    () => ({
      duzenle: (m, t) => islemRef.current.duzenle(m, t),
      sil: (m) => islemRef.current.sil(m),
      yenidenUret: (m) => islemRef.current.yenidenUret(m),
      bildir: (msg, e) => islemRef.current.bildir(msg, e),
    }),
    [],
  );

  // ------------------------------------------------------------ görünüm

  const current = profiles.find((p) => p.id === profileId);
  const gorselModu = mod === 'gorsel';
  const yukleniyor = ekler.some((e) => e.durum === 'yukleniyor');
  const sonAsistan = [...messages].reverse().find((m) => m.role === 'assistant')?.key;

  function gorselModunuDegistir() {
    if (gorselModu) {
      setMod('sohbet');
      return;
    }
    // Durum değişmiş olabilir (ör. yönetici modeli kurdu): yeniden sor
    api
      .gorselDurum()
      .then((d) => {
        setGorselDurum(d);
        if (d.kullanilabilir) setMod('gorsel');
        else notify(d.neden ?? 'Görsel üretimi kullanılamıyor.', true);
      })
      .catch(() => notify('Bu Gateway sürümünde görsel üretimi yok.', true));
  }

  const gorselDugmesi = (
    <button
      type="button"
      className={`btn sm mod-dugmesi${gorselModu ? ' on' : ''}`}
      aria-pressed={gorselModu}
      title={
        gorselModu
          ? 'Görsel üretimi açık: yazdığınız tarif görsele çevrilir. Kapatmak için tıklayın.'
          : gorselDurum?.kullanilabilir
            ? `Görsel oluştur (${gorselDurum.model ?? 'görsel modeli'})`
            : `Görsel oluştur — ${gorselDurum?.neden ?? 'bu sunucuda kullanılamıyor'}`
      }
      disabled={streaming}
      onClick={gorselModunuDegistir}
    >
      <IconImage /> Görsel
    </button>
  );

  const ekSeridi =
    ekler.length > 0 && !gorselModu ? (
      <div className="ek-seridi">
        {ekler.map((e) => (
          <div key={e.key} className={`ek-kutu${e.durum === 'hata' ? ' hata' : ''}`} title={[e.ad, e.hata, e.not, ...(e.ek?.uyarilar ?? [])].filter(Boolean).join('\n')}>
            {e.onizleme ? <img src={e.onizleme} alt="" /> : <IconFile />}
            <span className="ek-kutu-metin">
              <span className="ek-ad">{e.ad}</span>
              <span className="ek-bilgi">
                {e.durum === 'yukleniyor'
                  ? 'yükleniyor…'
                  : e.durum === 'hata'
                    ? e.hata
                    : [e.ek?.sayfa ? `${e.ek.sayfa} sayfa` : null, fmtBytes(e.boyut), e.not, e.ek?.uyarilar.length ? 'uyarı var' : null]
                        .filter(Boolean)
                        .join(' · ')}
              </span>
            </span>
            <button className="ek-kaldir" onClick={() => ekKaldir(e.key)} title="Kaldır" aria-label={`${e.ad} ekini kaldır`}>
              <IconX size={12} />
            </button>
          </div>
        ))}
      </div>
    ) : null;

  const composer = (
    <Composer
      controls={
        gorselModu ? (
          <>
            {gorselDugmesi}
            <select className="model-secici" aria-label="Görsel boyutu" value={gorselBoyut} disabled={streaming} onChange={(e) => {
              setGorselBoyut(e.target.value);
              sakla(GORSEL_BOYUT_KEY, e.target.value);
            }}>
              {(gorselDurum?.boyutlar ?? []).map((b) => (
                <option key={b.ad} value={b.ad}>
                  {b.etiket.includes('×') ? b.etiket : `${b.etiket} · ${b.genislik}×${b.yukseklik}`}
                </option>
              ))}
            </select>
            <label className="secim" title="Tarifiniz önce dil modeliyle ayrıntılı (İngilizce) görsel istemine çevrilir; kapalıysa tarif olduğu gibi kullanılır">
              <input type="checkbox" checked={istemIyilestir} onChange={(e) => setIstemIyilestir(e.target.checked)} /> istemi iyileştir
            </label>
          </>
        ) : (
          <>
            <div className="segmented" role="radiogroup" aria-label="Efor">
              {EFORLAR.map((e) => {
                const p = profiles.find((x) => x.id === e.profile) ?? (e.profile === 'yuksek' ? profiles.find((x) => x.id === 'sohbet') : undefined);
                const ok = p?.available === true;
                return (
                  <button
                    key={e.id}
                    role="radio"
                    aria-checked={e.id === efor}
                    className={e.id === efor ? 'on' : ''}
                    disabled={!ok && e.id !== efor}
                    title={ok ? e.title : `${e.title} — şu an kullanılabilir model sunucusu yok`}
                    onClick={() => chooseEfor(e.id)}
                  >
                    {e.label}
                  </button>
                );
              })}
            </div>
            <ModelPicker value={model} onChange={chooseModel} efor={efor} disabled={streaming} />
            <SourcePicker selected={collections} onChange={chooseCollections} />
            {gorselDugmesi}
          </>
        )
      }
      status={
        gorselModu ? (
          <span className="faint mono" style={{ fontSize: 11.5 }}>
            {streaming ? 'görsel üretiliyor' : gorselDurum?.mesgul ? 'görsel modeli meşgul: sıraya girer' : ''}
          </span>
        ) : profiles.length > 0 && !current?.available ? (
          <span className="err-text mono" style={{ fontSize: 11.5 }}>
            model sunucusu yok
          </span>
        ) : streaming && bekleme ? (
          <span className="faint mono" style={{ fontSize: 11.5 }} title={bekleme}>
            sırada · {bekleme}
          </span>
        ) : (
          efor === 'derin' && (
            <span className="faint mono" style={{ fontSize: 11.5 }}>
              derin: yanıt uzun sürebilir
            </span>
          )
        )
      }
      disabled={gorselModu ? !gorselDurum?.kullanilabilir : profiles.length > 0 && !current?.available}
      placeholder={
        gorselModu
          ? 'Oluşturulacak görseli tarif edin (Türkçe yazabilirsiniz): konu, ortam, ışık, üslup…'
          : 'Soru sorun, kod yapıştırın, dosya ya da görsel ekleyin…'
      }
      hint={
        gorselModu
          ? 'Enter üret · görsel üretimi sırasında dil modeli kısa süre boşaltılabilir'
          : 'Enter gönder · Shift+Enter yeni satır · dosyayı sürükleyip bırakabilir ya da yapıştırabilirsiniz · yanıtlar kontrol edilmeden üretime alınmamalıdır'
      }
      streaming={streaming}
      onSend={(t) => (gorselModu ? gorselUret(t) : mesajGonder(t))}
      onStop={() => abortRef.current?.abort()}
      autoFocus
      onFiles={gorselModu ? undefined : dosyalarEklendi}
      ekler={ekSeridi}
      bosGonderilebilir={!gorselModu && ekler.some((e) => e.durum === 'hazir')}
      bekletme={!gorselModu && yukleniyor ? 'ekler yükleniyor…' : null}
    />
  );

  if (!conversationId && messages.length === 0) {
    return (
      <>
        <div className="topbar">
          <span className="topbar-title faint">Yeni sohbet</span>
        </div>
        <div className="empty">
          <div className="empty-inner">
            <h1>Ne üzerinde çalışıyoruz?</h1>
            <p className="muted">Gömülü C/C++ kodu, sürücüler, RTOS, yazılım mimarisi ve teknik dokümantasyon. Belge, kod dosyası ya da görsel ekleyebilirsiniz.</p>
            {composer}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="topbar">
        <span className="topbar-title">{title || 'Sohbet'}</span>
        <span className="grow" />
        <span className="badge" title={eforInfo(efor).title}>
          efor: {eforInfo(efor).label.toLocaleLowerCase('tr')}
        </span>
      </div>
      <div
        className="thread"
        ref={threadRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        <div className="thread-col">
          {messages.map((m) => (
            <Message key={m.key} m={m} islemler={islemler} mesgul={streaming} son={m.key === sonAsistan} />
          ))}
        </div>
      </div>
      {composer}
    </>
  );
}
