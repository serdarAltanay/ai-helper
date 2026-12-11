# Sınırlı kuyruklu iş havuzu

Test tezgâhı yazılımı için bir iş havuzu yaz: `include/is_havuzu.hpp` (tek başlık). İskelette sınıf ve
üye fonksiyon imzaları var; `TODO` olan yerleri doldur, gereken özel üyeleri ekle. Genel imzaları
değiştirme.

Davranış:

- `IsHavuzu(n, kapasite)`: `n` iş parçacığı başlatır; kuyrukta en fazla `kapasite` bekleyen iş olabilir.
- `gonder(f)`: `f()`'i kuyruğa koyar ve sonucu için bir `std::future` döndürür (`void`, kopyalanamayan
  dönüş tipleri dahil). `f` istisna fırlatırsa istisna `future`'a iletilir; havuz çalışmaya devam eder.
  Kuyruk doluysa yer açılana kadar bekler (geri basınç). Havuz kapalıysa — ya da beklerken kapanırsa —
  `HavuzKapali` fırlatır.
- `dene_gonder(f)`: kuyruk doluysa ya da havuz kapalıysa beklemeden `std::nullopt` döner.
- `kapat()`: yeni iş kabul etmez; kuyruktaki ve çalışmakta olan işler bitirilir; iş parçacıkları
  beklenir (join) ve sonra döner. Birden fazla kez çağrılabilir.
- `iptal_et()`: yeni iş kabul etmez; kuyrukta bekleyen işler hiç çalıştırılmaz ve `future`'ları
  `HavuzKapali` istisnasıyla tamamlanır; çalışmakta olan işler bitirilir, iş parçacıkları beklenir.
- Yıkıcı `kapat()` gibi davranır.
- `bekleyen()`: kuyrukta bekleyen (henüz başlamamış) iş sayısı.
- Meşgul bekleme (spin) yapma; bekleyen iş parçacıkları uyumalı.

`testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra çok iş parçacıklı testler (süre sınırlı; kilitlenen test başarısız sayılır)
çalıştırılacak. Kod uyarısız derlenmeli.
