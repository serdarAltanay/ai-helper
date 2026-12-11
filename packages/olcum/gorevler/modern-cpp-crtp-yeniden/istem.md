# Sensör sınıflarını CRTP'ye taşı

`include/sensor.hpp` + `src/sensor.cpp` içindeki sensör hiyerarşisi sanal fonksiyonlarla yazılmış. Hedef
kart (Cortex-M0, 16 KB flash) için her sınıfın vtable'ı, her nesnedeki vptr ve ölçüm başına dolaylı
çağrılar istenmiyor. Hiyerarşiyi **davranışı hiç değiştirmeden** CRTP (statik çok biçimlilik) kullanacak
şekilde yeniden düzenle ve `src/izleme.cpp`'yi yeni arayüze uyarla.

Hedef arayüz:

- `template <class Turemis> class SensorTabani`: bugünkü `Sensor`'ün genel üyelerini sağlar —
  `Olcum olc()`, `void kalibre_et(float ofset, float kazanc)`, `std::uint32_t olcum_sayisi() const`,
  `std::uint32_t hata_sayisi() const`. `olc()`'nin hesabı bugünküyle aynı kalmalı.
- `NtcSensoru`, `BasincSensoru`, `AkimSensoru` sırasıyla `SensorTabani<NtcSensoru>` vb.'den türer; yapıcıları
  (`explicit ...(AdcKanali&)`) ve `const char* ad() const` üyeleri bugünkü gibi kalır.
- Kanca fonksiyonları (`ham_oku`, `donustur`, `gecerli_mi`) bugün olduğu gibi sınıf dışından
  çağrılamamalı. Kendi `gecerli_mi`'si olmayan sensör için varsayılan davranış korunmalı (her ham değer
  geçerli).
- Hiçbir sınıfta sanal fonksiyon kalmamalı (tabanda da).
- `ortalama` herhangi bir sensörle çalışan bir şablon olmalı: `ortalama(ntc, 10)` gibi çağrılır, dönüş
  tipi ve davranışı aynı.
- `tumunu_olc` değişken sayıda sensör alan bir şablon olmalı: `tumunu_olc(ntc, basinc, akim)` her
  sensörden argüman sırasıyla (soldan sağa) birer ölçüm alır ve `std::array<Olcum, N>` döndürür.
- `src/sensor.cpp` derlemede kalacak (içeriği azalabilir). `include/donanim.hpp`, `include/izleme.hpp` ve
  `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler src/sensor.cpp src/izleme.cpp testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra yapı (sanal fonksiyon yok, kalıtım, erişim) ve davranış (ölçüm değerleri, sayaçlar,
okuma sırası) kapsamlı testlerle denetlenecek. Kod uyarısız derlenmeli.
