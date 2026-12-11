# OTA güncelleme durum makinesi

Cihaz yazılımı güncellemesini yöneten durum makinesini yaz. Durumlar ve olaylar `include/ota_tipler.hpp`
içinde `std::variant` olarak tanımlı; sınıf `include/ota.hpp` içinde. `Guncelleyici::isle` ve `durum_adi`'yi
`src/ota.cpp` içinde uygula. Geçişleri `std::visit` ile (durum, olay) çiftleri üzerinden yaz; uzun
`if`/`index()` zincirleri istemiyoruz. Gerekirse `ota.hpp`'deki sınıfa özel üye ekleyebilirsin; genel
arayüzü değiştirme.

Kurallar (listede olmayan her (durum, olay) çifti "reddedilir": durum değişmez, `reddedilen()` 1 artar):

- **Basla** (`Bosta` veya `Basarisiz` durumunda): `toplam` 0 ise ya da hedef alanın boyutunu aşıyorsa
  `Basarisiz{boyut_gecersiz}`; değilse `surum` mevcut sürümden büyük değilse `Basarisiz{eski_surum}`;
  değilse `Indiriliyor{surum, toplam, alinan = 0, beklenen_crc, ...}`.
- **Parca** (`Indiriliyor`): imaj parçaları sırayla gelir ve hedefin `ofset` konumuna yazılır.
  - Boş parça ve tamamen daha önce alınmış bölgeye düşen parça (yeniden gönderim) yok sayılır
    (reddedilmiş sayılmaz).
  - Kısmen önceki bölgeye düşen ya da `alinan`'dan ileride başlayan parça: `Basarisiz{sira_disi}`.
  - `toplam`'ı aşacak parça: `Basarisiz{tasma}`.
  - Kabul edilmeyen parçanın hiçbir baytı hedefe yazılmaz.
- **Bitir** (`Indiriliyor`): `alinan != toplam` ise reddedilir; alınan verinin CRC-32'si (standart
  CRC-32/ISO-HDLC: yansıtmalı, polinom 0x04C11DB7, başlangıç ve son XOR 0xFFFFFFFF) `beklenen_crc`'den
  farklıysa `Basarisiz{crc_uyusmuyor}`; değilse `Hazir{surum}`.
- **ZamanAsimi**: `Indiriliyor`'da `Basarisiz{zaman_asimi}`; diğer durumlarda yok sayılır (reddedilmiş
  sayılmaz).
- **Iptal**: her durumdan `Bosta`'ya döner (reddedilmiş sayılmaz).
- **Uygula** (`Hazir`): mevcut sürüm `Hazir::surum` olur, durum `Bosta`.
- `durum_adi`: `"bosta"`, `"indiriliyor"`, `"hazir"`, `"basarisiz"`.

Heap kullanma. `include/ota_tipler.hpp` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler src/ota.cpp testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra kapsamlı testler (tanımsız davranış denetimi açık) çalıştırılacak. Kod uyarısız derlenmeli.
