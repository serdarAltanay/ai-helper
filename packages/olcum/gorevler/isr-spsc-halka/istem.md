# Kesme güvenli SPSC halka tampon

UART alım kesmesinden ana döngüye bayt taşımak için kilitsiz, tek üretici / tek tüketici (SPSC) bir halka tampon
gerekiyor. İskelet `include/halka.hpp` içinde (`SpscHalka<T, N, Indeks>`); sınıfı bu dosyada tamamla.

## Gereksinimler

- `it()` yalnızca üretici (kesme), `al()` yalnızca tüketici (ana döngü) tarafından çağrılır; ikisi aynı anda
  çalışabilir. Kilit, kesme kapatma ya da `std::mutex` kullanma; paylaşılan indeksler için `std::atomic` ve uygun
  bellek sıralaması (acquire/release) kullan.
- Kapasite tam olarak `N` elemandır (bir hücre boş bırakılmaz): `N` eleman sığar, `N+1`'inci `it()` `false` döner.
- Doluyken `it()` `false` döndürür ve hiçbir şeyi değiştirmez; boşken `al()` `false` döndürür ve `deger`'e
  dokunmaz. Elemanlar FIFO sırasıyla çıkar.
- İndeksler `Indeks` türündedir (varsayılan `std::size_t`, ama küçük MCU'larda `uint8_t` gibi dar bir tür de
  seçilebilir). Okuma/yazma sayaçları serbestçe artar ve türün sınırında taşarak sarar; tampon bu sarmada da doğru
  çalışmalı (`boyut()`, `dolu()` dahil). `N`, `Indeks`'in değer aralığının yarısından büyük olmamalı.
- `boyut()`, `bos()`, `dolu()` her iki taraftan çağrılabilir.
- `kapasite()` `constexpr` kalmalı. Dinamik bellek kullanma.

`testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -O1 -Iinclude -Itestler testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra çok iş parçacıklı ve dar indeksli kapsamlı testler çalıştırılacak. Kod uyarısız derlenmeli.
