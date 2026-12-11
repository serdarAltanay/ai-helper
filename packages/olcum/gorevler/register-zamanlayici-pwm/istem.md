# Zamanlayıcıyla PWM üretimi

STM32 genel amaçlı 16 bit zamanlayıcısı (TIMx) için PWM sürücüsü yaz. Arayüz ve register düzeni
`include/pwm.h` içinde; uygulamayı `src/pwm.c` dosyasına yaz.

## Frekans: `pwm_frekans_ayarla(t, saat_hz, pwm_hz, merkez)`

- Kenar hizalı modda (`merkez == 0`) bir PWM periyodu `ARR+1` sayımdır: `f = saat / ((PSC+1)·(ARR+1))`.
  Geçerli aralık `2 ≤ ARR+1 ≤ 65536`.
- Merkez hizalı modda (`merkez != 0`) sayaç 0→ARR→0 sayar, periyot `2·ARR` sayımdır:
  `f = saat / ((PSC+1)·2·ARR)`. Geçerli aralık `1 ≤ ARR ≤ 65535`.
- `PSC` 0..65535 olabilir. Çözünürlüğü en yüksek tutmak için **geçerli bir periyot veren en küçük PSC** seçilir.
  Periyot (kenarda `ARR+1`, merkezde `ARR`), `saat / ((PSC+1)·f)` (merkezde `saat / ((PSC+1)·2·f)`) oranının en
  yakın tamsayıya yuvarlanmışıdır; tam yarıda yukarı yuvarlanır. Yuvarlanmış periyot üst sınırı aşıyorsa o PSC
  geçerli değildir.
- `saat_hz` ya da `pwm_hz` sıfırsa, ya da istenen frekans için periyot alt sınırın altında kalıyorsa `-1` döndür
  ve hiçbir register'a dokunma.
- Başarıda `PSC` ve `ARR` yazılır; `CR1`'de `ARPE` 1 yapılır, `CMS` alanı kenar modunda `00`, merkez modunda `01`
  olur; kenar modunda `DIR` sıfırlanır (yukarı sayım), merkez modunda `DIR`'e dokunulmaz. `CR1`'in diğer bitleri
  (CEN dahil) korunur. Son olarak `EGR`'ye `UG` yazılır ve `0` döndürülür.
- Hesaplarda taşmaya dikkat et: `saat_hz` 32 bitin tamamını kullanabilir.

## Kanal: `pwm_kanal_ayarla(t, kanal, ters)`

`kanal` 1..4 değilse `-1`. Kanalın CCMR'deki 8 bitlik alanı tam olarak çıkış + PWM mod 1 + önyükleme olacak
şekilde yazılır (`CCxS = 00`, `OCxFE = 0`, `OCxPE = 1`, `OCxM = 110`, `OCxCE = 0`); diğer kanalın alanı korunur.
`CCER`'de kanalın `CCxE` biti 1 yapılır, `CCxP` biti `ters`e göre ayarlanır; diğer bitler korunur.

## Görev oranı: `pwm_gorev_ayarla(t, kanal, binde)`

`kanal` 1..4 ve `binde` 0..1000 olmalı, değilse `-1` (register'a dokunmadan). Mod `CR1.CMS`'den okunur.
`CCR = binde · P / 1000` en yakın tamsayıya (yarıda yukarı) yuvarlanır; `P` kenar modunda `ARR+1`, merkez modunda
`ARR`'dir. Böylece 1000 her iki modda da %100 görev demektir.

## Diğerleri

- `pwm_frekans_mhz(t, saat_hz)`: o anki `PSC`, `ARR` ve `CMS`'e göre gerçek frekans, mili-Hz, aşağı yuvarlanmış.
- `pwm_baslat(t)`: `CEN` bitini 1 yapar, diğer bitleri korur.

`include/pwm.h` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/pwm.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Örnek testler sınırlıdır; teslimden sonra kapsamlı testler çalıştırılacak. Kod uyarısız derlenmeli.
