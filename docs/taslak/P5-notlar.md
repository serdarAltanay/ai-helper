# P5 — Gömülü C/C++ görev seti — taslak notlar

Konum: `packages/olcum/gorevler/<kimlik>/` (44 görev) + `_ortak/` (test başlıkları, MISRA sayacı). Görev tablosu ve
"ölçtüğü" açıklamaları: `packages/olcum/gorevler/README.md`. Görev klasörü biçimi P4 ile aynı (bkz. `P4-notlar.md`);
P5 sırasında sözleşmede değişiklik olmadı.

Özet: 15 alan, 44 görev, 439 puanlanan gizli test/bulgu. Zorluk 9 kolay · 22 orta · 13 zor; tür 24 yaz · 12 düzelt ·
5 yeniden düzenle · 3 incele; dil 26 C · 18 C++. `yonga-olcum dogrula-set` ile 44/44 tamam (bkz. §4).

---

## 1. Araç gereksinimleri

| Araç | Sınanan sürüm | Kullanan görevler | Yoksa |
|---|---|---|---|
| clang / clang++ | 20.1.8 (VS 2026 ile gelen LLVM) | tümü (C11, C++20, MSVC STL) | görev koşamaz |
| lld (`-fuse-ld=lld`) | clang ile gelen | 3 `simulasyon-*` (Cortex-M4 bağlama) | derleme adımı kalır |
| qemu-system-arm | 11.1.0 | `simulasyon-bicimleyici`, `-usart-surucu`, `-systick-zamanlayici` | görev "atlandı" |
| cppcheck (+ misra eklentisi) | 2.22.0 | `misra-ntc-sicaklik`, `misra-olay-gunlugu`; ayrıca P4 kalite ölçümü (tümü) | MISRA görevleri "atlandı"; kalite ölçülmez |
| Python | 3.14.0 | 2 MISRA görevi (`_ortak/misra_say.py`, cppcheck eklentisi) | görev "atlandı" |
| CMake + Ninja | 4.1.1 + 1.12.1 (VS ile gelen) | `tasima-cmake-onar` | görev "atlandı" |

- Araç yolları ajan ayarından (`--ajan-ayar <config.json>`) ya da tek tek `--arac cppcheck=…` ile verilir; ajanın
  kendi araç keşfi kullanılır. Yeni araç indirilmedi; hepsi bu makinede P1/P4 sırasında kurulu olanlar.
- ASan, gcc-arm-none-eabi, Renode kullanılmıyor. Çapraz derleme için yalnız clang
  (`--target=thumbv7em-none-eabi -mcpu=cortex-m4 -mthumb -ffreestanding -nostdlib -fuse-ld=lld`) ve görev içindeki
  bağlayıcı betiği yeterli; C kitaplığı yok (görevler bunu bilerek ister).
- MISRA: cppcheck'in misra eklentisi `--addon-python=<python yolu>` ile çağrılır (yoksa Windows'taki WindowsApps
  `python` saplamasına gider ve sessizce hiçbir şey bulmaz). `misra_say.py` önce eklentinin gerçekten çalıştığını bir
  `goto` örneğiyle sınar; çalışmıyorsa tüm testler KALDI.
- `tasima-cmake-onar`: Windows'ta clang ile CMake `CMAKE_RC_COMPILER` ister; görevdeki korunan
  `arac-zinciri.cmake` bunu derleyicinin yanındaki `llvm-rc.exe`'ye bağlar.

## 2. Alan dağılımı

