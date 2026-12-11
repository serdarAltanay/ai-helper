# Veriyolu ve olay kuyruğundaki kilitlenmeler

Ağ geçidi yazılımında birkaç iş parçacığı aynı I2C veriyolunu (`Veriyolu`), bir hata günlüğünü (`Gunluk`)
ve bir olay kuyruğunu (`OlayKuyrugu`) paylaşıyor (`include/veriyolu.hpp`, `include/olay_kuyrugu.hpp`,
`src/`). Sahada şunlar görülüyor:

- Yoğun hata anlarında (çok sayıda NACK) cihaz tamamen donuyor; donma anında bir iş parçacığı günlüğü
  boşaltıyor oluyor.
- `aktar_coklu` hiç çalışmıyor (MSVC'de "resource deadlock would occur" istisnası).
- Kapanışta tüketici iş parçacıkları bazen hiç bitmiyor; bazen de kuyrukta kalan olaylar işlenmeden
  kayboluyor.

Hataları düzelt. Başlıklardaki yorumlarda yazan davranış korunmalı, ayrıca:

- Cihaza aynı anda yalnızca bir aktarım gitmeli (`SahteCihaz::cakisma()` 0 kalmalı); `aktar_coklu`'nun
  paketlerinin arasına başka aktarım girmemeli.
- Günlüğe yazılan hiçbir kayıt kaybolmamalı: EEPROM'a yazılanlar + bekleyenler + kapasite yüzünden
  düşürülenler = yazılanlar.
- Kilitlenmeyi zaman aşımı, `try_lock` döngüsü, `recursive_mutex` ya da kilitleri kaldırarak "çözme";
  kilit sırası ve kilit kapsamını düzelt.

Genel arayüzü değiştirme (özel üye ekleyebilirsin). `include/cihaz.hpp` ve `testler/` altındaki dosyaları
değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler src/veriyolu.cpp src/olay_kuyrugu.cpp testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra çok iş parçacıklı stres testleri (kilitlenmeye karşı süre sınırlı) çalıştırılacak. Kod
uyarısız derlenmeli.
