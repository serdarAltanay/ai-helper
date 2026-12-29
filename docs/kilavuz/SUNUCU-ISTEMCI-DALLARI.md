# Ayrı Sunucu ve Geliştirici Bilgisayarı: `server` ve `client` Dalları

Bu kılavuz, Yonga'yı bir **sunucuya** ve ona bağlanan **geliştirici bilgisayarlarına** ayrı ayrı kurmak içindir. Her
bilgisayar yalnızca kendi dalını indirir; öteki tarafın bağımlılıkları inmez ve kurulmaz.

| | `server` dalı | `client` dalı |
|---|---|---|
| Nereye kurulur | Modellerin çalışacağı tek bilgisayar | Her geliştirici bilgisayarı |
| Ne kurar | Sunucu (Gateway), web arayüzü, model motoru, modeller | Kodlama ajanı, derleme ve analiz araçları |
| Depoyla gelen bağımlılıklar | Node, npm paketleri, VC++, llama.cpp + CUDA, görsel üretimi, iki küçük model | Node, npm paketleri, VC++, clang/cmake/ninja/cppcheck/python/qemu |
| Depoda olmayan | Büyük modeller (`modelleri-indir.bat` ile iner) | — |
| İndirme | yaklaşık 2 GB | yaklaşık 0,4 GB |
| Yönetici hakkı | Gerekir | Gerekmez |
| Kurulum yeri | `C:\Yonga` | `%LOCALAPPDATA%\Programs\Yonga` |