| Alan | Görev | Z1 | Z2 | Z3 | Not |
|---|---|---|---|---|---|
| register | 3 | 1 | 1 | 1 | RAM'de taklit edilen yazmaç blokları |
| isr | 3 | 1 | 1 | 1 | kesme/ana döngü paylaşımı, kritik bölge |
| protokol | 3 | 1 | 1 | 1 | COBS, Modbus RTU, CAN sinyali |
| dsp | 4 | 1 | 3 | 0 | sabit nokta (Q14/Q15/Q31), FIR, biquad, PID |
| bellek | 3 | 0 | 2 | 1 | havuz, arena, yığınsız kap |
| modern-cpp | 6 | 1 | 4 | 1 | constexpr, CRTP, variant, RAII, concepts/ranges, şablon yazmaç alanları |
| eszamanlilik | 3 | 0 | 2 | 1 | ana makine iş parçacıkları (std::thread) |
| hata-avi | 3 | 1 | 2 | 0 | UB, hizasız erişim, nesne ömrü |
| inceleme | 3 | 1 | 1 | 1 | `bulgular.json` → F1 |
| misra | 2 | 0 | 1 | 1 | kural başına puan + davranış testleri |
| tasima | 3 | 0 | 2 | 1 | AVR→HAL, C→C++, CMake |
| simulasyon | 3 | 1 | 1 | 1 | QEMU `netduinoplus2` (STM32F405, Cortex-M4) |
| algoritma | 3 | 1 | 1 | 1 | aralık birleştirme, LRU, JSON belirteçleyici |
| buyuk-kod | 1 | 0 | 0 | 1 | 43 dosya, modüller arası kök neden |
| uzun-is | 1 | 0 | 0 | 1 | efor `derin`, 90 dk |
| **Toplam** | **44** | **9** | **22** | **13** | |

Planlanan "~40" aşıldı. `buyuk-kod` ve `uzun-is` birer görevde kaldı (plan 1–2 diyordu); sonraki adayları §6'da.

## 3. Tasarım kuralları (yeni görev yazan için)

- **İstem = sözleşme.** Gizli testler yalnızca `istem.md`'de açıkça yazan davranışı sınar; her sınanan kenar durumu
  (dönüş kodu, sıra, yuvarlama, sınır) istemde yazılıdır. Testler ve sınanan arayüz başlıkları `korunan`'dadır.
- **Çıktı biçimi:** `TEST <ad> GECTI|KALDI`, sonda `SONUC g/t`; hepsi geçmezse çıkış kodu 1. Ortak başlıklar
  (ana kopya `_ortak/`'ta; görevlerde 101 birebir kopya var, 8 Aralık'ta hepsi aynı — `dogrula-set` bunu denetlemez):
  - `_ortak/test.h` — tek süreç, test başına en çok 10 hata satırı.
  - `_ortak/test_ayri.h` — her test ayrı alt süreçte (kendini yeniden çağırarak); çökme ya da UBSan tuzağı yalnızca o
    testi düşürür; test başına zaman aşımı `TEST_AYRI_ZAMAN_ASIMI_SN` (varsayılan 20). 20 görev kullanıyor.
    Karmaşıklık testleri (O(n log n), O(1)) bu zaman aşımıyla yapılır (algoritma görevlerinde 10 sn; girdi boyu karesel
    bir çözümün bu sınırı aşacağı şekilde seçildi).
  - `_ortak/sim_test.h` — QEMU içinde semihosting ile aynı biçim, çıkış kodu `SYS_EXIT_EXTENDED`.
  - Eşzamanlılık görevleri: bekçi iş parçacığı süre dolunca `TEST <ad> KALDI` + `SONUC g/planlanan` yazıp `_Exit(1)`.
- **Belirlenimci:** ağ yok, rastgele girdiler sabit tohumlu, port açan test yok, süre eşikleri cömert.
- **UB görünür olsun:** C görevleri `-fsanitize=undefined -fsanitize-trap=undefined` ile derlenir (çalışma zamanı
  kitaplığı gerekmez). C++'ta ek olarak `-fno-sanitize=object-size` (bkz. §5).
- **Doğrulama:** başlangıç hali kalmalı (puan < 1), `cozum/` üstüne kopyalanınca uyarısız geçmeli. Son eklenen
  görevlerde (algoritma ×3, simulasyon-systick, buyuk-kod, uzun-is) başvuru çözümüne elle mutasyonlar (tipik hatalar) uygulandı;
  her mutasyonu en az bir gizli test yakalıyor (eşdeğer mutantlar değiştirildi, zayıf testler güçlendirildi).

## 4. Doğrulama durumu

