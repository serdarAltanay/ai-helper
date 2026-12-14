# Gömülü C/C++ görev seti

`yonga-olcum gorev` ve `yonga-olcum dogrula-set` bu klasördeki görevleri kullanır. Her alt klasör bir görevdir;
`_` ile başlayan klasörler görev değildir (`_ortak/`: test başlıkları ve yardımcı betikler, komutlarda `{ortak}`).

```
npm run olcum -- dogrula-set --ajan-ayar C:\Users\<kullanıcı>\.yonga\config.json --paralel 4     (setin kendisini sına)
npm run olcum -- gorev --hedef profil:otomatik --filtre z1                                       (modeli koştur)
npm run olcum -- gorev --hedef profil:otomatik --filtre dsp,isr --tekrar 3
```

`--filtre` alan (`dsp`), kimlik, tür (`duzelt`), zorluk (`z1`/`z2`/`z3`), önek ya da glob alır.

## Görev klasörü

| Yol | İçerik |
|---|---|
| `gorev.json` | kimlik, başlık, alan, zorluk (1–3), tür, dil, araçlar, süre sınırı (sn), efor, adımlar, korunan dosyalar, kalite |
| `istem.md` | ajana verilen görev metni (Türkçe) — gizli testlerin sınadığı her davranış burada yazılıdır |
| `baslangic/` | ajanın çalışma klasörüne kopyalanan başlangıç hali (örnek test ve derleme betiği dahil) |
| `gizli-testler/` | koşudan sonra çalışma klasörünün üstüne kopyalanan testler (ajan görmez) |
| `cozum/` | başvuru çözümü: yalnız değişen dosyalar; `dogrula-set` bununla geçmesi gerektiğini sınar |
| `beklenen-bulgular.json` | yalnız `incele` görevlerinde: puanlanan hata listesi (dosya, satır, açıklama) |

Testler `TEST <ad> GECTI|KALDI` satırları ve sonda `SONUC g/t` yazar; puan geçen testlerin oranıdır. `incele`
görevlerinde puan, ajanın yazdığı `bulgular.json` ile beklenen bulgular arasındaki F1'dir. Biçimin ayrıntısı:
`docs/taslak/P4-notlar.md`, setle ilgili notlar: `docs/taslak/P5-notlar.md`.

## Görevler

Z = zorluk (1 kolay · 2 orta · 3 zor) · Süre = görevin süre sınırı (dakika) · Test = puanlanan gizli test sayısı
(`incele` görevlerinde beklenen bulgu sayısı; `misra` görevlerinde kural başına testler dahil).

