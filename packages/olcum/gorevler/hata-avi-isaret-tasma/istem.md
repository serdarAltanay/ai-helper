# Sensör veri yardımcılarında hata avı

`src/veri.c` sahada nadiren yanlış değerler üretiyor ve tanımsız davranış denetimi (UBSan) açıkken
yapılan testlerde program çöküyor. Örnek test ve günlük kullanımlarda sorun görülmüyor.

`include/veri.h` içindeki sözleşmeyi tüm girdiler için (sınır değerler dahil: en büyük/en küçük
tamsayılar, boş diziler, geçersiz bit numaraları) sağlayacak şekilde `src/veri.c`'yi düzelt. Kodda
tanımsız ya da uygulamaya bağlı davranış kalmamalı. `include/veri.h` ve `testler/` altındaki dosyaları
değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/veri.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra tanımsız davranış denetimi açık (`-fsanitize=undefined`) kapsamlı testler
çalıştırılacak. Kod uyarısız derlenmeli.
