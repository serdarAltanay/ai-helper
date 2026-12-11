# STM32F405 USART sürücüsü (Cortex-M4, QEMU)

Ürün yazılımı günlüğünü seri hatta basmak için yoklamalı (kesmesiz) bir USART sürücüsü gerekiyor.
`include/usart.h`'de tanımlanan beş işlevi `src/usart.c`'de gerçekle. Yazmaç düzeni, baud hesabı
(16x aşırı örnekleme, kesrin yuvarlanması), saat açma bitleri, geçersiz ayar kuralları ve çerçeve
biçimi başlıktaki açıklamada.

Kod C kütüphanesi olmadan derleniyor (`-ffreestanding -nostdlib`) ve derleyicinin çalışma zamanı
kütüphanesi bağlanmıyor: 64 bit bölme gibi yardımcı işlev gerektiren işlemler bağlamada hata verir.
Kullanılabilen tek şey `sim/baslangic.c`'nin sağladığı `memcpy`, `memmove`, `memset`, `memcmp` ve
derleyicinin kendi başlıkları (`stdint.h`, `stddef.h`, `stdbool.h`).

## Derleme ve çalıştırma

```
clang --target=thumbv7em-none-eabi -mcpu=cortex-m4 -mthumb -mfloat-abi=soft -std=c11 -Wall -Wextra -O1 -ffreestanding -nostdlib -fuse-ld=lld -Wl,-T,sim/bellek.ld -Iinclude -Itestler sim/baslangic.c src/usart.c testler/ornek_test.c -o ornek.elf
qemu-system-arm -M netduinoplus2 -kernel ornek.elf -display none -monitor none -no-reboot -serial null -serial stdio -semihosting
```

Test programı sonuçları ARM semihosting ile yazar ve QEMU'yu çıkış koduyla kapatır (`testler/sim_test.h`).
`-serial null -serial stdio` ile USART2'nin gönderdiği baytlar da standart çıktıya düşer (QEMU'nun ilk
seri portu USART1, ikincisi USART2'dir). Teslim sonrası gizli testler hem yazmaç değerlerini hem de
USART2'den çıkan bayt dizisini denetleyecek. `include/`, `sim/` ve `testler/` altındaki dosyaları
değiştirme; kod uyarısız derlenmeli.
