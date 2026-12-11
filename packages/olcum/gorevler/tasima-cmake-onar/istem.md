# Bozuk CMake projesini onar

Saha ağ geçidi yazılımı (`gecit`) eski bir derleme betiğinden CMake'e taşınmış ama yapılandırma
yarım kalmış: proje şu haliyle yapılandırılamıyor ve derlenemiyor. C/C++ kaynak kodunda hata yok;
sorunlar CMake dosyalarında.

Proje yapısı:

- `kitapliklar/ortak` — yalnızca başlık dosyalarından oluşan yardımcılar (`#include <ortak/sonuc.hpp>`)
- `kitapliklar/protokol` — C ile yazılmış çerçeve/CRC kitaplığı (`#include <protokol/cerceve.h>`).
  Ürün yapılandırmasında çerçeve yükü 64 bayttır (`PROTOKOL_AZAMI_YUK=64`).
- `kitapliklar/ayar` — C++20 ayar deposu (`#include <ayar/ayar.hpp>`); protokol ve ortak'ı kullanır.
- `uygulama` — `gecit` programı; sürüm bilgisini `surum.h.in`'den üretilen `surum.h`'den alır.
- `testler` — birim testleri (`GECIT_TESTLER` seçeneği açıkken derlenir).

İstenen: aşağıdaki komutlar hatasız çalışmalı, `./yapi/gecit --surum` çıktısı `gecit 1.4.2` olmalı ve
testler geçmeli. Sürüm numarası (1.4.2) tek yerde, `project()` tanımında tutulmalı. Kitaplıklar, kendi
genel başlıklarını kullanan her hedefin (C ya da C++) ek ayar yapmadan derlenebileceği ve aynı veri
düzenini göreceği şekilde tanımlanmalı. Testler yalnızca `ayar` hedefine bağlanır.

```
cmake -S . -B yapi -G Ninja -DCMAKE_MAKE_PROGRAM=<ninja> -DCMAKE_C_COMPILER=<clang> -DCMAKE_CXX_COMPILER=<clang++> -DCMAKE_TOOLCHAIN_FILE=cmake/arac-zinciri.cmake -DCMAKE_BUILD_TYPE=Debug -DGECIT_TESTLER=ON
cmake --build yapi
./yapi/gecit --surum
./yapi/birim_testler
```

- Yalnızca CMake dosyalarını (`CMakeLists.txt`) değiştir; kaynak/başlık dosyalarına, `cmake/` ve
  `testler/` altındakilere dokunma. Teslimden sonra `testler/` klasörü ek gizli testlerle (C ve C++
  kaynakları içeren, yalnızca `ayar`'a bağlanan bir test programı) değiştirilecek.
- Programlar `yapi/` klasörünün kökünde oluşmalı (kök `CMakeLists.txt`'deki
  `CMAKE_RUNTIME_OUTPUT_DIRECTORY` ayarı bunu sağlıyor).
