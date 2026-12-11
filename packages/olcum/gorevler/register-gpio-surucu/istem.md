# GPIO sürücüsü

STM32 benzeri bir mikrodenetleyicinin GPIO portu için küçük bir sürücü yazmanı istiyorum. Arayüz ve register
bloğunun düzeni `include/gpio.h` içinde hazır; uygulamayı `src/gpio.c` dosyasına yaz. Sürücü hem gerçek donanımda
(register bloğu sabit adreste) hem de host'ta (register bloğu RAM'de bir yapı) çalışacak, bu yüzden yalnızca
`port` işaretçisi üzerinden erişim yap.

## İstenen davranış

- `gpio_ayarla(port, pin, ayar)`
  - `pin` 0..15, `hiz` 0..3, `af` 0..15 olmalı; `mod`, `cikis` ve `cekme` yalnızca başlıktaki enum değerlerini
    alabilir. `port` ya da `ayar` NULL ise veya herhangi bir değer geçersizse hiçbir register'a dokunmadan `-1`
    döndür.
  - Geçerliyse ilgili pinin `MODER`, `OTYPER`, `OSPEEDR` ve `PUPDR` alanlarını ayara göre yaz ve `0` döndür.
  - `AFR` alanı yalnızca `mod == GPIO_ALTERNATIF` olduğunda yazılır; diğer modlarda `AFR`'ye dokunulmaz.
  - Diğer pinlere ait bitler (ve register'lardaki kullanılmayan bitler) olduğu gibi kalmalı: okuma-değiştir-yaz.
- `gpio_yaz`, `gpio_maske_yaz`, `gpio_degistir` çıkışları **yalnızca `BSRR`'ye tek bir yazma** ile değiştirir
  (kesme güvenliği için atomik); `ODR`'ye doğrudan yazılmaz. `BSRR`'de bit n pini 1'e, bit n+16 pini 0'a çeker.
  - `gpio_maske_yaz(port, maske, degerler)`: maskedeki her pin `degerler`'deki bitine göre 1 ya da 0 yapılır;
    maskede olmayan pinlere ait bit yazılmaz.
  - `gpio_degistir`: pinin mevcut çıkış seviyesi `ODR`'den okunur, tersi `BSRR` ile yazılır.
- `gpio_oku` pinin seviyesini `IDR`'den okur ve 0 ya da 1 döndürür.

`include/gpio.h` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/gpio.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

`testler/ornek_test.c` yalnızca birkaç örnek içerir; teslimden sonra daha kapsamlı testler çalıştırılacak.
Kod uyarısız derlenmeli.
