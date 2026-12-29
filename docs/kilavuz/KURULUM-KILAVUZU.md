# Yonga Kurulum Kılavuzu

Bu kılavuz Yonga'yı kuracak ve ayakta tutacak kişi içindir. Ekip yöneticisi ya da bilgi işlem sorumlusu olabilirsiniz.
Yazılım geliştirme bilgisi gerekmez. Komutları olduğu gibi kopyalayıp yapıştırmanız yeterlidir.

Yonga'yı kurduktan sonra nasıl kullanılacağı [Kullanım Kılavuzu](KULLANIM-KILAVUZU.md)'nda anlatılır. Her
seçeneğin teknik ayrıntısı ise [KURULUM.md](../KURULUM.md)'dedir.

> **Komut istemi** dendiğinde: Başlat menüsüne `cmd` yazıp Enter'a basın. **Yönetici olarak açılmış komut istemi**
> dendiğinde: Başlat menüsüne `cmd` yazın, çıkan "Komut İstemi"ne sağ tıklayıp **Yönetici olarak çalıştır**'ı seçin ve
> Windows onay penceresinde **Evet** deyin. Komutları kopyalayıp komut istemine yapıştırabilirsiniz (sağ tık ya da
> Ctrl+V).

## İçindekiler

1. [Yonga nasıl çalışır?](#1-yonga-nasıl-çalışır)
2. [Hangi kurulumu seçmeliyim?](#2-hangi-kurulumu-seçmeliyim)
3. [Gereksinimler](#3-gereksinimler)
4. [Kurulum dosyalarını ve modelleri hazırlama](#4-kurulum-dosyalarını-ve-modelleri-hazırlama)
5. [Kurulum A: Tek bilgisayar](#5-kurulum-a-tek-bilgisayar)
6. [Kurulum B: Sunucu](#6-kurulum-b-sunucu)
7. [Kurulum C: Geliştirici bilgisayarı](#7-kurulum-c-geliştirici-bilgisayarı)
8. [Kurulumdan sonraki ilk ayarlar](#8-kurulumdan-sonraki-ilk-ayarlar)
9. [Günlük işletim: başlatma, durdurma, izleme](#9-günlük-işletim-başlatma-durdurma-izleme)
10. [Model ekleme ve değiştirme](#10-model-ekleme-ve-değiştirme)
11. [Güncelleme ve geri alma](#11-güncelleme-ve-geri-alma)
12. [Yedekleme ve geri yükleme](#12-yedekleme-ve-geri-yükleme)
13. [Kaldırma](#13-kaldırma)
14. [Sorun giderme](#14-sorun-giderme)
15. [Ekler: komutlar, portlar, klasörler](#15-ekler-komutlar-portlar-klasörler)

---

## 1. Yonga nasıl çalışır?

Yonga, gömülü yazılım ekipleri için **internetsiz çalışan** bir yapay zekâ asistanıdır. Yapay zekâ modelleri sizin
bilgisayarınızda çalışır. Hiçbir veri dışarı gönderilmez, hiçbir şey internetten indirilmez.

İki parçadan oluşur:

| Parça | Ne yapar | Nerede çalışır |
|-------|----------|----------------|
| **Sunucu** | Yapay zekâ modellerini çalıştırır. Sohbet ve belge kütüphanesini barındırır. Web arayüzünü sunar. | Güçlü ekran kartı (GPU) olan bir bilgisayar |
| **Geliştirici bilgisayarı** | Kodlama ajanı burada çalışır. Ajan proje dosyalarınızı okur, düzenler, derler. Ama düşünmek için sunucudaki modeli kullanır. | Her geliştiricinin kendi bilgisayarı |

```
  Geliştirici bilgisayarları                     Sunucu (GPU'lu)
 ┌──────────────────────────┐                 ┌──────────────────────────────┐
 │ Tarayıcı: sohbet, belge  │ ───── ağ ─────► │ Yonga sunucu programı :8780  │
 │ "yonga" kodlama ajanı    │                 │   ├ yapay zekâ modelleri     │
 │   (proje dosyaları burada│                 │   ├ belge kütüphanesi        │
 │    kalır)                │                 │   └ sohbet geçmişi, yedekler │
 └──────────────────────────┘                 └──────────────────────────────┘
```

Proje dosyalarınız **geliştirici bilgisayarında kalır**. Sunucuya yalnızca ajanın o an modele gösterdiği parçalar
gider. Sunucu bunları saklamaz. Sohbet geçmişi ise sunucuda tutulur.

Sunucunun kendi adı "Gateway"dir. Ekranda ve komutlarda bu adı görürseniz sunucu programını kastettiğini bilin.

## 2. Hangi kurulumu seçmeliyim?

Kurulumdan önce iki şeye karar verirsiniz: Yonga **kaç bilgisayarda** çalışacak ve **modeller nasıl gelecek**.

### 2.1 Kaç bilgisayar?

| Durum | Seçim | Bölüm |
|-------|-------|-------|
| Tek kişi kullanacak ya da denemek istiyorsunuz | **Tek bilgisayar.** Sunucu ve ajan aynı bilgisayarda. | [§5](#5-kurulum-a-tek-bilgisayar) |
| Bir ekip kullanacak | Bir bilgisayara **Sunucu**, diğerlerine **Geliştirici bilgisayarı** | [§6](#6-kurulum-b-sunucu), [§7](#7-kurulum-c-geliştirici-bilgisayarı) |
| Biri yalnızca sohbet ve belge araması kullanacak | Kurulum gerekmez. Tarayıcıdan sunucunun adresini açması yeter. | [Kullanım Kılavuzu](KULLANIM-KILAVUZU.md) |

> Kodlama ajanı (dosya düzenleyen, derleyen yardımcı) yalnızca Yonga kurulu bilgisayarda çalışır. Çünkü proje
> dosyalarına erişmesi gerekir. Sohbet, belge araması ve görsel üretimi için tarayıcı yeterlidir.

### 2.2 Modeller nasıl gelecek?

Yapay zekâ modelleri `.gguf` uzantılı büyük dosyalardır. Katmana göre toplam 15–160 GB tutarlar. Belge araması için
iki küçük model (embedding ve rerank, toplam 1.3 GB) Git deposuyla gelir. Büyük modeller depoda yoktur: internetli bir
bilgisayarda depodaki `modelleri-indir.bat` ile indirilir ve kurulacak bilgisayara diskle götürülür
([§4.2](#42-büyük-modelleri-indirme)).

Modeller Yonga'ya iki yoldan verilir. Her yol, deponun ayrı bir **dalındadır**. Dal, deponun bir çeşididir ve
indirirken seçilir ([§4.1](#41-depoyu-alma-ve-dal-seçimi)).

| | **Yol A: Model paketiyle** | **Yol B: Hazır model dosyalarıyla** |
|--|--|--|
| Depo dalı | `modeller-paketle` (`main` ile aynı) | `modeller-elle` |
| Nasıl çalışır | `kur.bat`, model dosyalarından imzalı bir **model paketi** üretir. Paket, teslim diskinde uygulamanın yanında durur. Sihirbaz onu kendisi bulur. | Paket üretilmez. Sihirbaza model klasörünün yolunu verirsiniz. Sihirbaz tanıdığı dosyaları kurulum klasörüne kopyalar ya da taşır. |
| Ne zaman seçilir | Aynı modelleri birden çok bilgisayara kuracaksınız ya da her şeyi tek bir teslim diskinde saklamak istiyorsunuz. | Model dosyaları zaten kurulacak bilgisayarda ya da bir USB diskte duruyor. |
| Disk | Kurulumda modeller paketten kopyalanır. Paket de teslim diskinde kalır. | Taşımayı seçerseniz ek yer gerekmez. |
| Denetim | Bütün dosyalar imzalı paketle doğrulanır. | Dosyalar adından ve boyutundan tanınır. Kopyalanan dosyalar ayrıca doğrulanır. |
| Ayrıntı | [§4.3](#43-yol-a-model-paketiyle-modeller-paketle-dalı) | [§4.4](#44-yol-b-hazır-model-dosyalarıyla-modeller-elle-dalı) |

Kurulduktan sonra Yonga iki yolda da aynı çalışır. Fark yalnızca modellerin kuruluma nasıl girdiğidir. Modelleriniz
henüz yoksa iki dalda da **modelsiz** kurup modelleri sonra ekleyebilirsiniz ([§4.5](#45-modelsiz-kurulum)).

### 2.3 Hangi bölümleri okuyacağım?

| Kurulum | Bölümler, sırasıyla |
|---------|--------------------|
| Tek bilgisayar, model paketiyle | [§4.1](#41-depoyu-alma-ve-dal-seçimi) → [§4.3](#43-yol-a-model-paketiyle-modeller-paketle-dalı) → [§5](#5-kurulum-a-tek-bilgisayar) |
| Tek bilgisayar, hazır model dosyalarıyla | [§4.1](#41-depoyu-alma-ve-dal-seçimi) → [§4.4](#44-yol-b-hazır-model-dosyalarıyla-modeller-elle-dalı) → [§5](#5-kurulum-a-tek-bilgisayar) |
| Ayrı sunucu, model paketiyle | [§4.1](#41-depoyu-alma-ve-dal-seçimi) → [§4.3](#43-yol-a-model-paketiyle-modeller-paketle-dalı) → [§6](#6-kurulum-b-sunucu) → [§7](#7-kurulum-c-geliştirici-bilgisayarı) |
| Ayrı sunucu, hazır model dosyalarıyla | [§4.1](#41-depoyu-alma-ve-dal-seçimi) → [§4.4](#44-yol-b-hazır-model-dosyalarıyla-modeller-elle-dalı) → [§6](#6-kurulum-b-sunucu) → [§7](#7-kurulum-c-geliştirici-bilgisayarı) |
| Sunucu kurulu, yeni bir geliştirici bilgisayarı ekleniyor | [§7](#7-kurulum-c-geliştirici-bilgisayarı) |
| Modeller henüz indirilmedi | Önce internetli bir bilgisayarda [§4.2](#42-büyük-modelleri-indirme), sonra yukarıdaki satırlardan biri |
| Modelsiz başlayıp modelleri sonra eklemek | [§4.5](#45-modelsiz-kurulum) → [§10](#10-model-ekleme-ve-değiştirme) |

## 3. Gereksinimler

### 3.1 Bütün bilgisayarlarda

- Windows 10 ya da Windows 11, 64 bit.
- İnternet **gerekmez**. Kurulum dosyaları her şeyi içerir: Node.js, model motoru, Visual C++ bileşenleri ve
  geliştirme araçları.

### 3.2 Sunucu (ya da tek bilgisayar)

- **NVIDIA ekran kartı.** Modelin hızı ve büyüklüğü, ekran kartının belleğine (VRAM) bağlıdır. Kurulum ekran kartını
  kendisi tanır ve uygun **model katmanını** önerir.
- **Yönetici hakkı.** Sunucunun bilgisayar açılınca kendiliğinden başlaması için gerekir. Yönetici hakkı yoksa da
  kurulur. Ama o zaman sunucuyu her seferinde elle açarsınız ([§5.3](#53-yönetici-hakkı-olmadan-kurulum)).
- **Disk.** Uygulama yaklaşık 3 GB yer tutar. Modeller katmana göre değişir:

| Katman | Ekran kartı belleği | RAM | Modeller için disk (görsel üretimi dahil) | Örnek |
|--------|--------------------|-----|------------------------------------------|-------|
| K0 | 8 GB | 16 GB | yaklaşık 15 GB | dizüstü RTX 4060 |
| K1 | 16 GB | 64 GB | yaklaşık 85 GB | RTX 4080, RTX 4000 SFF |
| **K1.5** | **20 GB** | **32 GB** (en güçlü efor için 48 GB+) | **yaklaşık 102 GB** | **RTX 4000 Ada (hedef PC)** |
| K2 | 24 GB | 64–96 GB | yaklaşık 85 GB | RTX 3090, RTX 4090 |
| K3 | 32 GB | 128 GB | yaklaşık 110 GB | RTX 5090 |
| K4 | 96 GB | 256 GB | yaklaşık 160 GB | RTX PRO 6000 |

Katman ne kadar büyükse model o kadar güçlüdür, ama kurulum o kadar çok yer tutar. Kurulum, yer yetmezse modelleri
başka bir diske koymayı önerir.

### 3.3 Geliştirici bilgisayarı

- Ekran kartı **gerekmez**. Modeller sunucuda çalışır.
- Yönetici hakkı **gerekmez**.
- Yaklaşık 1.5 GB disk. Bunun 1 GB'ı derleme ve analiz araçlarıdır (clang, cmake, cppcheck, QEMU…).
- Sunucuya ağ üzerinden erişim. Sunucu bu bilgisayarın IP adresine izin vermiş olmalıdır ([§8.2](#82-kimler-bağlanabilir-erişim-listesi)).

## 4. Kurulum dosyalarını ve modelleri hazırlama

Kurulum, Git deposundaki `kur.bat` ile başlar. `kur.bat`, depodan **teslim diski** denen bir kurulum klasörü hazırlar
ve aynı bilgisayarda kurulumu başlatır. Başka bilgisayarlar bu teslim diskinden, depo olmadan kurulur
([§4.6](#46-teslim-diski-başka-bilgisayarlara-götürme)). Hepsi internetsiz çalışır. İnternet yalnızca depoyu ve büyük
modelleri indirmek için gerekir; bu iş internetli başka bir bilgisayarda yapılır.

### 4.1 Depoyu alma ve dal seçimi

> **Sunucu ve geliştirici bilgisayarları ayrıysa** her birinin kendi dalı vardır: `server` yalnızca sunucuyu,
> `client` yalnızca geliştirici bilgisayarını kurar ve yalnızca onun bağımlılıklarını taşır. İndirme, kurulum ve
> güncelleme adımları: [Ayrı Sunucu ve Geliştirici Bilgisayarı](SUNUCU-ISTEMCI-DALLARI.md).

Depo, kurulum için gereken her şeyi içerir: Node.js, model motoru, Visual C++ bileşeni, derleme ve analiz araçları ve
belge araması için iki küçük model. Tek eksiği büyük modellerdir ([§4.2](#42-büyük-modelleri-indirme)).

Depoyu internetli bir bilgisayarda indirin ve internetsiz bilgisayara USB diskle taşıyın. İndirme yaklaşık 2.5 GB'tır;
depo diskte yaklaşık 6.5 GB, `kur.bat` çalıştıktan sonra yaklaşık 10 GB yer kaplar. **Kısa bir yol seçin**,
örneğin `C:\Yonga-Depo`. Uzun klasör yolları Windows'ta sorun çıkarır. Hangi dalı indireceğiniz, modellerin geliş
yoluna bağlıdır:

- Model paketiyle (Yol A):

  ```powershell
  git clone -b modeller-paketle https://github.com/serdarAltanay/ai-helper.git C:\Yonga-Depo
  ```

- Hazır model dosyalarıyla (Yol B):

  ```powershell
  git clone -b modeller-elle https://github.com/serdarAltanay/ai-helper.git C:\Yonga-Depo
  ```

Depo zaten indirildiyse dalı internetli bilgisayarda değiştirebilirsiniz: `C:\Yonga-Depo` klasöründe
`git checkout modeller-elle` ya da `git checkout modeller-paketle`. Hangi dalda olduğunuzu `git branch --show-current`
gösterir. Git kurulu olmayan bilgisayarda şöyle anlaşılır: `C:\Yonga-Depo\packages\kurulum\src\model-yerlestir.ts`
dosyası varsa depo `modeller-elle` dalıdır, yoksa model paketi dalıdır.

### 4.2 Büyük modelleri indirme

Büyük modeller, Yonga'nın kurulacağı bilgisayarda değil, **internetli bir bilgisayarda** indirilir. Depodaki
`modelleri-indir.bat` bunu tek komutla yapar. Seçtiğiniz katmanın bütün model dosyalarını Hugging Face'ten indirir.
Her dosyanın boyutunu ve SHA-256 özetini depodaki model listesinde (katalogda) yazan değerle karşılaştırır. Yarım ya
da bozuk inen bir dosya kuruluma giremez. İndirme adresleri dosyaların belirli bir sürümüne sabitlenmiştir:
Hugging Face'teki depo sonradan değişse de aynı dosyalar iner.

1. Depoyu internetli bilgisayara indirin ([§4.1](#41-depoyu-alma-ve-dal-seçimi)). Dal fark etmez. Bu bilgisayar da
   Windows olmalıdır.
2. Katmanı seçin. Katman, modellerin **kurulacağı** bilgisayarın ekran kartına göre seçilir; indirmeyi yapan
   bilgisayara göre değil ([§3.2](#32-sunucu-ya-da-tek-bilgisayar)'deki tablo).
3. Modellerin ineceği diski seçin, örneğin bir USB disk. Diskte katmanın toplamı kadar boş yer olmalıdır. Yer
   yetmezse program indirmeye başlamadan söyler.
4. Komut istemini açın ve çalıştırın:

   ```powershell
   C:\Yonga-Depo\modelleri-indir.bat --katman K1.5 --hedef E:\modeller
   ```

Program önce indirilecek dosyaları listeler ve onay ister. Boş bir diske K1.5 indirirken liste şöyledir:

```
Katman K1.5: 20 GB GPU (RTX 4000 Ada), 32 GB+ RAM (yüksek efor Qwen4 için 48 GB+)
Klasör: E:\modeller
  Qwen3.6-35B-A3B-UD-Q4_K_M.gguf                22.1 GB  Qwen3.6-35B-A3B UD-Q4_K_M · indirilecek
  mmproj-F16.gguf                               0.90 GB  Qwen3.6-35B-A3B UD-Q4_K_M · indirilecek
  Qwen3.5-9B-Q4_K_M.gguf                        5.68 GB  Qwen3.5-9B Q4_K_M · indirilecek
  …
  Qwen3-Embedding-0.6B-Q8_0.gguf                0.64 GB  Qwen3-Embedding-0.6B Q8_0 · depoda (parçalardan birleştirilecek)
  qwen3-reranker-0.6b-q8_0.gguf                 0.64 GB  Qwen3-Reranker-0.6B Q8_0 · depoda (parçalardan birleştirilecek)
  …
Toplam 101.7 GB; indirilecek 100.4 GB (11 dosya).

İndirme başlasın mı? Yarıda keserseniz yeniden çalıştırınca kaldığı yerden sürer. (E/h) [E]:
```

Satırın sonundaki durumlar:

| Durum | Anlamı |
|-------|--------|
| `var` | Dosya klasörde zaten var ve boyutu doğru. İndirilmez. |
| `depoda (parçalardan birleştirilecek)` | Küçük model depoyla geldi. İndirilmez; depodan birleştirilip klasöre konur. |
| `yarım: … inmiş, kaldığı yerden sürecek` | Önceki indirme yarıda kalmış. Kaldığı yerden sürer. |
| `indirilecek` | Dosya indirilecek. `(yerindeki dosyanın boyutu yanlış)` ekiyse klasördeki dosya yarım ya da başka bir dosyadır; yerine doğrusu iner. |
| `indirme adresi yok` | Bu dosyanın indirilebilecek resmî bir sürümü yok (aşağıda). |

İndirme sırasında her dosyanın ilerlemesi, hızı ve kalan süresi görünür. 100 Mbit/sn bağlantıda K1.5 2–3 saat sürer.
Bitince program sonraki adımı yazar:

```
K1.5 katmanının bütün model dosyaları hazır: E:\modeller
Sonraki adım (internet gerekmez):
  kur.bat --katman K1.5 --model-yolu "E:\modeller"
```

Diski kurulacak bilgisayara takın ve kurulumu bu komutla başlatın: `C:\Yonga-Depo\kur.bat --katman K1.5 --model-yolu E:\modeller`
(Yol A: [§4.3](#43-yol-a-model-paketiyle-modeller-paketle-dalı), Yol B:
[§4.4](#44-yol-b-hazır-model-dosyalarıyla-modeller-elle-dalı)). Disk o bilgisayarda başka bir harf alırsa komutta onu
yazın. Klasörde katmanın bütün dosyaları vardır, küçük modeller de dahil.

- **Yarıda kalırsa** (internet koptu, bilgisayar kapandı, pencereyi kapattınız) aynı komutu yeniden çalıştırın. İnmiş
  dosyalar atlanır, yarım dosya kaldığı yerden sürer. Kısa kopmalarda program kendisi bekleyip yeniden dener.
- **`--katman` vermezseniz** program katmanları toplam boyutlarıyla listeler ve hangisini istediğinizi sorar.
- **`--hedef` vermezseniz** dosyalar deponun `modeller\` klasörüne iner. Dosyaya çift tıklamak da böyle çalışır. O
  zaman depo klasörünü bütünüyle kurulacak bilgisayara götürün. `kur.bat` bu klasörü kendiliğinden kullanır;
  `--model-yolu` gerekmez.
- **Görsel üretimi** istemiyorsanız `--gorsel-yok` ekleyin. Görsel üretiminin üç dosyası (6.7 GB) inmez.
- **Bir modeli atlamak için** `--atla <kimlik>` ekleyin; birden çok kimliği virgülle ayırın. Kimlik, modelin hedef
  klasördeki klasör adıdır (ör. `qwen3.6-35b-a3b-q4km`). Elinizde zaten olan bir modeli ya da hedef bilgisayarda
  kullanılmayacak bir modeli böyle atlarsınız. Örneğin ana model elle başka bir modele verildiyse
  ([§10.3](#103-hazır-model-dosyalarıyla-çalışma-modeller-elle-dalı)), katmanın kendi ana modeli gerekmez.
- **Yalnızca listelemek için** `--dene` ekleyin. Hiçbir şey inmez. Elinizdeki bir model klasöründe neyin eksik
  olduğunu böyle görürsünüz.
- **Elinizdeki dosyaları denetlemek için** `--dogrula` ekleyin. Klasörde duran dosyaların SHA-256 özeti yeniden
  hesaplanır; büyük dosyalarda birkaç dakika sürer. Bozuk çıkan dosya `.bozuk` adıyla kenara alınır ve yeniden
  indirilir.
- **Vekil sunucu (proxy):** Kurumunuzda internete vekil sunucu üzerinden çıkılıyorsa, aynı komut isteminde önce onun
  adresini verin, sonra programı çalıştırın:

  ```
  set HTTPS_PROXY=http://vekil.kurum.local:8080
  ```

  PowerShell kullanıyorsanız: `$env:HTTPS_PROXY = "http://vekil.kurum.local:8080"`.

**İndirme adresi olmayan model.** K4 katmanındaki Qwen3-Reranker-4B'nin resmî bir GGUF dosyası yoktur. Program bunu
`UYARI: … için indirme adresi yok` diye yazar ve öbür dosyaları indirir. Kurulum bu dosya olmadan da sürer; model
paketi üretilirken eksik model bir `UYARI:` satırında görünür. Dosyayı kendiniz edinirseniz programın yazdığı klasöre
koyun.

### 4.3 Yol A: Model paketiyle (`modeller-paketle` dalı)

1. Büyük model dosyalarını (`.gguf`) bir klasöre koyun, örneğin `D:\modeller`. `modelleri-indir.bat`'ın indirdiği
   klasör olduğu gibi kullanılır. Alt klasörler olabilir. Dosyaları deponun `modeller\` klasörüne de koyabilirsiniz
   (`C:\Yonga-Depo\modeller\`); o zaman yol vermeniz gerekmez. Küçük modelleri (embedding, rerank) getirmeniz
   gerekmez, depoyla gelirler.
2. Komut istemini açın ve çalıştırın:

   ```powershell
   C:\Yonga-Depo\kur.bat --model-yolu D:\modeller
   ```

`kur.bat` sırasıyla şunları yapar:

1. Depodaki büyük dosyaları birleştirir ve bozuk olmadıklarını denetler.
2. Gerekli program kitaplıklarını depodan kurar. İnternet kullanılmaz.
3. Depoyla gelen küçük modelleri birleştirir ve bozuk olmadıklarını denetler.
4. Kurulum paketlerini `C:\Yonga-Depo\dist\teslim\` klasörüne, yani teslim diskine hazırlar.
5. **Model paketini** üretir, örneğin `dist\teslim\yonga-modeller-K0-2026.12.21`. Katman, bu bilgisayarın ekran
   kartına göre seçilir. Klasörde katmanın bazı modelleri yoksa paket eldekilerle üretilir ve eksikler şöyle yazılır:

   ```
   UYARI: derin modeli kaynakta yok, pakete girmeyecek: Qwen3.6-27B Q4_K_M (…)
   ```

   Yonga o modelin işini eldeki modellerle yapar. Eksik model sonradan eklenebilir.
6. Kurulum sihirbazını açar. Sihirbaz model paketini kendisi bulur. Sonrası [§5](#5-kurulum-a-tek-bilgisayar) ya da
   [§6](#6-kurulum-b-sunucu)'daki gibidir.

`--model-yolu` vermediyseniz ve deponun `modeller\` klasöründe küçük modellerden başka model yoksa `kur.bat` sorar:

```
Deponun modeller\ klasöründe yalnızca küçük modeller (embedding, rerank) var.
Sohbet modelleri internetli bir bilgisayarda modelleri-indir.bat ile indirilebilir.
Diğer model dosyaları (GGUF) hangi klasörde? Klasör yolu (birden çoksa ; ile); yoksa boş bırakın, sonradan da eklenebilir:
```

Klasörün yolunu yazın ya da yalnızca küçük modellerle kurmak için Enter'a basın ([§4.5](#45-modelsiz-kurulum)).

Boyutu beklenenden farklı bir dosya (yarım kopyalanmış ya da yanlış dosya) varsa `kur.bat` dosyanın adını yazıp
durur. Dosyayı yeniden kopyalayın ve `kur.bat`'ı yeniden çalıştırın.

**Paketi başka bir bilgisayar için hazırlıyorsanız** (örneğin dizüstünde hazırlayıp sunucuya götüreceksiniz) katman bu
bilgisayara göre değil, kurulacak bilgisayara göre seçilmelidir. Katmanı [§3.2](#32-sunucu-ya-da-tek-bilgisayar)'deki
tablodan kendiniz verin ve yalnızca paket üretin:

```powershell
C:\Yonga-Depo\kur.bat --yalniz-paket --model-yolu D:\modeller --katman K1.5
```

Sonra `dist\teslim\` klasörünü o bilgisayara götürün ve kurulumu orada `kur.cmd` ile başlatın
([§4.6](#46-teslim-diski-başka-bilgisayarlara-götürme)).

### 4.4 Yol B: Hazır model dosyalarıyla (`modeller-elle` dalı)

1. Büyük model dosyalarını (`.gguf`) kurulacak bilgisayara getirin, örneğin `D:\modeller`. `modelleri-indir.bat`'ın
   indirdiği klasör olduğu gibi kullanılır. Alt klasörler olabilir. Bütün modellerin olması gerekmez. Küçük modeller
   (embedding, rerank) depoyla gelir.
2. Komut istemini açın ve çalıştırın:

   ```powershell
   C:\Yonga-Depo\kur.bat --model-yolu D:\modeller
   ```

`kur.bat` teslim diskini [§4.3](#43-yol-a-model-paketiyle-modeller-paketle-dalı)'teki 1–4. adımlarla hazırlar, ama
model paketi **üretmez**. Model klasörünün yolunu, küçük modellerin bulunduğu `C:\Yonga-Depo\modeller` klasörüyle
birlikte kurulum sihirbazına iletir. Sihirbaz önce `… içinde model paketi yok.` yazar; bu dalda bu normaldir. Sonra klasördeki modelleri tanır ve ne yapacağını gösterir. 8 GB ekran kartlı bir
bilgisayardan örnek:

```
Hazır model dosyaları:
  Katman K0 — 8 GB GPU, 16 GB RAM (geliştirici dizüstü); model klasörü C:\Yonga\modeller
    Qwen3-Embedding-0.6B Q8_0  0.6 GB  → embedding
    Qwen3-Reranker-0.6B Q8_0  0.6 GB  → rerank
    Qwen3.5-9B Q4_K_M  6.6 GB  → ana
    Z-Image Turbo (Q4_K)  6.7 GB  → görsel üretimi
    Qwen4-35B-A3B UD-Q4_K_M  36.1 GB  bu katmanda kullanılmıyor, alınmayacak (rol vermek için --model <rol>=<dosya>)
Dosyalar kopyalansın mı, taşınsın mı? (k: kopyala · t: taşı, aynı diskte anında; kaynak klasörden çıkar) [k]:
```

Listeyi şöyle okuyun:

| Satırda | Anlamı |
|---------|--------|
| `→ ana`, `→ embedding`, `→ görsel üretimi`… | Model bu işte kullanılacak ve kurulum klasörüne alınacak. |
| `bu katmanda kullanılmıyor, alınmayacak` | Model tanındı ama bu bilgisayarın katmanında yeri yok. Dosyaya dokunulmaz. |
| `Modeli olmayan roller: … — sistem eldekilerle çalışır.` | Bazı işlerin modeli klasörde yok. Yonga o işleri eldeki modellerle yapar. |
| `tanınmadı, alınmayacak` ya da `boyutu tutmuyor, alınmayacak` | Yonga'nın tanımadığı ya da yarım kopyalanmış bir dosya. Kurulum onsuz sürer. |
| `EKSİK PARÇA (…): kullanılamaz` | Birkaç parçalı bir modelin bazı parçaları eksik. Eksik parçaları da getirin. |

Son soru dosyaların ne olacağını sorar:

- **k (kopyala, varsayılan):** asıl dosyalar yerinde kalır. Kopyalar doğrulanır. Diskte modeller kadar ek yer gerekir.
- **t (taşı):** dosyalar kurulumun model klasörüne taşınır ve `D:\modeller`'den çıkar. Aynı diskte anında biter ve
  ek yer istemez. Başka bir diske taşırken dosya önce kopyalanıp doğrulanır, sonra kaynaktan silinir.

Sihirbazın özetinde `Hazır modeller: … kopyalanacak → C:\Yonga\modeller` gibi bir satır görünür.

`--model-yolu` vermediyseniz `kur.bat` klasörü sorar ([§4.3](#43-yol-a-model-paketiyle-modeller-paketle-dalı)'teki
soru; bu dalda tek tek dosya yolu da yazılabilir). Klasörün yolunu yazın ya da yalnızca küçük modellerle kurmak için
Enter'a basın.

**Sunucu ayrı bir bilgisayarsa** model dosyalarını sunucuya götürün ve yolu sunucudaki kurulumda verin. Teslim
diskinden kuruyorsanız komut istemine şunu yazın:

```powershell
E:\TESLIM\yonga-0.7.0-win32-x64\kur.cmd --model-yolu D:\modeller
```

Teslim diskinde küçük modeller yoktur; klasörde onlar da olmalıdır. `modelleri-indir.bat`'ın indirdiği klasörde
vardır. Yoksa deponun `modeller\` klasöründeki `qwen3-embedding-0.6b-q8` ve `qwen3-reranker-0.6b-q8` klasörlerini de
götürün. `--model-yolu` vermezseniz sihirbaz klasörü kendisi sorar:

```
Bu bilgisayarda hazır model dosyaları (GGUF) var mı? Klasör ya da dosya yolu (birden çoksa ; ile, yoksa -) [-]:
```

Geliştirici bilgisayarlarına model götürmeniz gerekmez.

### 4.5 Modelsiz kurulum

Büyük modeller henüz elinizde değilse iki dalda da onlarsız kurabilirsiniz. `kur.bat`'ı `--model-yolu` olmadan
çalıştırın ve model klasörü sorulunca Enter'a basın. Depoyla gelen küçük modeller (embedding, rerank) yine kurulur.
Yol A'da `kur.bat` model paketini üretirken bunu şöyle yazar:

```
  not: Hiç sohbet modeli yok: sohbet ve ajan çalışmaz (Gateway, web ve belgeler açılır). Model ekleyince modeller-kur çalıştırın.
```

Bu kurulumda web arayüzü, Yönetim, erişim listesi ve belge yükleme çalışır. Sohbet ve kodlama ajanı "model tanımlı
değil" der. Teslim diskinden hiç model olmadan kurulan bir sunucuda sihirbaz, model motorlarının başlatılmayacağını
söyleyen bir uyarı yazar ve kurulum sürer. Büyük modeller gelince:

- Yol A'da model paketini üretip `modeller-kur` ile kurun ([§10.1](#101-başka-bir-katmana-geçme)).
- Yol B'de `modeller-ekle` ile ekleyin ([§10.3](#103-hazır-model-dosyalarıyla-çalışma-modeller-elle-dalı)).

### 4.6 Teslim diski: başka bilgisayarlara götürme

`kur.bat`'ın hazırladığı `C:\Yonga-Depo\dist\teslim\` klasörü, depo olmadan kurmaya yeter. USB diske ya da ağ
paylaşımına kopyalayın. İçinde şunlar bulunur:

```
TESLIM\
  yonga-0.7.0-win32-x64\                 uygulama (kurulum buradan başlar: kur.cmd)
  yonga-motor-…\                         model motoru (yalnızca sunucu ve tek bilgisayar kullanır)
  yonga-modeller-K1.5-…\                 modeller, katman adıyla (yalnızca Yol A)
  yonga-araclar-…\                       derleme ve analiz araçları
  yonga-bagimliliklar-…\                 Visual C++ bileşeni (eklendiyse NVIDIA sürücüsü)
```

Kurulumu başlatmak için `yonga-0.7.0-win32-x64\kur.cmd` dosyasına çift tıklayın. Sihirbaz diğer paketleri aynı
klasörde kendisi bulur.

- **Geliştirici bilgisayarları** model ve motor paketlerini kullanmaz. USB diskle götürüyorsanız uygulama, araç ve
  bileşen paketlerini kopyalamanız yeter (toplam yaklaşık 1.3 GB). Ağ paylaşımından kuruluyorsa hepsi yerinde
  kalabilir.
- **Yol B'de** model dosyaları, küçük modeller de dahil, teslim diskinde değildir. Sunucuya ayrıca götürülürler
  ([§4.4](#44-yol-b-hazır-model-dosyalarıyla-modeller-elle-dalı)).

**Paketlerin güvenliği.** Her paket imzalıdır. Kopyalama sırasında bozulan ya da sonradan değiştirilen bir dosya
kurulumda reddedilir. Paketin `BENIOKU.txt` dosyasında bir **parmak izi** yazar. Paketi hazırlayan kişinin size
bildirdiği değerle karşılaştırabilirsiniz.

## 5. Kurulum A: Tek bilgisayar

Sunucu ve kodlama ajanı aynı bilgisayara kurulur. Bu bilgisayar dışarıdan erişime **kapalıdır**: yalnızca kendisi
kullanır.

### 5.1 Adım adım

1. `kur.bat` ya da `kur.cmd` dosyasını çalıştırın. Sihirbaz rolü sorar:

   ```
   1) Tek bilgisayar — sunucu ve ajan bu bilgisayarda (yönetici izni gerekir)
   2) Sunucu         — diğer bilgisayarlar bağlanır; kurulumdan sonra ekransız çalışabilir (yönetici izni gerekir)
   3) Geliştirici    — sunucuya bağlanan ajan (yönetici izni gerekmez)
   Seçim [1]:
   ```

   **1** yazıp Enter'a basın.
2. **Windows onay penceresi** açılır ("Bu uygulamanın cihazınızda değişiklik yapmasına izin veriyor musunuz?").
   **Evet** deyin. Kurulum yeni açılan pencerede sürer, ilk pencereyi kapatabilirsiniz.
3. **Kurulum klasörü** sorulur. Enter'a basarsanız `C:\Yonga` olur.
4. **Donanım** gösterilir: ekran kartı, bellek, RAM, diskler ve önerilen katman. Bir şey yapmanız gerekmez.
5. **Modeller.**
   - Yol A: teslim diskinde birden çok katmanın model paketi varsa liste çıkar. Önerilen katman işaretlidir; Enter'a
     basarsanız o seçilir.
   - Yol B: tanınan hazır modeller listelenir ve kopyalama mı taşıma mı sorulur. `--model-yolu` vermediyseniz önce
     klasör sorulur ([§4.4](#44-yol-b-hazır-model-dosyalarıyla-modeller-elle-dalı)).
6. **Disk denetimi.** Model diskinde yer yetmezse başka bir klasör sorulur, örneğin `D:\Yonga-modeller`. Aynı
   modeller o klasörde zaten varsa yeniden kopyalanmaz; yalnızca eksikler kopyalanır.
7. **Sistem bileşenleri.** Visual C++ bileşeni ve NVIDIA sürücüsü denetlenir. Eksik olan, teslim diskinde varsa
   oradan kurulur.
8. **Yönetici parolası** iki kez sorulur. Yazarken ekranda görünmez. En az 10 karakter olmalıdır. Bu parola web
   arayüzündeki **Yönetim** bölümüne girmek içindir. **Güvenli bir yere not edin.** Unutursanız
   [§14.3](#143-yönetici-parolasını-unuttum)'e bakın.
9. **Özet** gösterilir ve `Kurulsun mu? (E/h)` sorulur. **E** deyin.
10. Bekleyin. Dosyalar denetlenerek kopyalanır, model yüklenir. Süre model boyutuna ve diskin hızına bağlıdır:
    küçük katmanda birkaç dakika, büyük katmanda yarım saati bulabilir.
11. Sonunda şu satırı görürsünüz:

    ```
    Kurulum tamam. Web arayüzü: http://localhost:8780   Kodlama ajanı: yeni bir komut isteminde "yonga" ya da "yonga ui".
    ```

### 5.2 Kurulumdan sonra

- Tarayıcıda <http://localhost:8780> adresini açın. Sohbet ekranı gelir.

  ![Sohbet ekranı](img/sohbet-ana.png)

- Başlat menüsünde **Yonga** kısayolu oluşur. Bu kısayol kodlama ajanının arayüzünü açar.
- Sunucu, bilgisayar her açıldığında **kendiliğinden başlar**. Oturum açmanız gerekmez.
- Komut isteminde `yonga` komutu çalışır. Kurulumdan önce açık olan pencerelerde çalışmaz; **yeni bir pencere**
  açın.

### 5.3 Yönetici hakkı olmadan kurulum

Bilgisayarda yönetici hakkınız yoksa sunucu "hizmet" olarak kurulamaz. Onun yerine şöyle kurulur:

```powershell
C:\Yonga-Depo\kur.bat --rol tek --hizmet-yok --model-yolu D:\modeller
```

Bu kurulumda:

- Sunucu bilgisayar açılınca **kendiliğinden başlamaz**. Her seferinde `C:\Yonga\yonga-sunucu.cmd` dosyasını açarsınız.
  Bu pencere açık kaldıkça sunucu çalışır. Pencereyi kapatırsanız sunucu durur.
- Yönetici parolası kurulumda sorulmaz. Tarayıcıda <http://localhost:8780> → **Yönetim** dediğinizde **İlk kurulum**
  ekranı çıkar ve parolayı orada belirlersiniz. Bu ekran yalnızca o bilgisayarın kendisinden açılır.

Sonradan yönetici hakkı alırsanız, yönetici olarak açılmış bir komut isteminde şu komut hizmeti ekler:

```powershell
C:\Yonga\yonga-kurulum hizmet-kur
```

## 6. Kurulum B: Sunucu

Sunucu, ekipteki herkesin bağlandığı bilgisayardır. Kurulumdan sonra **monitörsüz ve klavyesiz** çalışabilir.

**Genel akış.** Ayrı sunucu ve geliştirici bilgisayarlarıyla kurulum şu sırayla yapılır:

1. Depoyu sunucuya getirin ([§4.1](#41-depoyu-alma-ve-dal-seçimi)). Model dosyalarını da sunucuya koyun, örneğin
   `D:\modeller`.
2. Sunucuda `C:\Yonga-Depo\kur.bat --model-yolu D:\modeller` çalıştırın ve rol sorusunda **2** deyin
   ([§6.2](#62-adım-adım)). Modeller yalnızca sunucuya kurulur.
3. Kurulumun sonunda yazılan geliştirici komutunu not edin.
4. Sunucudaki `C:\Yonga-Depo\dist\teslim\` klasörünü geliştiricilere USB diskle ya da ağ paylaşımıyla ulaştırın
   ([§4.6](#46-teslim-diski-başka-bilgisayarlara-götürme)).
5. Her geliştirici bilgisayarını teslim diskinden kurun ([§7](#7-kurulum-c-geliştirici-bilgisayarı)).
6. Geliştirici bilgisayarlarına sunucudan izin verin ([§8.2](#82-kimler-bağlanabilir-erişim-listesi)).

Depoyu sunucuya getirmek istemezseniz teslim diskini başka bir bilgisayarda hazırlayabilirsiniz. O zaman Yol A'da
katmanı sunucuya göre verin ([§4.3](#43-yol-a-model-paketiyle-modeller-paketle-dalı)). Yol B'de model dosyalarını
sunucuya ayrıca götürün ([§4.4](#44-yol-b-hazır-model-dosyalarıyla-modeller-elle-dalı)).

### 6.1 Kurulumdan önce

- [ ] **Sabit adres.** Sunucunun IP adresi değişmemelidir. Ağ yöneticinizden sabit IP ya da "DHCP rezervasyonu"
      isteyin. Geliştirici bilgisayarları sunucuya bu adresle bağlanır.
- [ ] **Bilgisayar adı.** Kısa ve anlaşılır olsun, örneğin `YONGA-SUNUCU`. Geliştiriciler adresi adla da yazabilir.
- [ ] **Elektrik gelince açılma.** BIOS ayarlarında "Restore on AC Power Loss" seçeneğini **Power On** yapın. Elektrik
      kesilip geri gelince sunucu kendiliğinden açılır.
- [ ] Ekipte kimlerin bağlanacağını düşünün. Hepsi aynı ağdaysa (örneğin adresleri `192.168.1.` ile başlıyorsa) tek bir
      ağ izni yeter.

### 6.2 Adım adım

Adımlar [§5.1](#51-adım-adım) ile aynıdır, üç farkla:

1. Rol sorusunda **2** yazın.
2. **Bağlanabilecek ağlar** sorulur:

   ```
   Bağlanabilecek ağ(lar), virgülle (boş: yalnızca IP listesinden elle) [192.168.1.0/24]:
   ```

   Köşeli parantezdeki öneri, sunucunun bulunduğu ağdır. `192.168.1.0/24` "adresi 192.168.1. ile başlayan bütün
   bilgisayarlar" demektir. Enter'a basarsanız bu ağdaki herkes **kullanıcı** olarak bağlanabilir. Kimseye toptan izin
   vermek istemiyorsanız `-` yazın; o zaman bilgisayarları tek tek eklersiniz ([§8.2](#82-kimler-bağlanabilir-erişim-listesi)).
3. Kurulum ayrıca şunları yapar:
   - Windows Güvenlik Duvarı'nda sunucu portunu (8780) açar.
   - Uyku ve hazırda bekletmeyi kapatır. Uyuyan bilgisayara kimse bağlanamaz.
   - Sunucuyu oturum açılmadan, bilgisayar açılır açılmaz başlayacak şekilde kurar.

Kurulumun sonunda, geliştirici bilgisayarlarında çalıştırılacak komut yazılır. **Bunu not edin:**

```
Kurulum tamam. Web arayüzü ve Yönetim: http://YONGA-SUNUCU:8780  (bu bilgisayardan: http://localhost:8780)
Sunucu bundan sonra ekransız çalışabilir: oturum açmadan açılışta başlar, uzaktan Yönetim → Sunucu sekmesinden izlenir.
Geliştirici bilgisayarlarında (aynı teslim diskinden):
  KUR.cmd --rol istemci --sunucu http://YONGA-SUNUCU:8780
  (ad çözülmüyorsa IP ile: http://192.168.1.10:8780)
```

### 6.3 Kurulumdan sonra denetim

1. Sunucunun kendisinde tarayıcıyı açın: <http://localhost:8780> → **Yönetim** → **Sunucu**. Ekran kartı, bellek ve
   model motorlarının durumu görünür. Motorların durumu **çalışıyor** olmalıdır.

   ![Yönetim → Sunucu](img/yonetim-sunucu.png)

2. Bir geliştirici bilgisayarının tarayıcısında `http://YONGA-SUNUCU:8780` adresini açın. Sohbet ekranı gelmelidir.
   "Bu bilgisayarın erişim izni yok" çıkarsa o bilgisayarın IP'sini erişim listesine ekleyin ([§8.2](#82-kimler-bağlanabilir-erişim-listesi)).
3. **Ekransız deneme.** Monitörü çıkarın, bilgisayarı yeniden başlatın ve **oturum açmayın**. Birkaç dakika sonra
   geliştirici bilgisayarından adres yine açılmalıdır.

### 6.4 Ekransız sunucu için öneriler

- **Güç düğmesi.** Windows güç seçeneklerinde "Güç düğmesine basıldığında: **Kapat**" seçin. Böylece düğmeye kısa
  basmak bilgisayarı düzgünce kapatır.
- **Isı.** Model uzun işlerde ekran kartını yoğun kullanır. Kasanın hava akışı iyi olsun. Sıcaklığı Yönetim → Sunucu
  sekmesinden izleyebilirsiniz.
- **Uzaktan yönetim.** Sunucunun neredeyse bütün işleri web arayüzünden yapılır: motorları yeniden başlatma, model
  yükleme, günlükleri okuma. Uzak Masaüstü isteğe bağlıdır; açarsanız yalnızca yerel ağa açın.

## 7. Kurulum C: Geliştirici bilgisayarı

Geliştirici bilgisayarına yalnızca kodlama ajanı ve araçları kurulur. Modeller sunucuda kalır.

### 7.1 Kurulumdan önce

- **Sunucunun adresi.** Yöneticiden alın, örneğin `http://YONGA-SUNUCU:8780`.
- **Erişim izni.** Sunucu bu bilgisayara izin vermiş olmalıdır. Denemenin en kolay yolu: tarayıcıda sunucu adresini
  açın.
  - Sohbet ekranı geliyorsa izin vardır.
  - Aşağıdaki sayfa geliyorsa, sayfada yazan **IP adresini** yöneticiye iletin. Yönetici bu adresi erişim listesine
    ekler.

  ![Erişim izni olmayan bilgisayar](img/erisim-yok.png)

### 7.2 Adım adım

1. Teslim diskini (USB ya da ağ paylaşımı) açın ve `yonga-0.7.0-win32-x64\kur.cmd` dosyasına çift tıklayın.
2. Rol sorusunda **3** yazın.
3. Kurulum klasörü olarak önerileni kabul edin (Enter). Yönetici hakkı gerekmez.
4. Sunucu adresini yazın, örneğin `http://YONGA-SUNUCU:8780`. Sihirbaz sunucuya bağlanmayı dener:
   - `Sunucuya ulaşıldı: …` → her şey yolunda.
   - `UYARI: sunucu yanıt verdi ama erişim reddedildi (403)…` → kurulum sürer, ama yönetici bu bilgisayarın IP'sine
     izin verene kadar ajan çalışmaz ([§8.2](#82-kimler-bağlanabilir-erişim-listesi)).
   - `UYARI: … adresine şu an ulaşılamıyor…` → kurulum sürer. Adresi sonra düzeltebilirsiniz ([§7.4](#74-sunucu-adresi-değişirse)).
5. Derleme ve analiz araçları da kurulur (yaklaşık 1 GB).
6. Sonunda şunu görürsünüz:

   ```
   Kurulum tamam. Yeni bir komut istemi açıp proje klasöründe "yonga" ya da "yonga ui" yazın.
   ```

Aynı işi tek satırda yapmak için (sihirbaz soru sormaz):

```powershell
\\YONGA-SUNUCU\paylasim\TESLIM\yonga-0.7.0-win32-x64\kur.cmd --rol istemci --sunucu http://YONGA-SUNUCU:8780 --evet
```

### 7.3 Kurulumdan sonra denetim

**Yeni** bir komut istemi açın ve sırayla yazın:

```powershell
yonga --surum
```

```powershell
yonga modeller
```

İkinci komut sunucudaki modelleri listeler. Liste geliyorsa bağlantı ve izin tamamdır. Hata çıkarsa ekrandaki ileti
nedeni söyler ([§14.1](#141-geliştirici-bilgisayarı-sunucuya-bağlanamıyor)).

Başlat menüsünde **Yonga** kısayolu da oluşur. Bu kısayol kodlama ajanının arayüzünü açar. Kullanımı
[Kullanım Kılavuzu](KULLANIM-KILAVUZU.md#5-kodlama-ajanı)'ndadır.

Kurulum ayrıca, yalnızca o Windows kullanıcısı için:

- Yerel ajanı oturum açılınca arka planda başlatır. İstemiyorsanız kurulumda `--acilis-yok` verin ya da sonradan
  `yonga-kurulum yerel-ajan kapat` yazın.
- Web sayfasındaki **Yerel ajanı başlat** düğmesinin çalışması için `yonga:` bağlantısını kaydeder.

### 7.4 Sunucu adresi değişirse

Adres `%USERPROFILE%\.yonga\config.json` dosyasında durur. Not Defteri ile açın:

```bat
notepad %USERPROFILE%\.yonga\config.json
```

`"sunucu"` satırındaki adresi değiştirip kaydedin, örneğin:

```json
{ "sunucu": "http://192.168.1.20:8780" }
```

## 8. Kurulumdan sonraki ilk ayarlar

Bu bölümdeki işler web arayüzünün **Yönetim** bölümünden yapılır.

### 8.1 Yönetim bölümüne kimler girebilir?

| Nereden | Yönetim'e giriş |
|---------|-----------------|
| Sunucunun kendisinden (`http://localhost:8780`) | Her zaman. Parola sorulur. |
| Erişim listesinde rolü **Yönetici** olan bilgisayardan | Parola sorulur. |
| Rolü **Kullanıcı** olan bilgisayardan | Giremez. "Yönetici erişimi yok" yazar. Sol menüde Yönetim bağlantısı da görünmez. |

![Başka bilgisayardan yönetici girişi](img/uzaktan-yonetim.png)

Parolayı 5 kez yanlış girerseniz o bilgisayardan girişler 5 dakika kapanır.

### 8.2 Kimler bağlanabilir? (Erişim listesi)

**Yönetim → Erişim** sekmesi, sunucuya hangi bilgisayarların bağlanabileceğini belirler.

![Yönetim → Erişim](img/yonetim-erisim.png)

- **Adres:** tek bir bilgisayarın IP'si (`192.168.1.25`) ya da bütün bir ağ (`192.168.1.0/24`).
- **Not:** kimin bilgisayarı olduğu, örneğin "Ahmet — geliştirme PC".
- **Rol:**
  - **Kullanıcı:** sohbet, belge araması, görsel üretimi, kodlama ajanı.
  - **Yönetici:** bunlara ek olarak Yönetim bölümü (parolayla).
- **Ekle** ile kaydedilir. Satırdaki düğmeyle bir girişi silmeden geçici olarak **kapatabilirsiniz**.

Listede olmayan bir bilgisayar sunucuya bağlanamaz. Tarayıcıda "Bu bilgisayarın erişim izni yok" sayfasını görür.
Kodlama ajanında da şu ileti çıkar:

```
Gateway erişimi reddetti: Bu bilgisayarın (192.168.1.40) erişim izni yok. IP adresini yöneticiye iletin.
```

> **Bir bilgisayarın IP adresini öğrenmek:** o bilgisayarda tarayıcıdan sunucu adresini açın. İzin yoksa sayfa IP'yi
> yazar. İzin varsa sol alt köşede IP ve rol görünür. Komut isteminde `ipconfig` yazarak da öğrenebilirsiniz
> ("IPv4 Adresi" satırı).

### 8.3 Belge kütüphanesi

Ekibin sık kullandığı belgeleri (datasheet, başvuru kılavuzu, kodlama standardı) **Yönetim → Dokümanlar**
sekmesinden yükleyin. Bundan sonra herkes sohbette bu belgelere dayanarak soru sorabilir. Ayrıntısı
[Kullanım Kılavuzu §4](KULLANIM-KILAVUZU.md#4-belge-kütüphanesi)'tedir.

### 8.4 Diğer ayarlar (Yönetim → Sistem)

![Yönetim → Sistem](img/yonetim-sistem.png)

- **Kurulum ve güncelleme:** kurulu sürüm, model motoru, son işlemler.
- **Yedekler:** otomatik yedeklerin listesi ve **Şimdi yedekle** düğmesi ([§12](#12-yedekleme-ve-geri-yükleme)).
- **Sistem istemi:** modele her sohbette verilecek genel talimat. Örneğin "Yanıtları Türkçe ver, kod yorumlarını
  İngilizce yaz." Boş bırakılabilir.
- **Yönetici parolası:** parolayı değiştirmek için. Önce eski parola sorulur.

### 8.5 Denetim kaydı

**Yönetim → Denetim** sekmesi kimin ne zaman ne yaptığını gösterir: girişler, reddedilen bağlantılar, erişim
listesi değişiklikleri, yüklenen belgeler, yönetici işlemleri.

![Yönetim → Denetim](img/yonetim-denetim.png)

### 8.6 Güç sınırı (isteğe bağlı)

**Yönetim → İzleme** ekranında işlemci ve ekran kartının gücü bir kaydırıcıyla sınırlanabilir
([Kullanım Kılavuzu §7.1](KULLANIM-KILAVUZU.md#71-kadranlı-izleme-ekranı)). Kapalı başlar; kullanmayacaksanız bir şey yapmanız
gerekmez.

Sunucu, güvenlik için dar yetkili bir hesapla çalışır. Kaydırıcı "yetki yok" derse sunucuda, yönetici olarak açılmış
komut isteminde **bir kez** şunu çalıştırın:

```powershell
C:\Yonga\yonga-kurulum guc-yetkisi
```

Bu komut "Yonga Guc" adında bir zamanlanmış görev kurar. Görev yalnızca kaydırıcıdan gelen sayıyı aralık denetiminden
geçirip Windows'un `powercfg` ve NVIDIA'nın `nvidia-smi` aracına verir. Kaldırmak için `guc-yetkisi kaldir` yazın.
Yonga kaldırılırken güç ayarları eski değerlerine döndürülür.

## 9. Günlük işletim: başlatma, durdurma, izleme

### 9.1 Sunucuyu başlatma ve durdurma

Hizmet olarak kurulmuş sunucu kendiliğinden başlar. Elle durdurmak ya da başlatmak gerekirse, **yönetici olarak
açılmış** komut isteminde:

```powershell
C:\Yonga\yonga-kurulum hizmet-durdur
```

```powershell
C:\Yonga\yonga-kurulum hizmet-baslat
```

Hizmetsiz kurulumda (`--hizmet-yok`) sunucu, `C:\Yonga\yonga-sunucu.cmd` penceresi açık kaldıkça çalışır.

### 9.2 Durumu görme

```powershell
C:\Yonga\yonga-kurulum durum
```

Bu komut kurulu sürümü, sunucunun çalışıp çalışmadığını ve son işlemleri yazar. Aynı bilgiler web arayüzünde
**Yönetim → Sunucu** sekmesindedir. O sekmede ayrıca şunlar yapılabilir:

- Model motorunu ya da sunucu programını **yeniden başlatmak**. Onay ister.
- Bir modeli belleğe **yüklemek** ya da **boşaltmak**.
- Günlük dosyalarının son satırlarını okumak.

### 9.3 Modeller

**Yönetim → Modeller** sekmesi tanımlı model sunucularını ve her eforun hangi modeli kullandığını gösterir. Kurulum
bunları kendisi tanımlar. Normalde burada bir şey değiştirmeniz gerekmez.

![Yönetim → Modeller](img/yonetim-modeller.png)

## 10. Model ekleme ve değiştirme

### 10.1 Başka bir katmana geçme

Örneğin daha güçlü bir ekran kartı geldi ve K0'dan K1.5'e geçeceksiniz.

> Bu bölüm Yol A içindir. Deponun `modeller-elle` dalını (Yol B) kullanıyorsanız model paketi üretilmez; bu bölüm
> yerine [§10.3](#103-hazır-model-dosyalarıyla-çalışma-modeller-elle-dalı)'ü uygulayın.

1. Yeni katmanın modelleri elinizde değilse internetli bir bilgisayarda indirin
   ([§4.2](#42-büyük-modelleri-indirme)). Elinizdeki modellerin klasörünü `--hedef` olarak verirseniz yalnızca
   eksikler iner:

   ```powershell
   C:\Yonga-Depo\modelleri-indir.bat --katman K1.5 --hedef D:\modeller
   ```

2. Yeni katmanın model paketini hazırlayın. Depodan hazırlamak için, model dosyaları `D:\modeller` klasöründeyse:

   ```powershell
   C:\Yonga-Depo\kur.bat --yalniz-paket --model-yolu D:\modeller --katman K1.5
   ```

   Paket `C:\Yonga-Depo\dist\teslim\yonga-modeller-K1.5-<tarih>` klasörüne üretilir.
3. Yönetici olarak açılmış komut isteminde kurun:

   ```powershell
   C:\Yonga\yonga-kurulum modeller-kur C:\Yonga-Depo\dist\teslim\yonga-modeller-K1.5-2026.12.21 --katman K1.5
   ```

Kurulum, zaten var olan model dosyalarını yeniden kopyalamaz. Motorlar yeni modellerle yeniden başlar. Sunucudaki
model tanımları da kendiliğinden güncellenir.

Hangi katmanın önerildiğini görmek için:

```powershell
C:\Yonga\yonga-kurulum donanim
```

### 10.2 Görsel üretimini açma

Sohbetteki **Görsel** düğmesi için üç dosya gerekir: `z_image_turbo-Q4_K.gguf`, `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` ve
`ae.safetensors`. Bu dosyalar model klasöründe varsa kurulumda kendiliğinden eklenir. Yoksa görsel üretimi kapalı
kalır; Yonga'nın geri kalanı etkilenmez.

### 10.3 Hazır model dosyalarıyla çalışma (`modeller-elle` dalı)

Deponun `modeller-elle` dalında (Yol B) model paketi üretilmez. Model dosyaları (`.gguf`) olduğu gibi kullanılır. Yeni
modeller ya da yeni bir katman, yönetici olarak açılmış komut isteminde tek komutla eklenir. Yeni katmanın dosyaları
elinizde değilse önce internetli bir bilgisayarda indirin ([§4.2](#42-büyük-modelleri-indirme)). Sonra ne yapılacağını
görün; bu adım dosyalara dokunmaz:

```powershell
C:\Yonga\yonga-kurulum modeller-ekle D:\yeni-modeller --katman K1.5 --dene
```

Liste doğruysa aynı komutu `--dene` olmadan çalıştırın:

```powershell
C:\Yonga\yonga-kurulum modeller-ekle D:\yeni-modeller --katman K1.5
```

- Klasördeki modeller adlarından ve boyutlarından tanınır. Katmanda kullanılmayan, yarım kopyalanmış ya da
  tanınmayan dosyalar alınmaz; listede yazılır.
- Kullanılan modeller Yonga'nın model klasörüne kopyalanır, motorlar yeni modellerle yeniden başlar ve sunucudaki
  model tanımları güncellenir.
- Diskte yer kazanmak için `--tasi` eklerseniz dosyalar kopyalanmak yerine taşınır.
- Yonga'nın tanımadığı (listesinde olmayan) bir model dosyasını bir işe vermek için `--model` kullanılır. Örneğin ana
  model yapmak için:

  ```powershell
  C:\Yonga\yonga-kurulum modeller-ekle --model ana="D:\baska\Benim-Model-Q4_K_M.gguf"
  ```

  Bağlam uzunluğu gibi bilgiler model dosyasının içinden okunur.

## 11. Güncelleme ve geri alma

### 11.1 Sunucuyu güncelleme

1. Yeni sürümün paketlerini hazırlayın. Depodan: depoyu güncelleyin (`git pull` ya da yeni kopya; dal aynı kalsın) ve
   çalıştırın:

   ```powershell
   C:\Yonga-Depo\kur.bat --yalniz-paket
   ```

   Modeller de değiştiyse Yol A'da `--model-yolu D:\modeller` ekleyin ve yeni model paketini
   [§10.1](#101-başka-bir-katmana-geçme)'deki gibi kurun. Yol B'de [§10.3](#103-hazır-model-dosyalarıyla-çalışma-modeller-elle-dalı)'teki
   `modeller-ekle` yeterlidir.

2. Yönetici olarak açılmış komut isteminde güncelleyin (klasör adı sürüme göre değişir):

   ```powershell
   C:\Yonga\yonga-kurulum guncelle C:\Yonga-Depo\dist\teslim\yonga-0.7.0-win32-x64
   ```

3. Hizmeti yeniden başlatın:

   ```powershell
   C:\Yonga\yonga-kurulum hizmet-durdur
   ```

   ```powershell
   C:\Yonga\yonga-kurulum hizmet-baslat
   ```

Güncelleme sırasında:

- Veritabanının yedeği alınır (sohbetler, erişim listesi, belge dizini, ayarlar).
- Değişmeyen dosyalar yeniden kopyalanmaz.
- Yeni sürüm açılmazsa Yonga **kendiliğinden eski sürüme döner** ve veritabanını güncelleme öncesi yedekten geri yükler.

Hizmetsiz kurulumda 3. adım yerine `yonga-sunucu.cmd` penceresini kapatıp yeniden açın.

### 11.2 Geliştirici bilgisayarlarını güncelleme

Sunucu güncellendikten sonra, her geliştirici bilgisayarında:

```powershell
yonga guncelle
```

Yeni sürüm sunucudan alınır, yalnızca değişen dosyalar indirilir. Sunucu yeni bir sürümdeyse `yonga` ve `yonga ui`
açılışta "Yeni sürüm var" uyarısı gösterir. Arka planda çalışan yerel ajan, işi bitince yeni sürüme kendisi geçer.

**0.6 sürümlerinden 0.7'ye geçerken bir kez** şunu da yazın. Ajanın terminalsiz açılması (Windows ile başlama, sayfadaki
**Yerel ajanı başlat** düğmesi) böyle etkinleşir; yönetici hakkı gerekmez:

```powershell
yonga-kurulum yerel-ajan ac
```

Eski sohbetleriniz kendiliğinden gelir: bilgisayarın IP adresine kayıtlı geçmiş, o adresten ilk bağlanan istemciye
devredilir.

### 11.3 Geri alma

Yeni sürümde bir sorun çıkarsa önceki sürüme dönmek saniyeler sürer. Son üç sürüm diskte tutulur.

```powershell
C:\Yonga\yonga-kurulum geri-al
```

## 12. Yedekleme ve geri yükleme

### 12.1 Yonga kendisi neyi yedekler?

| Yedek | Ne zaman | Ne kadar tutulur |
|-------|----------|------------------|
| Günlük yedek | Her gün bir kez | 14 gün |
| Elle yedek | Yönetim → Sistem → **Şimdi yedekle** | Siz silene kadar |
| Güncelleme öncesi yedek | Her güncellemeden ve geri almadan önce | Siz silene kadar |

Yedekler `C:\Yonga\sunucu\veri\yedekler\` klasöründedir. İçlerinde sohbetler, erişim listesi, belge dizini ve
ayarlar bulunur.

### 12.2 Sizin yapmanız gerekenler

Yedekler sunucuyla **aynı diskte** durur. Disk bozulursa yedekler de gider. Bu yüzden **haftada bir** şu iki klasörü
başka bir diske ya da bilgisayara kopyalayın:

- `C:\Yonga\sunucu\veri\yedekler\`
- `C:\Yonga\sunucu\veri\documents\` (yüklenen belgelerin asılları; bu klasör yedeklere girmez)

Modeller ve program dosyaları yedeklenmez. Teslim diskinden yeniden kurulabilirler. Teslim diskinin bir kopyasını
saklayın.

### 12.3 Yedekten geri yükleme

1. Sunucuyu durdurun: `C:\Yonga\yonga-kurulum hizmet-durdur`
2. `C:\Yonga\sunucu\veri\yonga.db` dosyasını başka bir ada taşıyın, örneğin `yonga.db.eski`. Yanında `yonga.db-wal` ve
   `yonga.db-shm` dosyaları varsa onları da taşıyın.
3. Geri yüklemek istediğiniz yedeği `yedekler\` klasöründen `C:\Yonga\sunucu\veri\yonga.db` adıyla kopyalayın.
4. Sunucuyu başlatın: `C:\Yonga\yonga-kurulum hizmet-baslat`

## 13. Kaldırma

```powershell
C:\Yonga\yonga-kurulum kaldir
```

- Hizmeti, güvenlik duvarı kuralını, `yonga` komutunu ve Başlat menüsü kısayolunu kaldırır.
- **Klasörü silmez.** Çalışan program kendi dosyalarını silemez. `C:\Yonga` klasörünü sonra kendiniz silersiniz.
- Silmeden önce `C:\Yonga\sunucu\veri\` klasörünü saklamak isteyebilirsiniz: sohbetler, belgeler ve yedekler oradadır.
- Modeller başka bir diskteyse o klasörü de ayrıca silin.
- Geliştirici bilgisayarında `%USERPROFILE%\.yonga` (ayarlar) ve proje klasörlerindeki `.yonga` (ajan oturumları)
  silinmez.

## 14. Sorun giderme

### 14.1 Geliştirici bilgisayarı sunucuya bağlanamıyor

| Ekrandaki ileti | Anlamı | Ne yapmalı |
|-----------------|--------|------------|
| Tarayıcıda "Bu bilgisayarın erişim izni yok" | Bu bilgisayarın IP'si erişim listesinde yok ya da kapatılmış | Sayfadaki IP'yi yöneticiye iletin. Yönetici **Yönetim → Erişim**'e ekler ([§8.2](#82-kimler-bağlanabilir-erişim-listesi)). |
| `Gateway erişimi reddetti: Bu bilgisayarın (…) erişim izni yok` | Aynı neden (kodlama ajanında) | Aynı çözüm |
| `Gateway bu bilgisayarın IP adresine izin vermiyor.` (`yonga guncelle`) | Aynı neden | Aynı çözüm |
| `Gateway'e ulaşılamıyor (…: ECONNREFUSED)` | Adreste çalışan bir sunucu yok | Sunucu açık mı? Port doğru mu (varsayılan 8780)? Sunucuda `yonga-kurulum durum` çalıştırın. |
| `Gateway'e ulaşılamıyor (…: zaman aşımı)` ya da tarayıcı uzun süre bekleyip vazgeçiyor | Bağlantı sunucuya varmıyor | Güvenlik duvarı ya da ağ sorunu. Hizmetsiz kurulumda güvenlik duvarı kuralı eklenmez: sunucuda `yonga-kurulum hizmet-kur` çalıştırın ya da 8780 TCP portunu açın. |
| `Gateway'e ulaşılamıyor (…: ENOTFOUND)` | Bilgisayar adı bulunamadı | Ad yerine IP adresini kullanın ([§7.4](#74-sunucu-adresi-değişirse)). |
| `Geçersiz Gateway adresi` | Adres yanlış yazılmış | `http://sunucu:8780` biçiminde yazın. |

**Kodlama ajanı sunucuya ulaşamazsa** yaklaşık 2 dakika boyunca yeniden dener, sonra durur. Yaptığı iş kaybolmaz.
Sunucu düzelince `yonga --devam` ile kaldığı yerden sürer.

### 14.2 Yönetim bölümüne giremiyorum

| İleti | Ne yapmalı |
|-------|------------|
| "Yönetici erişimi yok" | Bu bilgisayarın rolü **Kullanıcı**. Sunucunun kendisinden girip **Yönetim → Erişim**'de rolünü **Yönetici** yapın. |
| "İlk kurulum bekleniyor" | Yönetici parolası hiç belirlenmemiş. Parolayı **sunucunun kendisinden** (`http://localhost:8780`) belirleyin. |
| "Parola hatalı." | Parolayı yeniden yazın. Büyük/küçük harfe dikkat edin. |
| "Çok fazla hatalı deneme. 5 dakika sonra tekrar deneyin." | 5 dakika bekleyin. |

### 14.3 Yönetici parolasını unuttum

Parola, sunucunun kendisinde yeni bir parolayla değiştirilebilir. Eskisinin bilinmesi gerekmez. **Yönetici olarak
açılmış** komut isteminde:

```powershell
C:\Yonga\yonga-kurulum parola-sifirla
```

Yeni parola iki kez sorulur. Açık yönetici oturumları kapanır ve işlem denetim kaydına yazılır. Bu komut yalnızca
sunucunun kendisinde, Yonga'nın veri klasörüne yazabilen biri tarafından çalıştırılabilir.

### 14.4 Model yanıt vermiyor

| Belirti | Ne yapmalı |
|---------|------------|
| Efor düğmeleri soluk, üzerine gelince "şu an kullanılabilir model sunucusu yok" | Model motoru çalışmıyor ya da hâlâ yükleniyor. Büyük modellerin yüklenmesi birkaç dakika sürebilir. **Yönetim → Sunucu**'da motorun durumuna bakın. Gerekirse **Yeniden başlat**. |
| Yanıt çok yavaş | Ağır efor (Yüksek, Derin) daha büyük model ve uzun düşünme demektir. Kısa sorular için **Hızlı** ya da **Normal** seçin. Başka biri de aynı anda kullanıyorsa istekler sıraya girer. |
| Motor sürekli yeniden başlıyor | Ekran kartı belleği yetmiyor olabilir. `C:\Yonga\sunucu\gunluk\` klasöründeki günlüklere ya da Yönetim → Sunucu → günlük satırlarına bakın. Daha küçük bir katmana geçmeyi düşünün ([§10.1](#101-başka-bir-katmana-geçme)). |

Motorların durumunu komut satırından da görebilirsiniz:

```powershell
C:\Yonga\yonga-kurulum motor
```

### 14.5 Kurulum sırasında

| İleti | Ne yapmalı |
|-------|------------|
| `… diskinde X GB boş; model paketinden kopyalanacak dosyalar Y GB ister.` | Sihirbaz başka bir klasör sorar; daha boş bir disk gösterin. Sessiz kurulumda `--model-klasoru D:\Yonga-modeller` ekleyin. |
| `UYARI: şu portlar bu bilgisayarda kullanımda: 8780 (Gateway)` | Başka bir program o portu kullanıyor. Başka port verin: `--port 8790`. Model motorları için `--motor-portu 8900`. |
| `… içinde zaten kurulum var (sürüm X). Güncellemek için: …` | Yonga zaten kurulu. Yeniden kurmak yerine güncelleyin ([§11](#11-güncelleme-ve-geri-alma)). |
| `Yönetici izni alınamadı` | Windows onay penceresinde "Hayır" denmiş ya da pencere kapanmış. Komut istemini sağ tıklayıp **Yönetici olarak çalıştır** ile açın ve kurulumu oradan başlatın. Ya da `--hizmet-yok` ile kurun ([§5.3](#53-yönetici-hakkı-olmadan-kurulum)). |
| `modeller\parcalar\ içindeki model parçaları eksik ya da bozuk…` | Depo eksik ya da bozuk inmiş. Depoyu yeniden indirin ([§4.1](#41-depoyu-alma-ve-dal-seçimi)). |
| `… bir model paketi değil (MANIFEST.json yok)` ya da `… bir kurulum paketi değil (MANIFEST.json / MANIFEST.sig yok)` | İmzalı model paketi bekleyen bir komuta (`modeller-kur`, `--modeller`) hazır model dosyalarının (GGUF) klasörü verilmiş. `modeller-elle` dalında hazır dosyalar kurulumda `--model-yolu <klasör>`, kurulumdan sonra `yonga-kurulum modeller-ekle <klasör>` ile verilir ([§10.3](#103-hazır-model-dosyalarıyla-çalışma-modeller-elle-dalı)). Model paketi dalında önce paket üretilir ([§10.1](#101-başka-bir-katmana-geçme)). |

`modelleri-indir.bat`'ın iletileri ([§4.2](#42-büyük-modelleri-indirme)):

| İleti | Ne yapmalı |
|-------|------------|
| `E:\ diskinde X GB boş; Y GB gerekiyor.` | Daha boş bir disk verin (`--hedef`) ya da görsel üretimi modellerini almayın (`--gorsel-yok`). |
| `… art arda 8 denemede ilerlemedi …` | İnternet bağlantısı kopmuş ya da vekil sunucu gerekiyor. Bağlantıyı denetleyip aynı komutu yeniden çalıştırın; kaldığı yerden sürer. |
| `HTTP 404 (dosya sunucuda yok)` ya da `HTTP 403 (erişim reddedildi)` | Dosya Hugging Face'ten kaldırılmış ya da kurum ağı engelliyor. Diğer dosyalar yine iner. Dosyayı başka yoldan edinip programın yazdığı klasöre koyun. |
| `SHA-256 tutmuyor … İnen dosya silindi.` | Dosya yolda bozulmuş. Aynı komutu yeniden çalıştırın; sürerse ağdaki bir cihaz (vekil sunucu, virüs tarayıcı) dosyayı değiştiriyor olabilir. |

### 14.6 Diğer

| Belirti | Ne yapmalı |
|---------|------------|
| `'yonga' iç ya da dış komut … olarak tanınmıyor` | Kurulumdan önce açılmış bir pencere kullanıyorsunuz. Yeni bir komut istemi açın. |
| Sunucu bir süre sonra erişilemez oluyor | Uyku kapalı mı? `powercfg /q` ile ya da Windows güç ayarlarından denetleyin. |
| Sunucu yeniden başladıktan sonra açılmıyor | Hizmet kurulu mu? `C:\Yonga\yonga-kurulum durum`. Hizmetsiz kurulumda `yonga-sunucu.cmd`'yi açmanız gerekir. |

Sorun sürerse şu bilgileri toplayın: `yonga-kurulum durum` çıktısı, `C:\Yonga\sunucu\gunluk\` klasöründeki son
günlükler ve ekrandaki iletinin tam metni.

## 15. Ekler: komutlar, portlar, klasörler

### 15.1 Sunucuda sık kullanılan komutlar

Hepsi `C:\Yonga\yonga-kurulum <komut>` biçimindedir. Yönetici gerekenler işaretlidir.

| Komut | Ne yapar | Yönetici |
|-------|----------|----------|
| `durum` | Sürüm, sunucu durumu, son işlemler | |
| `donanim` | Ekran kartı, bellek, disk ve önerilen katman | |
| `motor` | Model motorlarının durumu | |
| `hizmet-baslat` / `hizmet-durdur` | Sunucuyu başlatır / durdurur | ✔ |
| `hizmet-kur` / `hizmet-kaldir` | Açılışta başlama ve güvenlik duvarı kuralı | ✔ |
| `guncelle <paket>` | Yeni sürüme geçer | ✔ |
| `geri-al` | Önceki sürüme döner | ✔ |
| `modeller-kur <paket> [--katman K1.5]` | Model paketini kurar ya da katman değiştirir (Yol A) | ✔ |
| `modeller-ekle <klasör> [--katman K1.5] [--tasi] [--dene]` | Hazır model dosyalarını ekler (Yol B, yalnızca `modeller-elle` dalında) | ✔ |
| `parola-sifirla` | Unutulan yönetici parolasını değiştirir | ✔ |
| `guc-yetkisi [kaldir]` | İzleme ekranındaki güç sınırı için yardımcı görevi kurar / kaldırır ([§8.6](#86-güç-sınırı-isteğe-bağlı)) | ✔ |
| `dogrula` | Kurulu dosyaların bozulmadığını denetler | |
| `bagimliliklar` | Windows, Visual C++, NVIDIA sürücüsü, araçlar denetimi | |
| `kaldir` | Kaydı siler (klasörü siz silersiniz) | ✔ |

### 15.2 Geliştirici bilgisayarında

| Komut | Ne yapar |
|-------|----------|
| `yonga --surum` | Kurulu sürüm |
| `yonga modeller` | Sunucudaki modeller (bağlantı denemesi için de kullanılır) |
| `yonga ui` | Kodlama ajanının arayüzü (Başlat → Yonga ile aynı) |
| `yonga ui --kapat` | Arka planda çalışan yerel ajanı kapatır |
| `yonga-kurulum yerel-ajan [durum\|ac\|kapat]` | Ajanın Windows ile birlikte başlaması |
| `yonga guncelle` | Yeni sürümü sunucudan alır |

### 15.3 Portlar

| Port | Ne için | Dışarıya açık mı |
|------|---------|-----------------|
| 8780 | Sunucu programı (web arayüzü ve ajan bağlantısı) | Sunucu rolünde evet, tek bilgisayarda hayır |
| 8781 | Kodlama ajanının yerel arayüzü (`yonga ui`) | Hayır, yalnızca o bilgisayar |
| 8800–8802 | Model motorları | Hayır, yalnızca sunucunun kendisi |

Port değiştirmek için kurulumda `--port` ve `--motor-portu` kullanılır.

### 15.4 Klasörler

```
C:\Yonga\                         kurulum klasörü (sunucu ve tek bilgisayar)
  yonga.cmd, yonga-kurulum.cmd    komutlar
  yonga-sunucu.cmd                sunucuyu elle (ön planda) açar
  surumler\                       son üç sürüm
  modeller\                       model dosyaları (başka diske de konabilir)
  sunucu\
    veri\yonga.db                 sohbetler, erişim listesi, ayarlar
    veri\yedekler\                otomatik ve elle yedekler
    veri\documents\               yüklenen belgelerin asılları
    gunluk\                       günlük dosyaları
    motor\yerel-ayar.json         model ayarları (değiştirdiyseniz yedekleyin)

%LOCALAPPDATA%\Programs\Yonga\    geliştirici bilgisayarındaki kurulum
%USERPROFILE%\.yonga\             geliştirici bilgisayarının ayarları
  config.json                     sunucu adresi ve ajan ayarları
  istemci.json                    istemci anahtarı (sohbet geçmişi buna bağlıdır; silmeyin)
  cli.json                        Kendi yapay zekâ hizmetiniz, CLI kaynakları ve API anahtarları
  cli-ayar\                       "Olduğu gibi" kullanılan opencode.json kopyaları
  sohbetler\                      CLI modelleriyle yapılan yerel sohbetler
```
