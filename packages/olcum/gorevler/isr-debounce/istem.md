# Düğme sıçrama önleyici (debounce)

Mekanik düğmeler basılırken ve bırakılırken birkaç milisaniye "sıçrar". 1 ms'lik tik kesmesinden her tikte
çağrılacak bir sıçrama önleyici yaz. Arayüz `include/dugme.h` içinde; `dugme_t` yapısının alanlarını sen belirle,
uygulamayı `src/dugme.c` içine yaz. Birden çok düğme olabilir: tüm durum `dugme_t` içinde tutulmalı (global ya da
statik değişken yok), dinamik bellek kullanılmamalı.

## Davranış

- `dugme_baslat(d, kararlilik_ms, uzun_basma_ms)`: düğme başlangıçta **bırakılmış** kabul edilir.
  `kararlilik_ms == 0` ise 1 gibi davranılır. `uzun_basma_ms == 0` uzun basma algılamayı kapatır.
- `dugme_tik(d, ham)` her tikte bir kez çağrılır. `ham != 0` o anki ham girişin "basılı" olduğunu gösterir.
  Dönüş değeri o tikte üretilen olaydır (her tikte en fazla bir olay).
- Kararlı durum, ham giriş **ardışık `kararlilik_ms` tik boyunca** kararlı durumdan farklı olduğunda değişir;
  değişimin olduğu tikte `DUGME_BASILDI` ya da `DUGME_BIRAKILDI` döner. Arada kararlı durumla aynı bir örnek
  gelirse sayım baştan başlar.
- `DUGME_UZUN_BASMA`: `DUGME_BASILDI`'nın döndüğü tikten tam `uzun_basma_ms` tik sonra, kararlı durum hâlâ
  basılıysa döner; her basmada en fazla bir kez. Basılıyken `kararlilik_ms`'den kısa süren sıçramalar kararlı
  durumu değiştirmediği için süre saymaya devam eder. Uzun basmadan sonra bırakınca yine `DUGME_BIRAKILDI` döner.
- `dugme_basili(d)` kararlı durumu (1 basılı, 0 bırakılmış) döndürür.

Örnek (`kararlilik_ms = 2`, `uzun_basma_ms = 5`; `1` basılı ham örnek, olaylar: `B` basıldı, `U` uzun, `R`
bırakıldı):

```
ham   : 1 1 1 1 1 1 1 1 1 1 1 1 0 0 0 0
olay  : . B . . . . . U . . . . . . . R
```

`testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/dugme.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra kapsamlı testler çalıştırılacak. Kod uyarısız derlenmeli.
