# Doyumlu sabit nokta aritmetiği

DSP kodumuz için küçük bir doyumlu (saturating) aritmetik kitaplığı gerekiyor. Arayüz ve her fonksiyonun tanımı
`include/doyum.h` içinde; uygulamayı `src/doyum.c` dosyasına yaz.

- Q15 değerleri `int16_t` içinde `ham / 32768` olarak tutulur. Doyumlu işlemde sonuç türün aralığını aşarsa en
  yakın uca sabitlenir (ör. `q15_topla(30000, 10000) = 32767`, `q15_negatif(-32768) = 32767`).
- `q15_carp`: `a·b / 2^15`, en yakın tamsayıya yuvarlanır; tam yarıda **yukarı** (+∞ yönüne) yuvarlanır.
  `(-1)·(-1)` sığmadığı için `32767` olur.
- `q15_bol`: `a·2^15 / b`, **sıfıra doğru** kesilir, sonra doyurulur. `b == 0` ise `a > 0` için `32767`,
  `a < 0` için `-32768`, `a == 0` için `0`.
- `q31_q15`: `a / 2^16`, en yakına yuvarlanır (tam yarıda yukarı), doyurulur.
- 32 bitlik doyumlu toplama, çıkarma ve çarpma da aynı kurala uyar.
- Hiçbir girdi için tanımsız davranış olmamalı (ör. işaretli taşma): testler tanımsız davranış denetimiyle
  (`-fsanitize=undefined`) derlenecek ve tanımsız davranışta program durdurulacak.

`include/doyum.h` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/doyum.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra uç değerleri de deneyen kapsamlı testler çalıştırılacak. Kod uyarısız derlenmeli.
