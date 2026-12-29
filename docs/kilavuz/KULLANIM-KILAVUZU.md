# Yonga Kullanım Kılavuzu

Bu kılavuz Yonga'yı kullanacak herkes içindir: geliştiriciler, test mühendisleri, proje yöneticileri. Kurulum ve
sunucu bakımı [Kurulum Kılavuzu](KURULUM-KILAVUZU.md)'ndadır.

Yonga internetsiz çalışır. Sorularınız, dosyalarınız ve kodunuz kurum dışına çıkmaz.

## İçindekiler

1. [Başlarken](#1-başlarken)
2. [Sohbet](#2-sohbet)
3. [Dosya ve görsel ekleme](#3-dosya-ve-görsel-ekleme)
4. [Belge kütüphanesi](#4-belge-kütüphanesi)
5. [Kodlama ajanı](#5-kodlama-ajanı)
6. [Görsel üretimi](#6-görsel-üretimi)
7. [Yönetim bölümü (yöneticiler için)](#7-yönetim-bölümü-yöneticiler-için)
8. [Verimli ve güvenli kullanım](#8-verimli-ve-güvenli-kullanım)
9. [Sık sorulan sorular](#9-sık-sorulan-sorular)

---

## 1. Başlarken

### 1.1 Web arayüzünü açma

Tarayıcınızda (Edge, Chrome, Firefox) sunucunun adresini açın. Adresi yöneticinizden öğrenin.

| Kurulum | Adres |
|---------|-------|
| Yonga sizin bilgisayarınızda kurulu (tek bilgisayar) | <http://localhost:8780> |
| Ekip sunucusu | Örneğin `http://YONGA-SUNUCU:8780` |

Sohbet, belge araması ve görsel üretimi için kurulum gerekmez. Tarayıcı yeterlidir. Kodlama ajanı için bilgisayarınıza
Yonga kurulu olmalıdır ([§5](#5-kodlama-ajanı)).

"Bu bilgisayarın erişim izni yok" sayfası çıkarsa, sayfada yazan IP adresini yöneticinize iletin.

### 1.2 Ekranın düzeni

![Sohbet ekranı](img/sohbet-ana.png)

- **Sol üst: Sohbet | Ajan.** Sohbet ile kodlama ajanı arasında geçiş yapar.
- **Yeni sohbet.** Boş bir sohbet açar.
- **Geçmiş.** Önceki sohbetleriniz tarihe göre listelenir. Silmek için üzerine gelince çıkan çöp kutusuna basın;
  düğme **Sil?** olur, bir kez daha basınca sohbet silinir.
- **Sol alt.** Bilgisayarınızın IP adresi ve rolünüz (kullanıcı ya da yönetici). Yöneticiler burada **Yönetim**
  bağlantısını da görür.
- **Alt orta: yazma kutusu.** Sorunuzu buraya yazarsınız. Altındaki düğmeler eforu, modeli, belge kaynaklarını ve
  görsel üretimini seçer.

## 2. Sohbet

### 2.1 Soru sorma

Sorunuzu yazma kutusuna yazıp **Enter**'a basın. Yeni satıra geçmek için **Shift+Enter** kullanın. Kod
yapıştırabilir, dosya ekleyebilirsiniz ([§3](#3-dosya-ve-görsel-ekleme)).

Yanıt gelirken yazılır. Bitmesini beklemeden **Durdur** düğmesiyle kesebilirsiniz.

### 2.2 Efor

Efor, modelin bir soru üzerinde ne kadar uğraşacağını belirler.

| Efor | Ne zaman | Süre |
|------|----------|------|
| **Hızlı** | Kısa soru-cevap, küçük düzeltme, özetleme | Saniyeler |
| **Normal** | Günlük iş: kod açıklama, hata arama, örnek kod | Birkaç saniye – 1 dakika |
| **Yüksek** | Zor hata, tasarım kararı, uzun kod | Dakikalar |
| **Derin** | En zor işler; en güvenilir model, sınırsız düşünme | Uzun sürebilir |

Hangi model kullanılırsa kullanılsın, efor arttıkça yanıt daha düşünülmüş ama daha yavaş olur. Önce **Normal** ile
başlayın; yetmezse **Yüksek**'e geçin.

Bir efor düğmesi soluksa, o efor için şu an çalışan bir model yoktur. Model hâlâ yükleniyor olabilir; birkaç dakika
sonra yeniden deneyin.

### 2.3 Model seçimi

Efor düğmelerinin yanındaki liste **Otomatik** konumundadır: model, efora göre seçilir. Belirli bir modeli denemek
isterseniz listeden seçebilirsiniz.

![Model seçici](img/model-secici.png)

Kendi yapay zekâ hizmetinizi eklediyseniz modelleri listede **Kendi hizmetiniz** başlığı altında görünür
([§5.11](#511-kendi-yapay-zekâ-hizmetinizi-ekleme)).

### 2.4 Mesajlarla yapılabilecekler

![Mesaj işlemleri](img/mesaj-islemleri.png)

Sorunuzun altında:

- **Kopyala:** soruyu panoya kopyalar.
- **Düzenle:** soruyu değiştirip yeniden gönderir. O sorudan sonraki bütün mesajlar silinir ve sohbet oradan yeniden
  sürer.

  ![Soruyu düzenleme](img/soru-duzenleme.png)

- **Sil:** soruyu ve yanıtını sohbetten siler. Onay ister; geri alınamaz.

Yanıtın altında:

- **Kopyala:** yanıtı panoya kopyalar.
- **Yeniden üret:** aynı soruya yeni bir yanıt üretir. Yalnızca son yanıtta görünür.
- **Word:** yanıtı Word belgesi (.docx) olarak indirir. Başlıklar, listeler, tablolar ve kod korunur.
- **Excel:** yanıtta tablo varsa tabloları Excel dosyası (.xlsx) olarak indirir.
- **Sil:** yalnızca bu yanıtı siler.

### 2.5 Sohbet geçmişi

Sohbetler sunucuda saklanır ve **bilgisayarınızın kimliğine** bağlıdır. Yonga'yı açmanız yeterlidir: sohbetleriniz ve
ajan oturumlarınız kendiliğinden listelenir. Her bilgisayar yalnızca kendi sohbetlerini görür.

Kimlik, Yonga'nın bu bilgisayarda bir kez ürettiği bir anahtardır (`%USERPROFILE%\.yonga\istemci.json`). Kurulum
yapılmamış bilgisayarlarda tarayıcıda saklanır. IP adresiniz değişse de geçmişiniz kaybolmaz. Anahtar yalnızca
geçmişin kime ait olduğunu söyler; bağlanma iznini yine yöneticinin erişim listesi verir.

### 2.6 Sıra bekleme

Sunucudaki modeli birden çok kişi kullanıyorsa istekler sıraya girer. Beklerken yazma kutusunun üstünde sıranız
görünür:

![Sıradaki sohbet](img/sohbet-kuyruk.png)

- Soldaki dolu kare çalışan isteği, numaralı kareler bekleyenleri gösterir. Sizinki **siz** yazar.
- Diğer isteklerin kime ait olduğu görünmez.
- Beklemekten vazgeçerseniz kare düğmeyle durdurun. Sohbet sayfasından ayrılırsanız istek iptal olur.
- Kendi hizmetinizin modelleri sıraya girmez.

## 3. Dosya ve görsel ekleme

Yazma kutusundaki **ataç** düğmesiyle dosya ekleyebilirsiniz. Dosyayı pencereye sürükleyip bırakmak ya da
yapıştırmak (Ctrl+V) da olur.

### 3.1 Desteklenen dosyalar

| Tür | Örnek |
|-----|-------|
| Belgeler | PDF, Word (.docx), Markdown, düz metin |
| Tablolar | Excel (.xlsx), CSV, TSV |
| Yapılandırılmış veri | XML, SVD (register tanımları), JSON, HTML |
| Kaynak kodu | .c, .h, .cpp, .hpp, .s, .ld, CMakeLists.txt, Makefile ve diğer metin dosyaları |
| Görseller | PNG, JPEG. GIF, BMP, WebP, AVIF ve SVG'yi tarayıcı kendisi çevirir. HEIC ve TIFF'i önce PNG ya da JPEG olarak kaydedin. |

Sınırlar:

- Bir dosya en çok **100 MB**, bir görsel en çok **20 MB** olabilir.
- Model bir sohbette en son eklenen **4 görseli** görür. Daha eski görseller yalnızca adlarıyla anılır. Çok sayıda
  görselle çalışacaksanız yeni bir sohbet açın.
- Eklediğiniz dosya **yalnızca o sohbette** kullanılır. Ekip kütüphanesine girmez.

### 3.2 Belge ekleme

PDF, Word ya da Excel ekleyip sorunuzu sorun. Örnek:

> Ekteki ölçüm tablosunda hangi kanallar sınır değerin dışında? Sonucu tablo olarak ver.

![PDF ve Excel ekli soru](img/ek-pdf-excel.png)

Büyük belgelerde model belgenin tamamını aynı anda göremeyebilir. O zaman soruyla ilgili bölümler seçilir. Yüzlerce
sayfalık ve sık kullanılan belgeler için [belge kütüphanesi](#4-belge-kütüphanesi) daha uygundur.

### 3.3 Görsel ekleme

Model görselleri anlayabilir: blok diyagram, devre şeması, osiloskop ekranı, hata iletisinin ekran görüntüsü.

> Bu blok diyagramda hangi bloklar SPI üzerinden haberleşiyor?

![Görsel ekli soru](img/ek-gorsel-anlama.png)

## 4. Belge kütüphanesi

Belge kütüphanesi, ekibin ortak belgelerinin durduğu yerdir: datasheet, başvuru kılavuzu (reference manual), errata,
kodlama standardı. Belgeler bir kez yüklenir, herkes kullanır.

### 4.1 Kütüphaneden yararlanarak soru sorma

1. Yazma kutusunun altındaki **Kaynaklar** düğmesine basın.
2. Kullanmak istediğiniz koleksiyonları işaretleyin.

   ![Kaynak seçimi](img/kaynak-secici.png)

3. Sorunuzu sorun. Yonga seçili belgelerde soruyla ilgili bölümleri bulur ve modele verir.
4. Yanıtta `[1]`, `[2]` gibi alıntılar görünür. Yanıtın altındaki **Kaynaklar** listesi, her alıntının hangi belgenin
   hangi sayfasından geldiğini gösterir.

![Kaynaklı yanıt](img/kaynakli-yanit.png)

- **Alıntılanmayan N parça:** bulunan ama yanıtta kullanılmayan bölümleri açar. Yanıt eksik görünüyorsa buraya bakın.
- **"Seçili koleksiyonlarda ilgili parça bulunamadı."** Sorunuzu belgedeki terimlerle yeniden yazın. Örneğin "seri
  port hızı" yerine "USART baud rate" ya da `USART_BRR` deyin.

Seçtiğiniz koleksiyonlar sonraki sorularda da seçili kalır. Kaynak istemiyorsanız işaretleri kaldırın.

### 4.2 Belge yükleme (yöneticiler)

Koleksiyon oluşturmak ve belge yüklemek yönetici işidir: **Yönetim → Dokümanlar**.

![Yönetim → Dokümanlar](img/yonetim-dokumanlar.png)

1. **Kimlik** (kısa ad, örneğin `stm32f4`), **Ad** (örneğin "STM32F4 dokümanları") ve **Açıklama** girip **Oluştur**'a basın.
2. Koleksiyonu açın ve **Dosya seç…** ile belgeleri yükleyin. Belgeler parçalara bölünüp aranabilir hâle getirilir.
   Büyük belgelerde bu birkaç dakika sürebilir.
3. **Arama testi** bölümünde bir soru yazıp hangi parçaların bulunduğuna bakın. Böylece kütüphanenin işe yarayıp
   yaramadığını hemen görürsünüz.

   ![Arama testi](img/dokumanlar-arama-testi.png)

Koleksiyonları konuya göre ayırın: bir mikrodenetleyici ailesi, bir protokol, kurum standartları gibi. Soruyla
ilgisiz koleksiyonlar arama sonuçlarını bulandırır.

## 5. Kodlama ajanı

Kodlama ajanı, bilgisayarınızdaki bir proje klasöründe çalışan yardımcıdır. Kodu okur, dosyaları düzenler, projeyi
derler, statik analiz ve test çalıştırır. Düşünmek için sunucudaki modeli kullanır, ama dosyalarınız
bilgisayarınızda kalır.

Ajan yalnızca **seçtiğiniz klasörün içinde** çalışır. Yaptığı her değişiklik geri alınabilir.

### 5.1 Ajanı açma

Ajan, Yonga kurulu bilgisayarda çalışır ([Kurulum Kılavuzu §7](KURULUM-KILAVUZU.md#7-kurulum-c-geliştirici-bilgisayarı)).
Terminal açmanız gerekmez. Şu yollardan biri yeter:

- Web arayüzünde **Ajan** sekmesine basın. Ajan açıksa sayfa kendiliğinden ona geçer. Kapalıysa **Yerel ajanı
  başlat** düğmesi çıkar; tarayıcı bir kez izin sorar, onaylayın.
- **Başlat menüsü → Yonga.** Tarayıcıda ajanın arayüzü açılır.

Ajan, Windows oturumunuz açılınca arka planda kendiliğinden başlar. İstemezseniz **Bu bilgisayar → Windows ile
başlat** anahtarını kapatın.

Ajanın arayüzü sizin bilgisayarınızda çalışır (`http://127.0.0.1:8781`), çünkü ajanın dosyalarınıza erişmesi gerekir.
Önceki ajan oturumlarınız ve sohbetleriniz burada da listelenir.

### 5.2 Klasör seçme

![Ajan ana ekranı](img/ajan-ana.png)

1. **Hangi klasörde çalışalım?** kutusunda **Klasör seç…** (Windows penceresi) ya da **Gözat** (sayfa içinde) ile proje
   klasörünüzü seçin. Yolunu yazıp **Kullan**'a da basabilirsiniz. Önceki klasörler **Son klasörler** listesinde durur.
2. Ajan projeyi inceler ve bir **proje kartı** gösterir:
   - **Derleme:** projeyi nasıl derleyeceği. CMakeLists.txt ya da Makefile varsa kendisi bulur.
   - **Araçlar:** bulunan derleyici ve analiz araçları; eksikler sarı renkte yazar.
3. Derleme komutu bulunamadıysa **YONGA.md oluştur** düğmesine basın ([§5.7](#57-yongamd-projeyi-ajana-tanıtma)).

### 5.3 Görev verme

Görevinizi yazma kutusuna yazın. Ne kadar açık yazarsanız sonuç o kadar iyi olur:

> uart.c içindeki halka tamponda taşma hatası var: tampon dolunca en eski bayt yerine yeni bayt kayboluyor. Hatayı bul,
> düzelt ve projeyi derle.

Göndermeden önce üç şeyi seçin:

**Mod** (ajan ne kadar serbest?):

| Mod | Ne yapar | Ne zaman |
|-----|----------|----------|
| **Sor** | Her dosya değişikliğinden ve komuttan önce onayınızı ister | Varsayılan; ajanı tanırken her zaman |
| **Otomatik** | Sormadan uygular. Tehlikeli komutları yine sorar. | Güvendiğiniz, sınırları belli işlerde |
| **Plan** | Hiçbir şeyi değiştirmez, yalnızca okur ve plan önerir | Tanımadığınız kodu anlamak, iş planlamak |

**Efor:** sohbetteki gibi ([§2.2](#22-efor)). Büyük işler için Yüksek ya da Derin.

**Model:** Otomatik bırakın.

#### Göreve dosya ve bağlam ekleme

Ajana neye bakacağını göstermenin iki yolu vardır:

| Ne | Nasıl | Ne zaman |
|----|-------|----------|
| **Dışarıdan dosya** (kılavuz PDF'i, ölçüm tablosu, şema, ekran görüntüsü) | **Ataç** düğmesi, sürükleyip bırakma ya da Ctrl+V | Dosya proje klasöründe değilse |
| **Projedeki dosya ya da klasör** | Yazarken **@** ve adın birkaç harfi; listeden Enter ile seçin | Hangi koddan söz ettiğinizi göstermek için |

> @src/uart.c dosyasını ekteki kılavuz ve bağlantı şemasıyla karşılaştır: alıcı tampon boyu, baud ve bağlantı uyumlu mu?

![Dosya, görsel ve @ ile verilen görev](img/ajan-ekler.jpg)

`@` yazım biçimleri:

| Yazım | Ajana giden |
|-------|-------------|
| `@src/uart.c` | Dosyanın içeriği |
| `@src/uart.c#16-20` | Yalnızca 16–20. satırlar (PDF'te sayfalar) |
| `@src/` | Klasörün dosya listesi |
| `@"yeni sürücü/uart.c"` | Adında boşluk olan yol |

- Desteklenen dosya türleri sohbettekiyle aynıdır ([§3.1](#31-desteklenen-dosyalar)). Bir dosya en çok 100 MB, bir
  görsel en çok 10 MB olabilir. Bir mesajda en çok 20 ek, 4 görsel verilir.
- Dosya bağlama sığmazsa baştan sığdığı kadarı verilir. Ajan gerisini kendisi okur.
- Eklediğiniz dosyanın bir kopyası projenin `.yonga` klasöründe durur ve oturumu silince silinir. Bu klasör git'e girmez.
- Görselleri görsel anlayan bir model okur. Sunucuda böyle bir model yoksa ajan bunu yazar, işin kalanı sürer.

### 5.4 İzin kartı

**Sor** modunda ajan bir dosyayı değiştirmeden ya da komut çalıştırmadan önce sorar. Kartta değişikliğin kendisi
görünür: silinen satırlar kırmızı, eklenenler yeşil.

![İzin kartı](img/ajan-izin.png)

- **Onayla:** yalnızca bu değişikliğe izin verir.
- **Oturum boyunca bu dosyaya izin ver:** bu oturumda aynı dosyadaki değişiklikler için bir daha sormaz.
- **Tümüne onay:** bu oturumda bir daha sormaz (Otomatik moda geçer).
- **Reddet:** değişikliği uygulamaz. Yanındaki kutuya nedenini yazarsanız ajan ona göre başka bir yol dener. Örneğin
  "Bu fonksiyonun imzasını değiştirme, başka dosyalar kullanıyor."

### 5.5 Turun sonu: derlendi mi?

Ajan işini bitirince bir özet yazar. Özetin yanında bir rozet görünür:

| Rozet | Anlamı |
|-------|--------|
| **derlendi** | Son değişiklikten sonra proje başarıyla derlendi |
| **derleyici hatası var** | Derleme denendi, hata var |
| **derlenmedi** | Bu turda değişen kod derlenmedi; doğrulanmadı |

![Tur sonu](img/ajan-sonuc.png)

> **Rozete güvenin, modelin cümlesine değil.** Model bazen "derleme hatası yok" yazar ama derlemeyi hiç çalıştırmamıştır.
> Rozet, Yonga'nın kendi kaydına bakar. **derlenmedi** görüyorsanız projeyi kendiniz derleyin ya da ajana "derle"
> deyin. Derleme komutu tanımlı değilse YONGA.md'ye ekleyin ([§5.7](#57-yongamd-projeyi-ajana-tanıtma)).

### 5.6 Geri alma

Turun sonundaki **Geri al** düğmesi, o turda yapılan bütün dosya değişikliklerini geri alır. Daha eski bir turda
**Bu turdan itibaren geri al** yazar: o tur ve sonrasındaki değişiklikler geri alınır.

Ajandan sonra bir dosyayı siz de değiştirdiyseniz geri alma o dosyaya dokunmaz ve bunu bildirir. Böylece sizin
emeğiniz kaybolmaz. Komut satırında `yonga geri-al --zorla` o dosyayı da geri alır.

Büyük işlerden önce projenizi Git ile kaydetmeniz (commit) yine de iyi bir alışkanlıktır.

### 5.7 YONGA.md: projeyi ajana tanıtma

YONGA.md, proje klasörünün kökünde duran kısa bir metin dosyasıdır. Ajan her oturumda önce bunu okur. İçine şunları
yazın:

- Proje ne yapıyor, hangi mikrodenetleyici, hangi derleyici.
- **Derleme ve test komutları.**
- Uyulması gereken kurallar: kodlama standardı, dokunulmaması gereken dosyalar, dinamik bellek yasağı gibi.

Taslağını ajan oluşturur: proje kartındaki **YONGA.md oluştur** düğmesi ya da komut isteminde `yonga init`. Sonra
Not Defteri ile düzenleyin. Örnek:

```markdown
# Motor sürücü kartı yazılımı

STM32F407, arm-none-eabi-gcc 13, FreeRTOS. Kod MISRA C:2012'ye uymalı.

## Komutlar
- derleme: cmake --build build
- test: ctest --test-dir build-host

## Kurallar
- malloc/free kullanma; statik bellek havuzu var (mem_pool.c).
- drivers/vendor/ altındaki üretici dosyalarını değiştirme.
```

### 5.8 Uzun işler (arka plan işi)

Saatler sürecek işler için (örneğin bir modülün baştan yazılması ve testleri) yazma kutusunun yanındaki **arka plan
işi** kutusunu işaretleyin ve bir **süre sınırı** seçin. İş, tarayıcıyı ya da bilgisayarın ekranını kapatsanız da sürer.
Arka plan işinde soru sorulamadığı için ajan Otomatik modda çalışır (Plan seçiliyse salt okunur kalır). Sunucu
kısa süre kapanırsa iş 30 dakikaya kadar bekler, sunucu dönünce kaldığı yerden sürer.

Aynı işi komut satırından da başlatabilirsiniz:

```powershell
yonga is baslat "Zamanlayıcı modülünü yeniden yaz ve birim testlerini ekle" --efor derin --sure 8sa
```

| Komut | Ne yapar |
|-------|----------|
| `yonga is liste` | İşleri listeler |
| `yonga is izle <kimlik>` | İşin ilerlemesini canlı gösterir |
| `yonga is durum <kimlik>` | Kısa durum |
| `yonga is durdur <kimlik>` | İşi durdurur |
| `yonga is devam <kimlik>` | Durmuş işi sürdürür |

İş bitince (ya da durunca) proje klasöründe `.yonga\isler\<kimlik>\rapor.md` dosyasına bir rapor yazılır. İşin
yaptığı değişiklikler de geri alınabilir.

### 5.9 Komut satırından kullanım

Arayüz yerine komut istemini tercih ederseniz, proje klasörüne geçip `yonga` yazın:

```powershell
cd C:\Projeler\motor-surucu
```

```powershell
yonga
```

Görevinizi yazıp Enter'a basın. Ajan izin isterken şunları sorar:

```
[e] evet   [o] bu dosyaya oturum boyunca   [t] tümüne evet (otomatik mod)   [h] hayır
```

Oturumun içinde kullanılabilen komutlar:

| Komut | Ne yapar |
|-------|----------|
| `/mod sor`, `/mod otomatik`, `/mod plan` | Modu değiştirir |
| `/efor hizli` … `/efor derin` | Eforu değiştirir |
| `/model` | Modelleri listeler ya da birini seçer |
| `/geri-al` | Son turun değişikliklerini geri alır |
| `/baglam` | Modelin belleğinin ne kadarının dolduğunu gösterir |
| `/oturumlar`, `/devam <kimlik>`, `/yeni` | Oturumlar arasında geçiş |
| `/cikis` | Çıkar |

**Ctrl+C** çalışan ajanı durdurur.

Tek seferlik görev de verebilirsiniz:

```powershell
yonga "src/can.c dosyasındaki uyarıları temizle" --mod otomatik --efor normal
```

Önceki oturumdan devam etmek için `yonga --devam`. Bütün seçenekler için `yonga --yardim`.

### 5.10 Kod inceleme

Ajan, hiçbir şeyi değiştirmeden kod inceleyebilir ve bulguları listeler (dosya, satır, tür, gerekçe):

```powershell
yonga incele src\uart
```

Son commit'ten bu yana yaptığınız değişiklikleri incelemek için (proje bir Git deposu olmalı):

```powershell
yonga incele --diff
```

### 5.11 Kendi yapay zekâ hizmetinizi ekleme

OpenCode'da bir ayar dosyasıyla (JSON) kullandığınız yapay zekâ hizmeti Yonga'da da model olarak kullanılabilir. Aynı
dosyayı sayfaya bırakmanız yeterlidir. İstekler sunucuya uğramaz, sizin bilgisayarınızdan gider.

1. Sol alttaki **Bu bilgisayar** sayfasını açın.
2. `opencode.json` dosyanızı sayfaya sürükleyip bırakın. **Dosya seç** ya da **Metin yapıştır** da kullanılabilir.
3. Yonga dosyada bulduklarını gösterir: hizmetin adresi, modeller, API anahtarının durumu. Henüz bir şey kaydedilmez.
4. Dosyanın nasıl kullanılacağını seçin:
   - **Yonga'ya uyarla** (önerilen): Yonga hizmete kendisi bağlanır. OpenCode'un kurulu ya da açık olması gerekmez.
   - **Olduğu gibi kullan**: istekler bilgisayarınızdaki OpenCode ile gider. OpenCode kurulu olmalıdır.
5. Anahtar dosyada yoksa kutuya yazın, **Ekle**'ye basın.
6. Listede adının yanında **hazır** yazmalıdır. **Dene** kısa bir soru gönderip yanıtı gösterir.
7. Sohbette ya da ajanda model listesinden **Kendi hizmetiniz** altındaki modeli seçin.

![OpenCode ayarını bırakma](img/hizmet-onizleme.png)

Hizmet kullanılamıyorsa Yonga bunu soru sormadan önce söyler. Uyarı bu sayfada, sohbette ve ajanda yazma kutusunun
üstünde çıkar:

| Yazan | Anlamı | Ne yapmalı |
|-------|--------|------------|
| açık değil | Hizmet bu bilgisayardaki bir program ve şu an çalışmıyor | Programı başlatın, **Yeniden bak**'a basın |
| ulaşılamıyor | İnternetteki ya da kurum ağındaki hizmet yanıt vermiyor | Ağ bağlantısını denetleyin |
| anahtar sorunu | API anahtarı yok ya da hizmet kabul etmedi | **Ayarlar**'dan anahtarı yenileyin |
| kurulu değil | "Olduğu gibi kullan" seçili ama OpenCode kurulu değil | Dosyayı yeniden bırakıp **Yonga'ya uyarla**'yı seçin |

Bilmeniz gerekenler:

- Hizmet çalışmazsa yalnızca o yanıt hata verir. Yonga kendiliğinden başka bir modele geçmez; listeden sunucu modelini
  seçip aynı oturumda sürdürebilirsiniz.
- Ajanda dosya okuma, yazma ve komut çalıştırma yine Yonga'nın izin kurallarıyla yapılır.
- Bu modellerle yapılan sohbetler sunucuda değil, bilgisayarınızda saklanır ve listede **yerel** yazar. Bu sohbetlerde
  dosya eki, belge kütüphanesi ve görsel üretimi yoktur.
- Ayarlar ve API anahtarları yalnızca bu bilgisayardadır: `%USERPROFILE%\.yonga\cli.json`. Anahtar ekrana geri gelmez.
- Dosya değiştiyse yenisini bırakın; aynı adlı kayıt güncellenir.
- Bazı hizmetler OpenAI uyumlu değildir (Anthropic, Google gibi paketler). Önizleme bunu söyler; o durumda yalnızca
  **Olduğu gibi kullan** seçilebilir.

**Komut satırı araçları.** Bilgisayarınızda kurulu Claude Code, Codex, Gemini, Qwen Code, OpenCode ya da Ollama da model
olarak açılabilir: sayfanın altındaki **Komut satırı aracını elle ekle** bölümünde aracın anahtarını açın ve **Dene**'ye
basın. Ollama'nın varsayılan bağlamı ajan için küçüktür (4096 token); Ollama'yı `OLLAMA_CONTEXT_LENGTH=32768` ortam
değişkeniyle başlatın.

> **Dikkat:** İnternetteki bir hizmeti eklerseniz sorularınız ve ajanın okuduğu dosyalar o hizmete gider. Önizlemedeki
> adresi kontrol edin; kurum kurallarınıza uymuyorsa eklemeyin. Sunucu modelleri verinizi kurum içinde tutar.

## 6. Görsel üretimi

Sohbet ekranındaki **Görsel** düğmesi metinden görsel üretir. Sunum, belge ya da arayüz taslağı için uygundur. Bu
özellik sunucuda görsel modeli kuruluysa görünür.

![Üretilen görsel](img/gorsel-uretimi.png)

1. **Görsel** düğmesine basın. Yazma kutusu görsel tarifine dönüşür.
2. Görseli tarif edin. Türkçe yazabilirsiniz: konu, ortam, ışık, üslup. Örnek: "Ahşap bir çalışma masasında
   osiloskop ve geliştirme kartı, yumuşak gün ışığı, fotoğraf gerçekçiliğinde."
3. **Boyut** seçin: Kare (1024×1024), Yatay (1216×832), Dikey (832×1216), Geniş (1344×768) ya da Küçük (768×768,
   daha hızlı).
4. **istemi iyileştir** işaretliyse tarifiniz önce dil modeliyle ayrıntılı bir görsel tarifine çevrilir. Genellikle
   daha iyi sonuç verir. Tarifinizin olduğu gibi kullanılmasını istiyorsanız işareti kaldırın.
5. Enter'a basın. Süre ekran kartına ve boyuta bağlıdır; en hızlısı Küçük boyuttur. Görsel hazır olunca sohbette
   görünür ve indirilebilir.

Görsel üretilirken dil modeli kısa süre bellekten çıkarılabilir. O sırada sohbet yanıtları biraz gecikebilir.

## 7. Yönetim bölümü (yöneticiler için)

Yönetim bölümü yalnızca yönetici rolündeki bilgisayarlarda ve parolayla açılır. Sekmeler:

| Sekme | Ne için |
|-------|---------|
| **Erişim** | Hangi bilgisayarların bağlanabileceği; kullanıcı ya da yönetici rolü |
| **Modeller** | Model sunucuları ve her eforun hangi modeli kullandığı |
| **İzleme** | İşlemci ve ekran kartının kullanımı, sıcaklığı, gücü; RAM ve VRAM; isteğe bağlı güç sınırı |
| **İş kuyruğu** | O an çalışan ve bekleyen istekler, kimden geldikleri, bekleme ve çalışma süreleri, son biten istekler |
| **Sunucu** | Donanım; model motorlarını yeniden başlatma, model yükleme/boşaltma, günlükler |
| **Dokümanlar** | Belge kütüphanesi: koleksiyonlar, yükleme, arama testi |
| **Denetim** | Kim, ne zaman, ne yaptı |
| **Sistem** | Sürüm, yedekler (**Şimdi yedekle**), sistem istemi, yönetici parolası |

Ayrıntısı [Kurulum Kılavuzu §8](KURULUM-KILAVUZU.md#8-kurulumdan-sonraki-ilk-ayarlar)'dedir.

### 7.1 Kadranlı izleme ekranı

![İzleme ekranı](img/yonetim-izleme.png)

Kadranlar iki saniyede bir yenilenir; altlarındaki çizgi son iki dakikayı gösterir. Bir değer ölçülemiyorsa kadranda
**—** ve nedeni yazar. Birçok bilgisayar işlemci sıcaklığını Windows'a bildirmez; o zaman "bu bilgisayar bildirmiyor"
görürsünüz.

**Güç sınırı isteğe bağlıdır ve kapalı başlar.** Kaydırıcıya dokunmadıkça Yonga hiçbir güç ayarını değiştirmez.

- Kaydırıcıyı çekip bırakınca sınır uygulanır ve rozet **etkin** olur.
- **Sınırı kaldır** önceki değere döner.
- İşlemcide yüzde seçilir. %100'ün altında işlemcinin turbo hızı kapanır; ekran kartına sığmayan modeller yavaşlar.
- Ekran kartında watt seçilir. Dizüstü ekran kartlarının çoğu bunu desteklemez; o zaman kaydırıcı yerine
  **desteklenmiyor** yazar.
- "Yetki yok" yazarsa sunucuda bir yöneticinin bir kez çalıştırması gereken komut ekranda görünür
  ([Kurulum Kılavuzu §8.6](KURULUM-KILAVUZU.md#86-güç-sınırı-isteğe-bağlı)).

### 7.2 İş kuyruğu

![İş kuyruğu](img/yonetim-kuyruk.png)

Her model sunucusunun ayrı bir sırası vardır. Tabloda isteğin hangi bilgisayardan geldiği, türü (sohbet, ajan, arka plan
işi, görsel, API), modeli, bekleme ve çalışma süresi görünür. Beklemenin nedeni satırın altında yazar. Arka plan işleri
sohbet ve ajan isteklerinin arkasında bekler. Alttaki **Son biten istekler** listesi sunucu yeniden başlayınca sıfırlanır;
kalıcı kayıt **Denetim** sekmesindedir.

## 8. Verimli ve güvenli kullanım

### 8.1 Yanıtları denetleyin

Yonga'nın modelleri güçlüdür, ama **yanılabilir**. Özellikle küçük modeller (Hızlı efor ve küçük katmanlar) gözden
kaçırabilir. Kendi denemelerimizden iki örnek:

- Bir halka tampon kodunda sınır hatası (`>` yerine `>=` olması gereken bir karşılaştırma) vardı. Küçük model kodu
  inceledi ve bu satırı "doğru" diye değerlendirdi.
- Ajan, derlemeyi hiç çalıştırmadan "derleme hatası yok" yazdı. Rozet ise doğru olarak **derlenmedi** gösterdi.

Bu yüzden:

- Ajanın değişikliklerini izin kartında okuyun. Onaylamadan önce anlayın.
- **derlendi** rozetini ve testleri esas alın, modelin cümlesini değil.
- Kritik kodda (kesme yordamları, güvenlik işlevleri, bellek yönetimi) Yüksek ya da Derin efor kullanın ve sonucu bir
  insan gözden geçirsin.
- Datasheet değerleri (register adresleri, zamanlama, elektriksel sınırlar) için modelin ezberine güvenmeyin. Belge
  kütüphanesini kullanın ve alıntılanan sayfaya bakın.

### 8.2 İyi soru sormak

- **Bağlam verin:** mikrodenetleyici, derleyici, RTOS, ilgili dosya adları.
- **Ne istediğinizi söyleyin:** "açıkla", "hatayı bul", "düzelt ve derle", "tablo olarak ver".
- **Büyük işi bölün:** önce Plan modunda plan isteyin, planı okuyun, sonra adım adım uygulatın.
- **Hata iletisini olduğu gibi yapıştırın.** Kendi cümlenizle özetlemeyin.

### 8.3 Kaynakları verimli kullanmak

- Sunucu tek bir ekran kartını paylaşır. Herkes Derin efor kullanırsa istekler sıraya girer. Günlük işlerde Normal
  yeterlidir.
- Uzun işleri mesai dışına arka plan işi olarak bırakabilirsiniz ([§5.8](#58-uzun-işler-arka-plan-işi)). Etkileşimli
  istekler arka plan işlerinin önüne geçer; kimse beklemez.

## 9. Sık sorulan sorular

**Verilerim dışarı gidiyor mu?**
Hayır. Yonga internete bağlanmaz. Modeller kurum içindeki sunucuda çalışır. Tek istisna sizin elinizdedir: **Bu
bilgisayar** sayfasında internetteki bir hizmeti eklerseniz, o modeli seçtiğiniz konuşmalar o hizmete gider
([§5.11](#511-kendi-yapay-zekâ-hizmetinizi-ekleme)). Siz eklemeden hiçbiri kullanılmaz.

**Sohbetlerimi başkaları görebilir mi?**
Web arayüzünde her bilgisayar yalnızca kendi sohbetlerini görür. Sohbetler sunucuda saklanır ve yedeklenir.

**Sohbet geçmişim kayboldu.**
Sohbetler bilgisayarınızın kimliğine bağlıdır ([§2.5](#25-sohbet-geçmişi)). Yonga kurulu değilse kimlik tarayıcıda
durur: tarayıcı verileri silindiyse ya da başka bir tarayıcı kullanıyorsanız ve IP adresiniz de değiştiyse eski sohbetler
listede görünmez, ama sunucuda durur. `%USERPROFILE%\.yonga\istemci.json` dosyasını silmeyin.

**Yanıt neden yavaş?**
Ağır efor seçmiş olabilirsiniz ya da başka biri sunucuyu yoğun kullanıyordur; sıranız yazma kutusunun üstünde görünür
([§2.6](#26-sıra-bekleme)). Kısa sorular için Hızlı ya da Normal efor seçin.

**Ajan neden "derlenmedi" diyor?**
Ya o turda derleme yapılmadı ya da ajan projeyi nasıl derleyeceğini bilmiyor. YONGA.md'ye derleme komutunu yazın
([§5.7](#57-yongamd-projeyi-ajana-tanıtma)).

**Ajan bir dosyayı bozdu.**
Turun sonundaki **Geri al** düğmesine basın ya da komut isteminde `yonga geri-al` yazın.

**Ajan "Gateway'e ulaşılamıyor" diyor.**
Sunucu kapalı ya da ağda sorun var. Ajan yaklaşık 2 dakika yeniden dener. Yaptığı iş kaybolmaz; sunucu düzelince
`yonga --devam` ile sürdürün. Sorun sürerse yöneticinize haber verin.

**"Bu bilgisayarın erişim izni yok" yazıyor.**
Sayfada yazan IP adresini yöneticinize iletin.

**Yeni sürüm var uyarısı çıkıyor.**
Komut isteminde `yonga guncelle` yazın. Yeni sürüm sunucudan alınır.

**Hangi dilde soru sorabilirim?**
Türkçe ve İngilizce iyi çalışır. Kod içi adlar ve teknik terimler İngilizce kalabilir.
