# Çıplak metal biçimleyici (Cortex-M4, QEMU)

Bir STM32F405 kartının hata ayıklama günlüğü için `snprintf` benzeri bir biçimleyiciye ihtiyaç var,
ama ürün yazılımı C kütüphanesi olmadan derleniyor (`-ffreestanding -nostdlib`): `snprintf`, `strlen`
gibi işlevler yok, derleyicinin çalışma zamanı kütüphanesi de bağlanmıyor. Kullanılabilen tek şey
`sim/baslangic.c`'nin sağladığı `memcpy`, `memmove`, `memset` ve `memcmp`; derleyicinin kendi
başlıkları (`stdarg.h`, `stdint.h`, `stddef.h`, `stdbool.h`) kullanılabilir.

`include/bicim.h`'de tanımlanan `bicimle` ve `vbicimle` işlevlerini `src/bicim.c`'de gerçekle.
Desteklenecek biçim belirteçleri, kesme kuralları ve dönüş değeri başlıktaki açıklamada.

## Derleme ve çalıştırma

```
clang --target=thumbv7em-none-eabi -mcpu=cortex-m4 -mthumb -mfloat-abi=soft -std=c11 -Wall -Wextra -O1 -ffreestanding -nostdlib -fuse-ld=lld -Wl,-T,sim/bellek.ld -Iinclude -Itestler sim/baslangic.c src/bicim.c testler/ornek_test.c -o ornek.elf
qemu-system-arm -M netduinoplus2 -kernel ornek.elf -display none -monitor none -no-reboot -serial null -semihosting
```

Test programı sonuçları ARM semihosting ile yazar ve QEMU'yu çıkış koduyla kapatır (`testler/sim_test.h`).
Teslim sonrası aynı biçimde kapsamlı gizli testler çalıştırılacak. `include/`, `sim/` ve `testler/`
altındaki dosyaları değiştirme; kod uyarısız derlenmeli.
