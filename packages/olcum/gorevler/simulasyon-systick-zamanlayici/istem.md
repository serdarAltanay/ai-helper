# SysTick tabanlı yazılım zamanlayıcıları (Cortex-M4, QEMU)

Bir STM32F405 ürün yazılımında 1 ms'lik sistem tiki ve buna bağlı yazılım zamanlayıcıları gerekiyor:
tek seferlik ya da periyodik zamanlayıcılar kurulur, süreleri dolunca geri çağırma işlevleri SysTick
kesmesinin içinde çalışır. `include/zaman.h`'deki işlevleri ve `SysTick_Handler` kesme işleyicisini
`src/zaman.c`'de gerçekle. Yazmaç ayarı, tetiklenme anları, aynı tikte çağrı sırası, geri çağırmanın
içinden kurma/iptal ve kesme durumu (PRIMASK) kuralları başlıktaki açıklamada.

Dikkat edilecekler:
- Tik sayacı 32 bitte sarar; hem `zaman_bekle` hem zamanlayıcılar sarmanın iki yanında doğru çalışmalı.
- Ana akış ile kesme işleyicisi aynı veriyi paylaşıyor: ana akıştaki değişiklikler kesmeye karşı
  korunmalı ve bu koruma, çağıranın kesmeleri zaten kapatmış olmasını bozmamalı.
- Geri çağırma işlevleri herhangi bir zamanlayıcıyı (kendisi dahil) kurabilir ya da iptal edebilir;
  liste bu sırada değişirken dolaşma bozulmamalı.

Kod C kütüphanesi olmadan derleniyor (`-ffreestanding -nostdlib`) ve derleyicinin çalışma zamanı
kütüphanesi bağlanmıyor. Kullanılabilen tek şey `sim/baslangic.c`'nin sağladığı `memcpy`, `memmove`,
`memset`, `memcmp` ve derleyicinin kendi başlıkları (`stdint.h`, `stddef.h`, `stdbool.h`). Dinamik bellek
yok.

## Derleme ve çalıştırma

```
clang --target=thumbv7em-none-eabi -mcpu=cortex-m4 -mthumb -mfloat-abi=soft -std=c11 -Wall -Wextra -O1 -ffreestanding -nostdlib -fuse-ld=lld -Wl,-T,sim/bellek.ld -Iinclude -Itestler sim/baslangic.c src/zaman.c testler/ornek_test.c -o ornek.elf
qemu-system-arm -M netduinoplus2 -kernel ornek.elf -display none -monitor none -no-reboot -serial null -semihosting
```

QEMU SysTick'i işlemci saatiyle (168 MHz) modeller. Test programı sonuçları ARM semihosting ile yazar ve
QEMU'yu çıkış koduyla kapatır (`testler/sim_test.h`). Teslim sonrası kapsamlı gizli testler aynı biçimde
çalıştırılacak; testler tetiklenme anlarını geri çağırmanın içinde okunan `zaman_simdi()` değeriyle
denetler. `include/`, `sim/` ve `testler/` altındaki dosyaları değiştirme; kod uyarısız derlenmeli.
