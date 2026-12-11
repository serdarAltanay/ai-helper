# Modbus RTU köle çerçeve işleyicisi

Bir sensör kartı Modbus RTU köle (slave) olarak çalışacak. Tutma register'ları (holding registers) için
çerçeve işleyiciyi yaz. Arayüz `include/modbus.h` içinde; uygulamayı `src/modbus.c` dosyasına yaz.

## Çerçeve

`adres (1) | fonksiyon (1) | veri (n) | CRC (2)`. CRC, adres dahil önceki tüm baytların Modbus CRC-16'sıdır
(başlangıç `0xFFFF`, yansıtılmış polinom `0xA001`) ve hatta **düşük bayt önce** gider. Veri alanındaki 16 bitlik
alanlar büyük-endian'dır. Yanıtlar da aynı biçimde, CRC eklenerek üretilir.

## `modbus_isle` kuralları

1. 4 bayttan kısa çerçeve ya da CRC uyuşmazlığı → yanıt yok (0).
2. Adres köle adresi değilse ve `0` (yayın) değilse → yanıt yok. Yayın adresinde yalnızca yazma fonksiyonları
   (`0x06`, `0x10`) uygulanır ve **hiç yanıt verilmez** (hata durumunda da); yayınla gelen diğer istekler yok
   sayılır.
3. Desteklenen fonksiyonlar:
   - `0x03` tutma register'larını okuma: veri = başlangıç adresi (2) + adet (2). Yanıt: adres, `0x03`, bayt
     sayısı (`2·adet`), register değerleri (her biri büyük-endian), CRC.
   - `0x06` tek register yazma: veri = register adresi (2) + değer (2). Yanıt: isteğin aynısı.
   - `0x10` çoklu register yazma: veri = başlangıç (2) + adet (2) + bayt sayısı (1) + değerler (`2·adet`).
     Yanıt: adres, `0x10`, başlangıç, adet, CRC.
4. Hata (istisna) yanıtı: adres, `fonksiyon | 0x80`, istisna kodu, CRC. Kontrol sırası:
   - Desteklenmeyen fonksiyon → `0x01`.
   - Veri alanı uzunluğu fonksiyona uymuyorsa, adet geçersizse (`0x03` için 1..125, `0x10` için 1..123) ya da
     `0x10`'da bayt sayısı `2·adet` değilse → `0x03`.
   - Adres aralığı dışında kalan herhangi bir register → `0x02`.
   Hata durumunda hiçbir register değiştirilmez.
5. Normal yanıt `yanit_kapasite`'ye sığmıyorsa hiçbir işlem yapılmaz ve `0` döndürülür.

`include/modbus.h` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/modbus.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra kapsamlı testler çalıştırılacak. Kod uyarısız derlenmeli.
