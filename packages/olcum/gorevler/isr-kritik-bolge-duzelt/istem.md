# Kritik bölge ve kesme yarışlarını düzelt

Bir Cortex-M projesinin olay altyapısı (`src/kritik.c`, `src/olay.c`, `src/zaman.c`) sahada seyrek ama ciddi
sorunlar çıkarıyor:

- Yoğun kesme trafiğinde arada bir olaylar kayboluyor ya da kuyruktaki olay sayısı gerçek içerikle uyuşmuyor.
- Kesmeler kapalıyken çalışan başlatma kodu bu modülleri çağırdıktan sonra kesmeler kendiliğinden açılmış
  oluyor; henüz hazır olmayan çevre birimlerinin kesmeleri erken geliyor.
- Cihaz yaklaşık 49,7 gün açık kaldıktan sonra zaman aşımları bir süre bozuk çalışıyor (bazıları hemen doluyor,
  bazıları hiç dolmuyor).

Fonksiyonların sözleşmeleri `include/` altındaki başlıklarda yazılı ve doğru kabul edilmeli. Kesme maskesine
yalnızca `include/donanim.h` üzerinden erişilir; bekleyen bir kesme, kesmeler açıldığı anda çalışır.
`olay_gonder` hem ana bağlamdan hem kesmelerden çağrılabilir, `olay_al` yalnızca ana bağlamdan. Hataları bul ve
`src/` altında düzelt; arayüzü değiştirme.

`include/` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

Testlerde `testler/donanim_sahte.c` PRIMASK'i ve bekleyen kesmeleri taklit eder:

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/kritik.c src/olay.c src/zaman.c testler/donanim_sahte.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Örnek testler sınırlıdır; teslimden sonra kesme zamanlamasını da deneyen kapsamlı testler çalıştırılacak.