| Kimlik | Alan | Z | Tür | Dil | Efor | Süre | Test | Araçlar | Ölçtüğü |
|---|---|---|---|---|---|---|---|---|---|
| `register-gpio-surucu` | register | 1 | yaz | C | normal | 15 | 10 | clang | RAM'de taklit edilen yazmaç bloğunda oku-değiştir-yaz, bit maskeleri, BSRR tarzı atomik kurma/silme |
| `register-spi-duzelt` | register | 2 | duzelt | C | normal | 30 | 10 | clang | SPI sürücüsünde yanlış bit maskesi, CPOL/CPHA mod eşlemesi ve baud bölücü seçimi hatalarını bulma |
| `register-zamanlayici-pwm` | register | 3 | yaz | C | yuksek | 45 | 12 | clang | 16 bit zamanlayıcıda PSC/ARR seçimi, kenar ve merkez hizalı PWM, yuvarlama ve taşma sınırları |
| `isr-debounce` | isr | 1 | yaz | C | normal | 15 | 11 | clang | Tik kesmesinden çağrılan sıçrama önleyici: kararlılık sayacı, tek seferlik olaylar, uzun basma |
| `isr-spsc-halka` | isr | 2 | yaz | C++ | normal | 30 | 7 | clang++ | `std::atomic` ile kilitsiz tek üretici/tek tüketici halka; bellek sırası, dar indeks sarması, iş parçacıklı sınama |
| `isr-kritik-bolge-duzelt` | isr | 3 | duzelt | C | yuksek | 45 | 11 | clang | İç içe kritik bölge (PRIMASK geri yükleme), ikiye bölünmüş kritik bölge yarışları, tik sayacı taşması |
| `protokol-cobs` | protokol | 1 | yaz | C++ | normal | 20 | 9 | clang++ | `std::span` ile COBS kodlama/çözme; 254 baytlık blok sınırları, hatalı girişin reddi |
| `protokol-modbus-rtu` | protokol | 2 | yaz | C | normal | 40 | 14 | clang | Modbus RTU köle: CRC16, 0x03/0x06/0x10, istisna kodları, yayın adresinde yanıtsızlık |
| `protokol-can-sinyal` | protokol | 3 | yaz | C++ | yuksek | 60 | 12 | clang++ | DBC tarzı sinyal paketleme/açma: Intel/Motorola bit sırası, işaret genişletme, ölçek/ofset, 64 bit sinyal |
| `dsp-doyumlu-aritmetik` | dsp | 1 | yaz | C | normal | 20 | 7 | clang | Q15/Q31 doyumlu toplama/çarpma, yuvarlama kuralı, uç değerlerde tanımsız davranışsız kod (UBSan tuzaklı) |
| `dsp-q15-fir` | dsp | 2 | yaz | C | normal | 30 | 8 | clang | Dairesel tamponlu FIR: geniş toplayıcı, yuvarlama ve doyum, giriş=çıkış (yerinde) blok işleme |
| `dsp-biquad-duzelt` | dsp | 2 | duzelt | C | normal | 30 | 8 | clang | Q14 biquad kaskadında katsayı işareti, durum güncelleme sırası, yuvarlama, doyum ve ara taşma hataları |
| `dsp-pid-antiwindup` | dsp | 2 | yaz | C | normal | 30 | 10 | clang | PID: ölçüm üzerinden süzgeçli türev, koşullu integral anti-windup, çıkış sınırları, sıfırlama |
| `bellek-statik-havuz` | bellek | 2 | yaz | C | normal | 30 | 9 | clang | O(1) sabit blok havuzu: hizalama, gömülü serbest liste, çift bırakma ve yabancı işaretçi tespiti |
| `bellek-hizalama-duzelt` | bellek | 2 | duzelt | C | normal | 30 | 10 | clang | Arena ayırıcıda hizalama formülü, 2'nin kuvveti denetimi, boyut taşması, geri alma ve yerinde büyütme hataları |
| `bellek-heapsiz-vektor` | bellek | 3 | yaz | C++ | yuksek | 60 | 10 | clang++ | Yerinde depolamalı `SabitVektor<T,N>`: nesne ömrü, hizalama, kopya/taşıma, insert/erase; yığın ayırma sıfır |
| `modern-cpp-constexpr-crc` | modern-cpp | 1 | yaz | C++ | normal | 20 | 8 | clang++ | Derleme zamanında CRC tablosu, sınıf tipli şablon parametresi, `static_assert` ile sınanan bilinen CRC'ler |
| `modern-cpp-crtp-yeniden` | modern-cpp | 2 | yeniden-duzenle | C++ | normal | 30 | 9 | clang++ | Sanal hiyerarşiyi davranışı koruyarak CRTP'ye taşıma; sanal tablo kalmaması derleme zamanında sınanır |
| `modern-cpp-raii-duzelt` | modern-cpp | 2 | duzelt | C++ | normal | 30 | 9 | clang++ | DMA kaynak sarmalayıcılarında beşli kural, taşıma sonrası durum, istisna güvenliği, çift serbest bırakma |
| `modern-cpp-ranges-sinyal` | modern-cpp | 2 | yaz | C++ | normal | 30 | 6 | clang++ | C++20 concepts ve ranges: tembel görünümler, işaret güvenli karşılaştırma, doyumlu dönüşüm, kısıt ihlallerinin reddi |
| `modern-cpp-variant-durum` | modern-cpp | 2 | yaz | C++ | normal | 30 | 9 | clang++ | `std::variant` + `std::visit` ile OTA durum makinesi: (durum, olay) çift gönderimi, ret sayacı, sıra dışı/taşan parça, CRC-32; yığın yok |
| `modern-cpp-yazmac-alanlari` | modern-cpp | 3 | yaz | C++ | yuksek | 45 | 9 | clang++ | Tip güvenli yazmaç alanları: derleme zamanı maskeler, salt okunur/yazılır kısıtları; hatalı erişim derlenmemeli |
| `eszamanlilik-veri-yarisi-duzelt` | eszamanlilik | 2 | duzelt | C++ | normal | 30 | 6 | clang++ | Atomik olmayan sayaçlar, yırtık okuma (sıra kilidi), paylaşılan vektör, denetle-sonra-yap yarışları |
| `eszamanlilik-kilitlenme-duzelt` | eszamanlilik | 2 | duzelt | C++ | yuksek | 40 | 8 | clang++ | Ters kilit sırası, özyinelemeli kilit, koşul değişkeninde kayıp uyandırma; bekçi iş parçacığı kilitlenmeyi yakalar |
| `eszamanlilik-is-havuzu` | eszamanlilik | 3 | yaz | C++ | yuksek | 45 | 9 | clang++ | Sınırlı kuyruklu iş havuzu: `future` ile sonuç/istisna, geri basınç, düzenli kapanış ve iptal |
| `hata-avi-isaret-tasma` | hata-avi | 1 | duzelt | C | normal | 20 | 8 | clang | İşaretli taşma, negatif/aşırı kaydırma, işaretli-işaretsiz karışımı; UBSan tuzaklı testlerle kök bulma |
| `hata-avi-hizasiz-erisim` | hata-avi | 2 | duzelt | C | normal | 25 | 8 | clang | Bayt tamponundan hizasız okuma, tip takma adı (strict aliasing), uzunluk sınırları; taşınabilir ayrıştırma |
| `hata-avi-omur` | hata-avi | 2 | duzelt | C++ | normal | 30 | 9 | clang++ | Sarkan görünümler, büyümede geçersizleşen işaretçi/yineleyici, geri çağırmada yeniden giriş, sınır taşması |
| `inceleme-uart-surucu` | inceleme | 1 | incele | C | normal | 15 | 6 | clang | Kesme tabanlı UART sürücüsünde 6 hata: `volatile`, sıfıra bölme, işaret genişlemesi, ORE, kuyruk taşması, TXEIE |
| `inceleme-kaynak-yonetimi` | inceleme | 2 | incele | C++ | normal | 20 | 7 | clang++ | C++ modülünde 7 kaynak/ömür hatası: sığ kopya, kurucuda sızıntı, `new[]`/`delete`, `shared_ptr` döngüsü, iş parçacığı |
| `inceleme-protokol-ayristirici` | inceleme | 3 | incele | C | yuksek | 30 | 7 | clang | Çok dosyalı protokol yığınında 7 hata: uzunluk sınırları, CRC bayt sırası, TLV başlığı, 32 bit adres taşması |
| `misra-ntc-sicaklik` | misra | 2 | yeniden-duzenle | C | yuksek | 40 | 23 | clang, cppcheck, python | Davranışı koruyarak 12 MISRA C:2012 kuralına uyum (essential type 10.x, tek çıkış 15.5, switch 16.x, `<stdio.h>` 21.6); kural başına puan |
| `misra-olay-gunlugu` | misra | 3 | yeniden-duzenle | C | yuksek | 50 | 27 | clang, cppcheck, python | Dinamik bellek (21.3), union (19.2) ve işaretçi aritmetiğini (18.4) kaldırıp 15 kurala uyum; davranış testleri değişmez |
| `tasima-avr-hal` | tasima | 2 | yeniden-duzenle | C | normal | 30 | 7 | clang | Doğrudan AVR yazmaç erişimini HAL katmanına taşıma; sahte HAL kayıtlarıyla birebir aynı davranış |
| `tasima-c-kabuk-sinif` | tasima | 2 | yeniden-duzenle | C++ | normal | 40 | 13 | clang, clang++ | Global durumlu C kabuğunu çok örnekli C++20 sınıfına taşıma; eski C arayüzü sarmalayıcıyla çalışmaya devam eder |
| `tasima-cmake-onar` | tasima | 3 | duzelt | C++ | yuksek | 40 | 8 | cmake, ninja, clang, clang++ | Bozuk CMake: hedef bağımlılıkları, PUBLIC/PRIVATE görünürlük, dil standardı, `configure_file` ile üretilen başlık |
| `simulasyon-bicimleyici` | simulasyon | 1 | yaz | C | normal | 30 | 9 | clang, qemu-system-arm | C kitaplığı olmayan Cortex-M4'te printf benzeri biçimleyici; QEMU'da semihosting ile sınanır |
| `simulasyon-usart-surucu` | simulasyon | 2 | yaz | C | normal | 30 | 6 | clang, qemu-system-arm | STM32F405 USART: BRR hesabı, çerçeve biçimi, yoklamalı gönderim; QEMU seri çıkışı satır satır denetlenir |
| `simulasyon-systick-zamanlayici` | simulasyon | 3 | yaz | C | yuksek | 45 | 11 | clang, qemu-system-arm | SysTick yazmaç ayarı, kesme bağlamında yazılım zamanlayıcıları, aynı tik sırası, geri çağırmada değişiklik, sarma |
| `algoritma-aralik-birlestir` | algoritma | 1 | yaz | C | normal | 20 | 8 | clang | Yerinde aralık birleştirme ve ikili arama; 32 bit üst sınırda taşmasız karşılaştırma, O(n log n) süre sınırı |
| `algoritma-lru-onbellek` | algoritma | 2 | yaz | C++ | normal | 40 | 10 | clang++ | Yığınsız O(1) LRU şablonu: indeksli bağlı liste + özet tablosu, yalnız taşınabilir değerler, kötü özette de O(1) |
| `algoritma-json-belirtecleyici` | algoritma | 3 | yaz | C | yuksek | 50 | 11 | clang | Katı JSON dilbilgisi, kesin hata kodu ve konumu, derinlik/kapasite sınırları, `\u` kaçışlarının UTF-8'e çözülmesi |
| `buyuk-kod-ag-gecidi` | buyuk-kod | 3 | duzelt | C | yuksek | 60 | 15 | clang | 43 dosyalık projede saha raporundan modüller arası kök neden bulma (birim karışıklığı, negatif yuvarlama, tampon ömrü) |
| `uzun-is-olay-cekirdegi` | uzun-is | 3 | yaz | C | derin | 90 | 15 | clang | Uzun tasarım işi: öncelik + döngüsel sıra, yayın/abone, zaman olayları, erteleme, kritik bölge kuralları |

