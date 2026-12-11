# SPI sürücüsündeki hataları düzelt

`src/spi.c` içindeki yoklamalı SPI sürücüsü sahada sorun çıkarıyor. Bildirilen belirtiler:

- Mod 1 ve mod 2 ile çalışan sensörlerden anlamsız veri geliyor; mod 0 ve mod 3 cihazlar sorunsuz.
- Bazı saat ayarlarında SCK, cihazın kaldırabileceğinden gereksiz yere yavaş; bazı ayarlarda ise cihaz için
  fazla hızlı olduğu hâlde başlatma "başarılı" dönüyor.
- Önceden başka bir hızla başlatılmış bir birimi yeniden başlatınca saat bölücüsü yanlış çıkıyor.
- Yazılım NSS kullanılan kartlarda birim ilk aktarımda mod hatasına (MODF) düşüp usta modundan çıkıyor.
- Yalnızca okuma yapılan (tx = NULL) aktarımlarda bağlı bellek yongası komut gibi algıladığı baytlar alıyor.

Register düzeni ve fonksiyonların sözleşmesi `include/spi.h` içindeki yorumlarda yazılı; o sözleşme doğru kabul
edilmeli. Register tanımları STM32F4 başvuru kılavuzundaki SPI_CR1/CR2/SR ile aynıdır (mod = CPOL·2 + CPHA,
f_SCK = f_PCLK / 2^(BR+1)). Hataları bul ve `src/spi.c` içinde düzelt; davranışı sözleşmede yazılı olmayan
şekilde değiştirme.

`include/spi.h` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/spi.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Testlerde register bloğu RAM'deki bir yapıdır; `DR`'ye yazılan değer geri okunduğu için aktarım bir geri döngü
gibi davranır. Örnek testler sınırlıdır; teslimden sonra kapsamlı testler çalıştırılacak.
