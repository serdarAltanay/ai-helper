# Saha raporu: sensör ağ geçidi

Proje yapısı ve veri akışı `BELGE.md`'de. Sahadaki cihazlardan üç şikâyet geldi:

1. **Telemetri çok seyrek geliyor.** Varsayılan ayarlarla saniyede bir telemetri çerçevesi gelmesi
   gerekirken ilk çerçeve ancak çok sonra geliyor; periyot komutuyla aralık 250 ms yapıldığında da
   beklenen sıklık tutmuyor.
2. **Kışın sıcaklık saçmalıyor.** Ortam sıfırın altına indiğinde telemetrideki ortalama sıcaklık yüzlerce
   derece gibi anlamsız değerler gösteriyor; en düşük/en yüksek alanları ise doğru görünüyor.
3. **Komut yanıtları kayboluyor.** Bir komut, telemetrinin gönderildiği turda gelirse yanıt çerçevesi
   hiç görünmüyor; onun yerine aynı telemetri iki kez ya da bozuk bir çerçeve geliyor. Diğer zamanlarda
   yanıtlar sorunsuz.

Her belirtinin kök nedenini bul ve düzelt. Düzeltmeyi belirtinin göründüğü yerde değil, sözleşmeyi
bozan modülde yap: her modülün sözleşmesi (birimler, yuvarlama kuralı, tampon sahipliği) kendi
başlığında yazıyor ve gizli testler hem saha senaryolarını hem de her modülü başlığındaki sözleşmeye göre
ayrı ayrı sınıyor.

Kurallar:
- Başlıklardaki genel arayüzleri (işlev imzaları, yapılar, sabitler, belgelenmiş davranış) değiştirme;
  gizli testler bunlara karşı derleniyor.
- `testler/`, `hal/` ve `config/` altındaki dosyaları değiştirme. Yeni kaynak dosyası ekleme (derleme
  komutu sabit).
- Kod uyarısız derlenmeli.

## Derleme ve çalıştırma

```
clang -std=c11 -Wall -Wextra -O1 -fsanitize=undefined -fsanitize-trap=undefined -I. -Itestler util/halka.c util/crc16.c util/sabit_nokta.c util/gunluk.c surucu/sicaklik_sensor.c surucu/adc_kanal.c surucu/uart_surucu.c protokol/cerceve.c protokol/telemetri.c protokol/komut.c uygulama/olcum.c uygulama/zamanlayici.c uygulama/ayarlar.c uygulama/durum.c uygulama/gecit.c testler/sahte_hal.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

`testler/ornek_test.c` birinci belirtiyi yeniden üretir. Gizli testler aynı kaynak listesiyle
`testler/gizli_test.c`'yi derleyip çalıştırır.
