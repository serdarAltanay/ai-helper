# Anti-windup'lı PID denetleyici

Motor hız denetimi için ayrık zamanlı bir PID denetleyici yaz. Arayüz `include/pid.h` içinde; uygulamayı
`src/pid.c` dosyasına yaz. Her `pid_guncelle` çağrısı bir örnekleme adımıdır (aralık `dt`).

## Algoritma (adım adım)

1. Hata `e = hedef − olcum`; oransal terim `P = kp·e`.
2. Türev **ölçüm üzerinden** alınır (hedef sıçramaları türev tekmesi üretmez):
   `d_ham = −kd·(olcum − olcum_onceki)/dt`; başlatmadan ya da sıfırlamadan sonraki ilk adımda `d_ham = 0`.
   Süzgeçlenmiş türev `D = d_alfa·D_önceki + (1 − d_alfa)·d_ham` (ilk `D_önceki` 0).
3. İntegral adayı `I_aday = integral + ki·e·dt`, `[cikis_min, cikis_max]` aralığına sınırlanır.
4. **Koşullu integral (anti-windup):** `u_aday = P + I_aday + D`. Eğer `u_aday > cikis_max` ve `e > 0` ise ya da
   `u_aday < cikis_min` ve `e < 0` ise integral güncellenmez; aksi hâlde `integral = I_aday`.
5. Çıkış `P + integral + D`, `[cikis_min, cikis_max]` aralığına sınırlanarak döndürülür.

`pid_baslat`: `dt > 0`, `cikis_min < cikis_max`, `0 ≤ d_alfa < 1` olmalı ve `p` NULL olmamalı; değilse `-1`.
Başarıda parametreleri yazar, durumu sıfırlar (`pid_sifirla` gibi) ve `0` döndürür. `pid_sifirla` yalnızca
durumu sıfırlar.

`include/pid.h` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/pid.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra kapalı döngü benzetimiyle karşılaştıran kapsamlı testler çalıştırılacak (küçük kayan nokta
farklarına tolerans var).
