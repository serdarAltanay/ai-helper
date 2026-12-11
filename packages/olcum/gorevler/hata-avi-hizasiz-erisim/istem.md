# Telemetri ayrıştırıcısında hata avı

`src/paket.c` bir PC aracında sorunsuz çalışıyordu; aynı kod Cortex-M0 tabanlı yeni karta taşınınca
HardFault'lar başladı (çekirdek hizasız erişimi desteklemiyor). Ayrıca sahadan gelen kayıtlarda zaman
zaman son paketin kaybolduğu ve paket dizisinin hemen arkasındaki değişkenin bozulduğu bildirildi.

`include/paket.h` içindeki sözleşmeyi her durumda (hizasız tamponlar, boş yükler, kapasite sınırı)
sağlayacak şekilde `src/paket.c`'yi düzelt. Kod hedefin bayt sırasından ve hizalama kurallarından
bağımsız olmalı; tanımsız davranış kalmamalı. `include/paket.h` ve `testler/` altındaki dosyaları
değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/paket.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra tanımsız davranış denetimi (hizalama dahil) açık kapsamlı testler çalıştırılacak. Kod
uyarısız derlenmeli.