8 Aralık 2026, bu dizüstü (araçlar `araclar-deneme\gercek-sunucu\ajan-home\config.json`'dan):

```
npm run olcum -- dogrula-set --ajan-ayar C:\Users\Serdar\araclar-deneme\gercek-sunucu\ajan-home\config.json --paralel 4 --ayrinti
Özet: 44 tamam, 0 bozuk, 0 geçersiz, 0 atlandı (araç yok) — toplam 44
```

En uzun görevler `eszamanlilik-kilitlenme-duzelt` (~33 sn, bekçi süreleri) ve `eszamanlilik-is-havuzu` (~23 sn); tüm
set `--paralel 4` ile 51 sn.

**Kalite tabanı (not, bozukluk değil).** P4 başvuru çözümünün cppcheck/derleyici bulgularını taban olarak yazar; ajanın
sonucu bu tabana göre ölçülür. Bilinen taban bulguları:

| Görev | Bulgu | Neden kaldı |
|---|---|---|
| `modern-cpp-crtp-yeniden` | 16 cppcheck (`functionStatic`, `duplInheritedMember`) | CRTP'nin doğası: durumsuz türetilmiş işlevler, tabandaki "gölgelenen" adlar |
| `tasima-c-kabuk-sinif` | 1 derleyici uyarısı + 3 cppcheck | uyarı: kalite ölçümü C++ görevinde `.c` dosyalarını clang++ ile derliyor ve `cozum/` başlangıçtaki `src/kabuk.c`'yi silemiyor (bkz. §5); cppcheck: `useStlAlgorithm` önerileri |
| `hata-avi-omur` | 2 cppcheck (`useStlAlgorithm`) | üslup önerisi |
| `eszamanlilik-kilitlenme-duzelt`, `modern-cpp-variant-durum` | 2 + 1 cppcheck (`uninitMemberVarNoCtor`) | korunan başlıklardaki toplu başlatılan yapılar |
| `register-spi-duzelt`, `simulasyon-usart-surucu` | 1 + 1 cppcheck (`constParameterPointer`) | imza korunan başlıkta / başlangıçta da aynı |

## 5. Bilinen sınırlar

- **ASan yok.** Bu kurulumdaki clang ile Windows'ta yalnız tuzaklı UBSan çalışıyor; bellek hataları (taşma,
  kullanım-sonrası) testlerde silinen belleği dolduran zehirli `operator new/delete` (`algoritma-lru-onbellek`,
  `bellek-heapsiz-vektor`, `hata-avi-omur`, `tasima-c-kabuk-sinif`), tampon sonundaki koruma baytları ve sınır
  denetimiyle yakalanıyor. Tuzak mesaj yazmaz: `test_ayri.h` kullanmayan görevde UB süreci düşürür → `SONUC` yok → puan 0.
- **`-fsanitize=object-size`** clang + MSVC STL'de boş lambdalı `std::visit` ziyaretçisinde yanlış alarm veriyor →
  UBSan'lı C++ görevlerinde kapalı.
- **MSVC STL ayrıntıları:** özyinelemeli `std::mutex` kilidi kilitlenmek yerine `system_error` fırlatıyor (kilitlenme
  görevi bunu da yakalıyor); geçici `lock_guard` nesnesi `[[nodiscard]]` uyarısı verdiği için bu hata türü inceleme
  görevlerine konmadı (derleyici ele verirdi).
- **Eşzamanlılık testleri olasılıksal.** Windows'ta TSan yok; veri yarışları yoğun tekrarla ve değişmez denetimleriyle
  aranıyor. Yarışlı bir çözüm nadiren de olsa geçebilir; yanlış kalma görülmedi (başvuru çözümü bütün doğrulama
  koşularında geçti). Kıyaslarda bu görevler `--tekrar 3` ile koşturulmalı.
- **Süre bağımlı testler:** karmaşıklık testlerinin zaman aşımı test programına gömülü; `--sure-carpani` yalnızca
  görevin toplam süresini büyütür, bunları büyütmez. Çok yavaş makinede bu testlerde zaman aşımı görülürse görevdeki
  `TEST_AYRI_ZAMAN_ASIMI_SN` artırılmalı (kıyaslanan bütün koşularda aynı değerle).
