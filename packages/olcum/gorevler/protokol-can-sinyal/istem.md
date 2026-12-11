# DBC tarzı CAN sinyal paketleme

Araç ağından gelen 8 baytlık CAN verisinde sinyalleri DBC tanımlarına göre okuyup yazan küçük bir kitaplık
gerekiyor. Arayüz `include/can_sinyal.hpp` içinde; uygulamayı `src/can_sinyal.cpp` dosyasına yaz.

## Bit numaralandırma

Bit numarası `bayt·8 + bayt içindeki bit` (bit 0 = baytın en düşük anlamlı biti). Veri baytı 0 ilk gönderilen
bayttır.

- **Intel (küçük-endian, DBC `@1`)**: `baslangic_bit` sinyalin en düşük anlamlı bitidir; sinyal
  `baslangic_bit .. baslangic_bit+uzunluk-1` numaralı bitleri kaplar (bayt sınırını aşarak üst baytlara geçer).
- **Motorola (büyük-endian, DBC `@0`)**: `baslangic_bit` sinyalin **en anlamlı** bitidir. Bir sonraki (daha az
  anlamlı) bit, bulunduğun bit baytın 0. biti değilse bir alttaki bit, 0. bitiyse bir sonraki baytın 7. bitidir.
  `uzunluk` bit sonra ulaşılan bit en düşük anlamlı bittir.

Bir sinyal ancak `1 ≤ uzunluk ≤ 64`, `baslangic_bit ≤ 63` ve tüm bitleri 64 bitlik verinin içinde kalıyorsa
geçerlidir (`sinyal_gecerli`).

## Fonksiyonlar

- `ham_oku`: sinyalin bitlerini işaretsiz tamsayı olarak döndürür (geçersiz sinyalde 0).
- `ham_yaz`: ham değeri yazar; sinyale ait olmayan bitlere dokunmaz. Sinyal geçersizse ya da değer `uzunluk`
  bite sığmıyorsa `false` döndürür ve veriyi değiştirmez.
- `fiziksel_oku`: `ham · carpan + ofset`; `isaretli` sinyallerde ham değer `uzunluk` bitlik ikiye tümleyen
  olarak yorumlanır.
- `fiziksel_yaz`: ham = `(deger − ofset) / carpan` değerinin en yakın tamsayıya yuvarlanmışı (tam yarıda sıfırdan
  uzağa). `en_az` ve `en_cok` ikisi birden 0 değilse `deger` bu kapalı aralığın dışındaysa, ya da ham değer
  sinyalin aralığına sığmıyorsa (işaretsiz: `0 .. 2^L−1`, işaretli: `−2^(L−1) .. 2^(L−1)−1`) `false` döndür ve
  veriyi değiştirme.
- 64 bitlik sinyaller de desteklenmeli; tanımsız davranıştan (ör. 64 bit kaydırma) kaçın — testler
  tanımsız davranış denetimiyle derlenecek.

`include/can_sinyal.hpp` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler src/can_sinyal.cpp testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra kapsamlı testler çalıştırılacak. Kod uyarısız derlenmeli.
