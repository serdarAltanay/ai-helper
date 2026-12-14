# P3 — Ajan: efor, dayanıklı model çağrısı, --json, uzun işler, inceleme

Kullanım sınırı nedeniyle oturum yarıda kesildi. Bu dosya hem belge taslağı hem devir notudur.

## Yapılanlar

- `packages/core/src/model.ts` baştan yazıldı: fetch yerine `node:http`/`node:https` (300 sn'lik varsayılanlar yok).
  "İlk yanıt" (istekten ilk veri parçasına) ve "durma" (parçalar arası) zaman aşımları, 0 = sınırsız.
  Ağ hatası, 408/425/429/5xx, akış içi hata ve akış ortasında kopma (finish_reason ya da [DONE] gelmeden kapanma)
  artan beklemeyle (2,4,8… sn, en çok 60 sn, Retry-After dikkate alınır) yeniden denenir. Pencere ilk hatadan
  itibaren ölçülür. Tüketiciye `{type:'retry', partial}` parçası gider. `completeChat` artık `{content, usage}` döner.
  `profileMeta(server)` → `GET /v1/models` (`context_length`, `available`), 5 dk önbellek; `usableContext()` %10 pay.
- `packages/core/src/effort.ts`: `effortRoute` (hizli→hizli profili; normal→ajan; yuksek→ajan + `x-yonga-efor: yuksek`;
  derin→derin profili) ve efora göre varsayılanlar (maksAdim 40/80/150/300; ilk yanıt 360/1920/2400/7200 sn;
  durma 180/660/900/2100 sn; Gateway profil zaman aşımlarından biraz uzun).
- `packages/core/src/session.ts`: oturum eforu (`effort` olayı, `setEffort`), `modelPlan()`, her tur başında gerçek
  bağlam (`baglamSiniri` verilmediyse Gateway'den), `model_retry` olayı (kısmi çıktı atılır, günlüğe yazılır),
  `finish_reason: length` (yarım argümanlı araç çalıştırılmaz, geçmişe `{}` yazılır; metin kesildiyse `steer`
  olayıyla en çok 3 kez devam istenir), gözetimsiz kip (`unattended`: onay gereken işlem sorulmadan reddedilir,
  neden modele bildirilir), tur özetine `steps`, `tokens`, `stepLimit`, `retries`, `effort`.
- `prompt.ts`: arka plan işi bölümü ve gömülü C/C++ inceleme istemi (`REVIEW_SECTION`).
- `review-tool.ts`: `report_finding` aracı (yalnızca `review` yeteneğinde), `normalizeFinding`.
- `packages/protocol/src/agent.ts`: `AgentEffort`, `effort`/`model_retry`/`steer` olayları, `TurnSummary` ek alanları,
  `JobStatus`, `JobState` (durum.json biçimi).
- `apps/agent/src/home.ts`: config `efor`, `hizliProfili`, `derinProfili`, `baglamSiniri`/`maksAdim`/`modelIlkYanitSn`/
  `modelDurmaSn` ("otomatik" ya da sayı), `yenidenDenemeSn` (120), `isYenidenDenemeSn` (1800), `isSuresi` ("12sa").
  Eski sürümlerin otomatik yazdığı `baglamSiniri: 131072` ve `maksAdim: 80` "otomatik" sayılır.

## Tamamlananlar ve doğrulama (son durum)

Aşağıdakilerin hepsi yapıldı: `--efor`, `--json`, `/efor`, `yonga is baslat|devam|liste|durum|izle|durdur`,
`yonga incele [yol…|--diff] [--json] [--profil]`, yerel arayüzde efor seçici ve arka plan işleri listesi.

- **--json sözleşmesi (P4):** satır başına bir AgentEvent (delta/reasoning hariç); son satır
  `{"tur":"ozet","basari","adim","token":{"istem","uretim"},"sureMs","degisenDosyalar","oturum","hata"?}`.
  Adım sınırında `basari=false` + `hata`, çıkış 0; model hatası çıkış 1; kullanım hatası (geçersiz `--efor`/`--mod`,
  klasör sorunu) da özet satırıyla biter, çıkış 2.
- **İş durumları:** basliyor, calisiyor, bitti, suresi-doldu, durduruldu, hata, kesildi. Dosyalar
  `<proje>/.yonga/isler/<id>/{durum.json,gunluk.txt,rapor.md,surec.log}`. Token sayacı tur bitince güncellenir
  (kesilen turda 0 görünebilir).
- **incele --json:** `{"tur":"inceleme","basari","bulgular":[{dosya,satir,onem,tur,aciklama,oneri?}],"ozet","oturum","profil","sureMs","token","hata"?}`.
- **Testler:** `packages/core/test/model.test.ts` (kopma, 503 toparlanma, finish_reason length, yavaş akış, efor eşlemesi,
  gözetimsiz kip) ve `apps/agent/test/yonga.test.ts` (--json biçimi ve çıkış kodları, iş durum dosyası, çökme → kesildi →
  devam, durdur, incele). Typecheck temiz; core ve agent testleri geçiyor. P1 kurulum testlerinden biri (denetleyici)
  paralel yük altında bir kez düştü, tek başına geçti; P3 ile ilgisi yok.
- **Elle deneme (2026-12-06):** varsayılan dev portları dolu olduğundan ayrı portlarda (sahte model 18790, ayrı veri
  klasörlü Gateway 18780, `yonga ui` 18781) denendi: `yonga "…" --json --mod otomatik` (gerçek bağlam 32768 → 29491
  kullanıldı), `is baslat/izle/liste/durum`, süreç öldürülünce `kesildi` → `is devam` ile bitti, `is durdur` ~4 sn,
  `incele` ve `incele --json --profil derin`. Tarayıcıda efor seçici, arka plan işi kutusu ve süre seçimi, iş listesi,
  rapor görüldü; arayüzden başlatılan iş bitti.
- **Son düzeltmeler:** `YONGA_WEB_DIST` '/' ile verilince statik dosyalar yerine index.html dönüyordu (yol artık
  `path.resolve` ile normalleşiyor); ajan giriş ekranı uzayınca tüm sayfa kayıyordu (artık yalnız içerik kayar);
  rapor tablosu başlığı ve geri alma komutu (`yonga geri-al 1 --oturum <id>`) düzeltildi.
- **Not:** sahte model `report_finding` çağırmadığından elle denemede inceleme 0 bulgu verir; bulgu toplama testlerle sınandı.
