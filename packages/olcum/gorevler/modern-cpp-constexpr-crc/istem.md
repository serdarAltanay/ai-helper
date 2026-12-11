# Derleme zamanında CRC

Farklı ürünlerde CRC-8, CRC-16 ve CRC-32'nin birçok çeşidi kullanılıyor ve her biri için ayrı, elle
yazılmış tablolar var. Bunların yerine tek bir başlık dosyalık genel bir kütüphane istiyoruz:
`include/crc.hpp`. İskelet, parametre yapısı ve hazır parametreler dosyada var; `TODO` olan yerleri
tamamla (gerekirse yardımcı tanımlar ekleyebilirsin, var olan adları ve imzaları değiştirme).

Kurallar:

- CRC tanımı Rocksoft/Williams modelidir (reveng kataloğundaki `poly`, `init`, `refin`, `refout`,
  `xorout` parametreleri). Genişlik, parametre tipinin bit sayısıdır: `uint8_t`, `uint16_t`, `uint32_t`.
  `baslangic` her zaman normal (yansıtılmamış) gösterimdedir; `giris_yansit` ile `cikis_yansit` farklı
  olabilir.
- `tablo<P>()`: bayt başına tek tablo araması yapan algoritmanın 256 elemanlı tablosu. Giriş yansıtılıyorsa
  tablo yansıtılmış polinomla, bitler sağa kaydırılarak (LSB-ilk) üretilir; yansıtılmıyorsa normal polinomla,
  sola kaydırılarak (MSB-ilk). Örnek: CRC-32 için `tablo[1] == 0x77073096`, CRC-16/CCITT için
  `tablo[1] == 0x1021`.
- `hesapla<P>(veri)` ve `Hesaplayici<P>` tablo kullanmalı. Tablo derleme zamanında üretilmeli ve her çağrıda
  yeniden hesaplanmamalı.
- `tablo`, `hesapla` ve `Hesaplayici`'nin tüm üyeleri sabit ifadelerde (ör. `static_assert` içinde)
  kullanılabilmeli.
- `Hesaplayici`: `ekle` istenen sayıda parça ile çağrılabilir; sonuç tüm verinin tek seferde hesaplanmasıyla
  aynıdır. `deger()` durumu değiştirmez; yeni oluşturulmuş ya da `sifirla()` çağrılmış bir hesaplayıcının
  `deger()`'i boş verinin CRC'sidir.
- Heap kullanma.

`testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra farklı parametre setleriyle (yansıtmalı/yansıtmasız, simetrik olmayan başlangıç değerleri)
hem çalışma zamanında hem derleme zamanında kapsamlı testler çalıştırılacak. Kod uyarısız derlenmeli.
