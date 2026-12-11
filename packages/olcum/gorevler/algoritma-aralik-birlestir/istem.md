# Adres aralıklarını birleştirme ve sorgulama

Flash sürücüsü silinecek bölgeleri, önbellek katmanı da kirli satırları adres aralıkları olarak topluyor.
Aynı bölge birden çok kez eklenebiliyor, aralıklar çakışabiliyor ya da uç uca gelebiliyor. İşlem
yapmadan önce bu listeyi en kısa biçime indirmek ve bir adresin listede olup olmadığını hızlıca
sormak gerekiyor.

`include/aralik.h`'deki `aralik_birlestir` ve `aralik_iceriyor` işlevlerini `src/aralik.c`'de gerçekle.
Kurallar (uçların dahil olması, bitişikliğin tanımı, geçersiz giriş, karmaşıklık sınırları) başlıktaki
açıklamada. Aralıklar 32 bit adres uzayının sonuna kadar uzanabilir.

## Derleme ve çalıştırma

```
clang -std=c11 -Wall -Wextra -O1 -fsanitize=undefined -fsanitize-trap=undefined -Iinclude -Itestler src/aralik.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslim sonrası daha kapsamlı gizli testler aynı biçimde çalıştırılacak; bunlar arasında bir milyon
aralıklı girişler ve milyonlarca sorgu var, her test için süre sınırı 10 saniye. `include/aralik.h`
ve `testler/` altındaki dosyaları değiştirme; kod uyarısız derlenmeli.
