# COBS kodlayıcı ve çözücü

Seri hatta paketleri `0x00` sınırlayıcısıyla ayırıyoruz; paket içinde `0x00` kalmaması için COBS (Consistent
Overhead Byte Stuffing, Cheshire & Baker) kullanacağız. Arayüz `include/cobs.hpp` içinde; uygulamayı
`src/cobs.cpp` dosyasına yaz.

## Kodlama kuralları (standart COBS)

- Girdi, sonuna sanal bir `0x00` eklenmiş gibi `0x00` baytlarından bloklara bölünür. Her blok, bloktaki sıfır
  olmayan bayt sayısının bir fazlası olan bir **kod baytı** ve ardından o baytlarla yazılır.
- Bir blok 254 sıfır olmayan bayta ulaşırsa kod baytı `0xFF` olur ve bu blok sonrasında bir sıfır **temsil
  etmez**; kodlama yeni bir blokla sürer. Girdi tam böyle bir 254'lük blokla bitiyorsa sona ek kod baytı eklenmez.
- Boş girdinin kodu `{0x01}`'dir. Kodlanmış çıktıda hiç `0x00` olmaz; sınırlayıcıyı çağıran ekler.
- Örnek: `11 22 00 33` → `03 11 22 02 33`; `00` → `01 01`.

## Çözme

- Kodlamanın tersi. Girdi sınırlayıcı içermez. Boş girdi, içinde `0x00` bulunan girdi ya da kod baytının
  belirttiği uzunluğun kalan veriden uzun olduğu girdi **geçersizdir** → `std::nullopt`.
- Çıkış tamponu yetmezse her iki fonksiyon da `std::nullopt` döndürür (tampon taşırılmaz).
- Dinamik bellek kullanma; yalnızca verilen `std::span`'lerle çalış.

`include/cobs.hpp` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler src/cobs.cpp testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra blok sınırlarını ve rastgele gidiş-dönüşü deneyen kapsamlı testler çalıştırılacak.
