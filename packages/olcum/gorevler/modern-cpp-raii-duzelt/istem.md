# DMA sarmalayıcılarını düzelt

Üretici SDK'sının C arayüzü (`include/dma_api.h`) için yazılmış C++ sarmalayıcılar (`include/dma.hpp`,
`src/dma.cpp`) sahada kaynak sızıntısına ve SDK'nın "çift kapatma / geçersiz jeton" hata kayıtlarına yol
açıyor. Özellikle: sınıflar bir `std::vector`'a konunca ya da taşınınca kanallar iki kez kapatılıyor,
bir `DmaAktarim` kurulurken tampon kilitlenemezse kanal açık kalıyor, kanallar bitiyor.

Sarmalayıcıları düzelt. Beklenen davranış:

- Her sınıf yönettiği kaynağın tek sahibidir: kopyalanamaz, taşınabilir. Taşınan nesne kaynak tutmaz
  (`DmaKanali` geçersiz olur, `KilitliTampon::jeton()` -1 olur) ve yıkıldığında SDK'yı çağırmaz.
  `DmaKanali` ve `KilitliTampon`'un taşıma işlemleri `noexcept` olmalı.
- Taşıyarak atama, hedefin elindeki kaynağı hemen bırakır. Nesnenin kendisine taşınması hiçbir şeyi
  değiştirmez.
- `DmaKanali::birak()` sahipliği çağırana devreder: kanalı kapatmaz, nesneyi geçersiz yapar.
- SDK'ya hiçbir zaman geçersiz tutamak/jeton ile kapatma ya da bırakma çağrısı yapılmaz.
- `DmaAktarim` kaynaklarını kanal, kaynak tampon, hedef tampon sırasıyla edinir; bunlardan biri
  başarısız olursa o ana kadar edinilenler bırakılır ve `DmaHatasi` fırlatılır (kanal açılamazsa hiç
  kilitleme denenmez). Bırakma her zaman edinmenin ters sırasıyla yapılır. Taşınmış bir `DmaAktarim`
  üzerinde `baslat()` `DmaHatasi` fırlatır.

Genel arayüz (sınıf adları, yapıcılar, `gecerli`, `tutamak`, `birak`, `jeton`, `alan`, `baslat`) aynı
kalmalı; özel üyeleri ve bildirimleri istediğin gibi değiştirebilirsin. `include/dma_api.h` ve `testler/`
altındaki dosyaları değiştirme (`testler/sahte_dma.*` SDK'nın test için sahte uygulamasıdır).

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler src/dma.cpp testler/sahte_dma.cpp testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra kapsamlı testler çalıştırılacak. Kod uyarısız derlenmeli.
