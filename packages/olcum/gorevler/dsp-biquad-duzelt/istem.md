# Biquad süzgeç hatalarını düzelt

`src/biquad.c` içindeki Q14 katsayılı biquad süzgeç (doğrudan biçim I) ve kaskadı yanlış çalışıyor. Bildirilen
belirtiler:

- Kararlı olması gereken alçak geçiren süzgeç salınıyor ya da tamamen yanlış frekans yanıtı veriyor.
- Küçük sinyallerde çıktı sıfıra doğru değil, sürekli aşağı (negatife) kayıyor.
- Büyük genlikli girişlerde çıktı işaret değiştirip "patlıyor" (beklenen: doyuma gitmesi).
- Süzgeç yeniden başlatıldıktan sonra ilk örnekler bazen anlamsız.
- Kaskad (birden çok kat) kullanınca yalnızca son katın etkisi görülüyor.

Doğru davranış `include/biquad.h` içindeki açıklamada tanımlı ve o açıklama esas alınmalı. Hataları bul ve
`src/biquad.c` içinde düzelt.

`include/biquad.h` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/biquad.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra başvuru uygulamasıyla örnek örnek karşılaştıran testler, tanımsız davranış denetimi
(`-fsanitize=undefined`, tanımsız davranışta program durur) açık olarak çalıştırılacak.
