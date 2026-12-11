# Q15 FIR süzgeç

Ses kanalı için sabit noktalı bir FIR süzgeç gerekiyor. Arayüz `include/fir.h` içinde; uygulamayı `src/fir.c`
dosyasına yaz. Hedef Cortex-M4; dinamik bellek yok, tüm durum `fir_q15_t` ve çağıranın verdiği tamponda.

## Davranış

- `fir_q15_baslat`: katsayıları ve durum tamponunu bağlar, geçmişi sıfırlar (tamponda önceden ne olursa olsun).
  `n == 0` ya da işaretçilerden biri `NULL` ise `-1`.
- `fir_q15_isle`: yeni örneği geçmişe ekler ve `y = Σ_{k=0}^{n-1} h[k] · x[i−k]` hesaplar (henüz gelmemiş
  örnekler 0 kabul edilir). Ürünler tam duyarlıkla toplanmalı: toplam, hiçbir ara adımda taşmamalı (64 katsayıya
  kadar tam ölçekli girişlerde de). Sonuç `2^15`'e bölünür, en yakın tamsayıya yuvarlanır (tam yarıda yukarı) ve
  `int16_t` aralığına doyurulur.
- Geçmiş dairesel tamponda tutulmalı (her örnekte tüm tamponu kaydırma).
- `fir_q15_blok`: `fir_q15_isle`'yi sırayla uygulamakla aynı sonucu verir; `giris == cikis` olabilir.
- Birden çok süzgeç örneği birbirinden bağımsız çalışmalı (global durum yok).

`include/fir.h` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/fir.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra başvuru konvolüsyonuyla bit düzeyinde karşılaştıran testler çalıştırılacak.
