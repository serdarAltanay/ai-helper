# Sabit kapasiteli LRU önbellek (C++20, yığınsız)

Ağ geçidi ürün yazılımında birkaç yerde (flash sektör önbelleği, adres çözümleme, son görülen CAN
kimlikleri) "en uzun süredir kullanılmayanı çıkaran" önbelleğe ihtiyaç var. Ürün yazılımı dinamik
bellek kullanmıyor; değerler arasında kopyalanamayan ya da varsayılan kurucusu olmayan türler var.

`include/lru.hpp`'deki `LruOnbellek<Anahtar, Deger, Kapasite, Ozet>` şablonunu gerçekle. Genel arayüz
(üye işlevlerin adları ve imzaları) olduğu gibi kalmalı; özel üyeleri istediğin gibi ekleyebilirsin.
Kullanım sırası, çıkarma kuralı, değer ömrü, dinamik bellek yasağı ve karmaşıklık gereksinimleri
başlıktaki açıklamada.

## Derleme ve çalıştırma

```
clang++ -std=c++20 -Wall -Wextra -O1 -fsanitize=undefined -fsanitize-trap=undefined -fno-sanitize=object-size -Iinclude -Itestler testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslim sonrası daha kapsamlı gizli testler aynı biçimde derlenip çalıştırılacak: başvuru modeliyle
milyonlarca rastgele işlemde karşılaştırma, `operator new` sayımı, canlı nesne sayımı, kötü özet
işlevleri; her test için süre sınırı 10 saniye. `testler/` altındaki dosyaları değiştirme; kod
uyarısız derlenmeli.
