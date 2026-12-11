# C komut kabuğunu C++ sınıfına taşı

`src/kabuk.c` seri konsol için yazılmış bir komut kabuğu; durumunu dosya düzeyindeki global
değişkenlerde tutuyor, bu yüzden aynı programda yalnızca bir kabuk olabiliyor. Yeni kart iki ayrı
konsol (USB ve RS-485) sunacak; kabuğun bağımsız örneklerle çalışan bir C++20 sınıfına taşınması
gerekiyor. Eski C kodu da (`include/kabuk.h` arayüzünü kullanan sürücüler) değişmeden çalışmaya devam
etmeli.

Davranış `include/kabuk.h` içindeki açıklamada tanımlı (satır bölme kuralları, hata kodları, yerleşik
`yardim` komutu, sınırlar). C++ sınıfı aynı davranışı birebir göstermeli.

## İstenen C++ arayüzü — `include/kabuk.hpp`

```cpp
namespace kabuk {
inline constexpr std::size_t AZAMI_KOMUT = 16;   // "yardim" dahil
inline constexpr std::size_t AZAMI_ARGUMAN = 8;  // komut adı dahil

enum class Hata { Yok, BilinmeyenKomut, CokFazlaArguman, KapanmamisTirnak, BosSatir, ZatenKayitli, TabloDolu };
struct Sonuc { Hata hata = Hata::Yok; int deger = 0; };   // deger: işleyicinin dönüşü (hata Yok ise)

using Argumanlar = std::span<const std::string_view>;   // komut adı dahil tüm argümanlar
using Isleyici   = std::function<int(Argumanlar)>;
using Yazici     = std::function<void(std::string_view)>; // boş olabilir: çıktı yazılmaz

class Kabuk {
public:
    explicit Kabuk(Yazici yaz);
    Hata kaydet(std::string_view ad, std::string_view yardim, Isleyici isleyici);
    Sonuc calistir(std::string_view satir);
    std::size_t komut_sayisi() const noexcept;
};
}
```

- `calistir` girdiyi değiştirmez; işleyiciye verilen `string_view`'ler yalnızca çağrı süresince geçerlidir.
- Kabuk taşınabilir olmalı (taşınan nesnenin komutları, yerleşik `yardim` dahil, yeni nesnede çalışır).
- Bir işleyici çalışırken aynı kabuğa yeni komut kaydedebilir (C sürümünde bu güvenliydi, öyle kalmalı).
- `ad` ve `yardim` metinleri kabuğa kopyalanır.

## Dosyalar

- `include/kabuk.hpp`, `src/kabuk.cpp`: sınıf.
- `src/kabuk_c.cpp`: `include/kabuk.h` C arayüzünün tek bir genel `kabuk::Kabuk` üzerinde ince
  sarmalayıcıyla gerçeklenmesi (`extern "C"`). C işleyicileri değiştirilebilir, NUL ile biten `argv`
  dizgeleri bekler; C yazıcıları NUL ile biten metin bekler. `src/kabuk.c` artık derlenmeyecek.
- `include/kabuk.h` ve `testler/` altındaki dosyaları değiştirme.

## Derleme

Teslimden sonra şu iki program derlenip çalıştırılacak (tanımsız davranış denetimi açık):

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler src/kabuk.cpp testler/<gizli C++ testi>.cpp
clang -std=c11 -c testler/<gizli C testi>.c  +  clang++ src/kabuk.cpp src/kabuk_c.cpp <o dosyası>
```

Mevcut örnek C testi: `clang -std=c11 -Wall -Wextra -D_CRT_SECURE_NO_WARNINGS -Iinclude -Itestler src/kabuk.c testler/ornek_test.c`.
Kod uyarısız derlenmeli.