**Sunucu ve ajan aynı bilgisayarda olacaksa** bu dalları değil, `main` ya da `modeller-elle` dalını kullanın
([Kurulum Kılavuzu §5](KURULUM-KILAVUZU.md#5-kurulum-a-tek-bilgisayar)). `server` ve `client` dalları başka bir rol
istenirse hiçbir şey kurmadan durur ve doğru dalı söyler.

Uygulamanın kendisi bütün dallarda aynıdır ve aynı sürüm numarasını taşır.

## 1. Dalları indirme

İnternetli bir Windows bilgisayarda, her dal kendi klasörüne:

```powershell
git clone --depth 1 -b server https://github.com/serdarAltanay/ai-helper.git C:\Yonga-Server
```

```powershell
git clone --depth 1 -b client https://github.com/serdarAltanay/ai-helper.git C:\Yonga-Client
```

`--depth 1` önemlidir: yalnızca dalın son hâlini indirir. Yazmazsanız deponun bütün geçmişi (2,3 GB), öteki dalın dosyalarıyla
birlikte iner.

Klasörleri internetsiz bilgisayarlara USB diskle ya da ağ paylaşımıyla götürün. Kısa bir yola koyun (`C:\Yonga-Server`
gibi); uzun yollar Windows'ta sorun çıkarır.

## 2. Sunucu

1. **Büyük modelleri indirin** (internetli bilgisayarda). Katman, sunucunun ekran kartına göre seçilir
   ([Kurulum Kılavuzu §4.2](KURULUM-KILAVUZU.md#42-büyük-modelleri-indirme)):

   ```powershell
   C:\Yonga-Server\modelleri-indir.bat --katman K1.5 --hedef E:\modeller
   ```

   Model dosyaları (GGUF) elinizde zaten varsa bu adımı atlayın.

2. **Kurun** (sunucuda):

   ```powershell
   C:\Yonga-Server\kur.bat --model-yolu E:\modeller
   ```

   Rol sorulmaz. Sihirbaz kurulum klasörünü, bağlanabilecek ağları ve yönetici parolasını sorar. Windows yönetici onayı
   isterse "Evet" deyin. Sorular tek tek [Kurulum Kılavuzu §6](KURULUM-KILAVUZU.md#6-kurulum-b-sunucu)'dadır; oradaki
   rol sorusu (2) bu dalda yoktur.

3. **Adresi not edin.** Kurulumun sonunda geliştirici bilgisayarlarında kullanılacak komut yazılır:

   ```
   Geliştirici bilgisayarlarında (deponun "client" dalından):
     kur.bat --sunucu http://YONGA-SUNUCU:8780
     (ad çözülmüyorsa IP ile: http://192.168.1.10:8780)
   ```

4. **Denetleyin.** Sunucuda <http://localhost:8780> → **Yönetim** → **Sunucu**: motorların durumu **çalışıyor**
   olmalıdır.

Katalogda olmayan bir modeli ana model yapmak için: `C:\Yonga\yonga-kurulum modeller-ekle --model ana="D:\...\model.gguf"`
([Kurulum Kılavuzu §10.3](KURULUM-KILAVUZU.md#103-hazır-model-dosyalarıyla-çalışma-modeller-elle-dalı)). `server` dalı
hem hazır GGUF dosyalarını hem de imzalı model paketini kabul eder.

## 3. Geliştirici bilgisayarı

1. **Kurun.** Adresi sunucu kurulumunun sonundan alın:

   ```powershell
   C:\Yonga-Client\kur.bat --sunucu http://YONGA-SUNUCU:8780
   ```

   `kur.bat`'a çift tıklarsanız sihirbaz adresi sorar. Sunucu o an kapalıysa kurulum yine tamamlanır.

2. **Denetleyin.** **Yeni** bir komut istemi açın:

   ```powershell
   yonga modeller
   ```

   Liste geliyorsa bağlantı ve izin tamamdır. "Erişim izni yok" çıkarsa ekranda yazan IP adresini sunucuda
   **Yönetim → Erişim**'e ekleyin ([Kurulum Kılavuzu §8.2](KURULUM-KILAVUZU.md#82-kimler-bağlanabilir-erişim-listesi)).

3. **Başlatın.** Başlat menüsündeki **Yonga** kısayolu ya da proje klasöründe `yonga ui`.

VC++ çalışma zamanı eksikse yönetici hakkı olmadan kurulamaz; ekranda yazar. O durumda bir yönetici
`yonga-kurulum bagimliliklar --kur --teslim C:\Yonga-Client\dist\teslim` çalıştırır.

## 4. Birden çok geliştirici bilgisayarı: paketi bir kez hazırlayın

İstemciler yeni sürümü sunucudan `yonga guncelle` ile alır. Bunun çalışması için sunucunun ve istemcilerin paketleri
**aynı bilgisayarda** hazırlanmış olmalıdır: paketler, hazırlandıkları Windows hesabının imza anahtarıyla imzalanır ve
istemci yalnızca kendi kurulduğu anahtarı kabul eder.

1. `server` ve `client` klasörlerini aynı bilgisayara (örneğin sunucuya) koyun ve sunucuyu oradan kurun
   ([§2](#2-sunucu)).
2. Aynı Windows hesabıyla istemci paketini üretin. Bu komut o bilgisayara istemci kurmaz:

   ```powershell
   C:\Yonga-Client\kur.bat --yalniz-paket
   ```

3. `C:\Yonga-Client\dist\teslim` klasörünü paylaşıma ya da USB diske kopyalayın.
4. Her geliştirici bilgisayarında o klasördeki `yonga-0.7.0-win32-x64\kur.cmd` dosyasını çalıştırın:

   ```powershell
   .\kur.cmd --sunucu http://YONGA-SUNUCU:8780
   ```

Bu yol daha hızlıdır da: paket her bilgisayarda yeniden üretilmez.

Her bilgisayarda ayrı ayrı `kur.bat` çalıştırdıysanız sistem yine çalışır; yalnızca `yonga guncelle` "Paket imzası
doğrulanamadı" der ve güncelleme [§5](#5-güncelleme)'teki ikinci yolla yapılır.

## 5. Güncelleme

**Sunucu.** Depo klasörünü yenileyin (`git pull` ya da yeni kopya), paketleri üretin, sonra **yönetici** komut
isteminde güncelleyin. Klasör adındaki sürüm değişir:

```powershell
C:\Yonga-Server\kur.bat --yalniz-paket
```

```powershell
C:\Yonga\yonga-kurulum guncelle C:\Yonga-Server\dist\teslim\yonga-0.7.0-win32-x64
```

Ayrıntılar (motor, modeller, geri alma): [Kurulum Kılavuzu §11](KURULUM-KILAVUZU.md#11-güncelleme-ve-geri-alma).

**Geliştirici bilgisayarları.** Paketler aynı bilgisayarda hazırlandıysa ([§4](#4-birden-çok-geliştirici-bilgisayarı-paketi-bir-kez-hazırlayın)):

```powershell
yonga guncelle
```

Bilgisayar kendi `client` klasöründen kurulduysa klasörü yenileyin ve oradan güncelleyin:

```powershell
C:\Yonga-Client\kur.bat --yalniz-paket
```

```powershell
yonga guncelle C:\Yonga-Client\dist\teslim\yonga-0.7.0-win32-x64
```

## 6. `main` ya da `modeller-elle` ile kurulmuş sistemler

Çalışan bir kurulumu bu dallara taşımak gerekmez: kurulan uygulama aynıdır. Aynı bilgisayarda, aynı Windows hesabıyla
üretilen `server` paketi, `modeller-elle` ile kurulmuş bir sunucuyu [§5](#5-güncelleme)'teki gibi günceller.