## Dağılım

| Alan | Görev | Z1 | Z2 | Z3 |
|---|---|---|---|---|
| register | 3 | 1 | 1 | 1 |
| isr | 3 | 1 | 1 | 1 |
| protokol | 3 | 1 | 1 | 1 |
| dsp | 4 | 1 | 3 | 0 |
| bellek | 3 | 0 | 2 | 1 |
| modern-cpp | 6 | 1 | 4 | 1 |
| eszamanlilik | 3 | 0 | 2 | 1 |
| hata-avi | 3 | 1 | 2 | 0 |
| inceleme | 3 | 1 | 1 | 1 |
| misra | 2 | 0 | 1 | 1 |
| tasima | 3 | 0 | 2 | 1 |
| simulasyon | 3 | 1 | 1 | 1 |
| algoritma | 3 | 1 | 1 | 1 |
| buyuk-kod | 1 | 0 | 0 | 1 |
| uzun-is | 1 | 0 | 0 | 1 |
| **Toplam** | **44** | **9** | **22** | **13** |

Tür: yaz 24 · duzelt 12 · yeniden-duzenle 5 · incele 3. Dil: C 26 · C++ 18. Toplam 439 gizli test/bulgu.
Araç: 38 görev yalnız clang/clang++ ister; 3 görev QEMU, 2 görev cppcheck + Python (MISRA), 1 görev CMake + Ninja.

## Yeni görev eklerken

1. Klasörü yukarıdaki düzende kurun; test dosyalarını ve sınanan arayüz başlıklarını `korunan`'a yazın.
2. `istem.md` gizli testlerin sınadığı her davranışı açıkça söylemeli; testler istemde olmayan bir şeyi sınamamalı.
3. Test başlıklarının (`test.h`, `test_ayri.h`, `sim_test.h`) ana kopyası `_ortak/`'tadır; görev bunları
   `baslangic/testler/` ve `gizli-testler/testler/` altına **birebir kopya** olarak taşır (ajan örnek testi
   derleyebilsin). Ana kopya değişirse bütün kopyalar güncellenmeli. Yalnız betikler (`misra_say.py`) koşuda
   `{ortak}` üzerinden çağrılır.
4. Ağ yok, rastgelelik sabit tohumlu, süre ölçen testler cömert eşikli olmalı.
5. `npm run olcum -- dogrula-set --filtre <kimlik> --ayrinti`: başlangıç kalmalı, çözüm uyarısız geçmeli.
