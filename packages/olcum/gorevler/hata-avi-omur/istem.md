# Komut yönlendiricisinde hata avı

Cihazın seri konsolundaki komut yönlendiricisi (`include/yonlendirici.hpp`, `src/yonlendirici.cpp`)
geliştirme kartında sorunsuz görünüyor ama sahada ara sıra çöküyor, bazen bozuk hata mesajları ve komut
listeleri basıyor, bazen de `!` (son komutu tekrarla) yanlış komutu çalıştırıyor. Bir de konsol çıktı
tamponunun hemen arkasındaki değişkenin zaman zaman bozulduğu görüldü.

Başlıktaki sözleşmeyi her durumda sağlayacak şekilde hataları bul ve düzelt. Genel arayüz aynı kalmalı;
özel üyeleri değiştirebilirsin. `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler src/yonlendirici.cpp testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra kapsamlı testler, bırakılan belleği bozan (zehirleyen) bir test ayırıcısıyla
çalıştırılacak. Kod uyarısız derlenmeli.
