# Tip güvenli yazmaç alanları

Sürücülerde yazmaç alanlarına elle maske/kaydırma ile erişmek yerine, hataları derleme zamanında
yakalayan küçük bir kütüphane istiyoruz: `include/yazmac.hpp` (tek başlık dosyası). İskelet ve tip
adları dosyada; `TODO` olan yerleri tamamla. Adları ve şablon parametrelerini değiştirme; yardımcı tanımlar
ve kısıtlar ekleyebilirsin.

Kurallar:

- `Alan<Y, Konum, Genislik, E, Tip>`: `maske` (alanın yazmaçtaki konumunda bitleri 1 olan değer) ve
  `azami` (alana sığan en büyük ham değer) `deger_t` tipinde, derleme zamanı sabitleridir. Alan yazmacın
  tüm genişliğini kaplayabilir (ör. 32 bitlik yazmaçta 32 bitlik alan).
- `ata(v)`: `Atama<Alan>` döndürür; `ham`, `v`'nin alan genişliğine göre maskelenmiş hâlidir. `ata`
  yalnızca alanın `Tip`'ini kabul eder (enum alanına ham sayı, sayı alanına başka bir enum verilememeli).
  `sabit<V>()`: `V` alana sığmıyorsa çağrı geçersiz olmalı (derleme hatası; kısıtla ifade et).
- `oku<A>()`: yazmacı bir kez okur, alanı `A::tip` olarak döndürür. Salt yazılır (`Erisim::yaz`) alan
  için çağrı geçersiz olmalı.
- `yaz(atamalar...)`: verilen alanları **tek** yazma işlemiyle yazar. Alanların birleşimi yazmacın tüm
  bitlerini kaplıyorsa yazmaç okunmaz; kaplamıyorsa bir okuma-değiştirme-yazma yapılır ve diğer bitler
  korunur. Şu durumlarda çağrı geçersiz olmalı: hiç atama yok; salt okunur alan; farklı yazmaçların
  alanları; aynı alan birden fazla; bitleri örtüşen alanlar.
- `oku_hepsi<A...>()`: aynı yazmacın okunabilir alanlarını tek okumayla okur, `std::tuple<A::tip...>`
  döndürür. Farklı yazmaçlar ya da salt yazılır alan varsa çağrı geçersiz olmalı.
- "Geçersiz" çağrılar, `requires` ifadeleriyle sorgulandığında `false` vermeli: bunu `static_assert` ile
  değil, şablon kısıtlarıyla (concepts / requires) sağla.
- Çalışma zamanı ek yükü olmamalı (sanal fonksiyon, heap, tablo yok).

`testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra kapsamlı testler (8, 16 ve 32 bit yazmaçlar, enum tipli alanlar, okuma/yazma sayıları ve
reddedilmesi gereken kullanımlar) çalıştırılacak. Kod uyarısız derlenmeli.
