# Telemetri toplayıcıdaki veri yarışları

`Telemetri` sınıfı (`include/telemetri.hpp`, `src/telemetri.cpp`) birçok iş parçacığından aynı anda
kullanılıyor. Tek iş parçacığında doğru çalışıyor ama yük altında:

- paket ve bayt sayaçları gerçek değerin altında kalıyor,
- okuyucular ara sıra tutarsız (kontrol alanı uymayan) ya da geriye giden örnekler görüyor, bazen okuma
  hiç bitmiyor,
- olay listesi eksik çıkıyor ya da program çöküyor,
- açık oturum sayısı zaman zaman sınırı aşıyor.

Başlıktaki yorumlarda yazan sözleşmeyi her eşzamanlı kullanımda sağlayacak şekilde veri yarışlarını
gider. Çözüm C++ bellek modeline göre doğru olmalı (yalnızca "x86'da çalışıyor" yetmez; tanımsız
davranış bırakma). Genel arayüzü değiştirme; özel üyeleri değiştirebilirsin. `testler/` altındaki
dosyaları değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler src/telemetri.cpp testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra çok iş parçacıklı stres testleri (süre sınırlı) çalıştırılacak. Kod uyarısız derlenmeli.