- **QEMU modeli:** `netduinoplus2`'de GPIO modellenmiyor (GPIO simülasyon görevi yok, GPIO `register-*`'da RAM
  taklidiyle); USART modeli UE/TE bitlerine bakmıyor (bu bitler yazmaç değerinden sınanıyor); SysTick 168 MHz modelli
  ve gerçek zamanlı (1000 tik ≈ 1,5 sn). Kesme bağlamında sonsuz döngüye giren çözüm adım zaman aşımıyla biter ve
  kısmi puan alamaz (0).
- **MISRA:** cppcheck eklentisi MISRA C:2012'nin bir alt kümesini denetler; kural metinleri (lisanslı) kurulu değil,
  bulgular yalnız kural numarasıyla gelir — ajan kuralın ne istediğini kendisi bilmeli. İstem hedefi "analiz hiçbir
  MISRA ihlali raporlamasın" diye verir; puan, başlangıçta çiğnenen kurallar başına birer test (ntc 12, olay günlüğü
  15) + listede olmayan yeni ihlal için `misra_diger` + davranış testleridir. Kural 8.7 (tek çeviri biriminde kullanılan işlev
  `static` olmalı) tek dosyalı analizde dışa açık API için kaçınılmaz → hariç. Satır içi bastırma kabul edilmiyor.
- **`cozum/` dosya silemez.** "Taşı" türü görevlerde eski dosya başvuru çözümünde de kalır (derlenmez). P4 kalite
  ölçümü C++ görevlerinde `.c` dosyalarını da clang++ ile derlediği için `tasima-c-kabuk-sinif` tabanında 1 uyarı var
  (eski `src/kabuk.c`). Ajan dosyayı silerse uyarı farkı −1 görünür. Kalıcı çözüm P4'te (aşağıda).
- **İnceleme puanı satıra bağlı:** F1 eşleşmesi aynı dosya + |satır farkı| ≤ 2. Kaynaklar korunan olduğu için satırlar
  kaymaz; ama aynı hatayı başka satırda (ör. çağıran yerde) gösteren doğru bir bulgu kaçırılmış sayılır.
- **Ezber riski:** COBS, CRC, Modbus, LRU gibi konular modellerin eğitiminde bolca var. Görevler bunu kendine özgü
  arayüz, hata kodları ve kenar sözleşmeleriyle (ör. kesin hata konumu, yayın adresinde yanıtsızlık) dengeliyor;
  yine de bu alanlardaki yüksek puanlar ezberle şişebilir.
- **Gerçek donanım yok:** tüm görevler ana makinede ya da QEMU'da çalışır; zamanlama, önbellek, DMA gibi donanıma
  özgü davranışlar yalnızca modelle (taklit yazmaç, sahte HAL) sınanır.
- **Geçici Windows hatası:** geliştirme sırasında birkaç kez derleme çıktısı `.exe` kilitli kaldı (muhtemelen
  güvenlik tarayıcısı); yeniden çalıştırınca geçti. P4 `dogrula-set` koşularında görülmedi.

## 6. Diğer adımlara notlar

- **P4:** (1) kalite ölçümünde C++ görevlerinde `.c` dosyalarını `clang -std=c11` ile ayrı derlemek
  `tasima-c-kabuk-sinif`'teki yapay uyarıyı kaldırır; (2) isteğe bağlı `cozum/.sil` (silinecek dosya listesi)
  "taşı" görevlerinin tabanını temizler. İkisi de zorunlu değil, taban farkı zaten doğru ölçülüyor.
- **P6 (`docs/OLCUM.md`):** görev tablosu `packages/olcum/gorevler/README.md`'den alınabilir; araç tablosu §1,
  sınırlar §5. Claude kıyasında hedef makinede önce `dogrula-set` (bütün araçlarla, `atlandı` 0 olmalı).
- **Sonraki görev adayları:** `uzun-is-flash-kv` (log yapılı anahtar-değer deposu, güç kesme enjeksiyonu, aşınma
  dengeleme), ikinci `buyuk-kod` (C++ ağırlıklı, 30–60 dosya, CMake'li), `dsp` için z3 (Q15 sabit noktalı FFT, ölçekleme
  ve taşma), `hata-avi` için z3 (yığın taşması / yeniden giriş, kesme içinden çağrılan güvensiz işlev).
