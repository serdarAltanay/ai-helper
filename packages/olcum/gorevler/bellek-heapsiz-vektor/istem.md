# Heap'siz sabit kapasiteli vektör

Heap kullanımının yasak olduğu bir projede `std::vector` yerine kullanılacak `SabitVektor<T, N>` şablonunu
tamamla. İskelet `include/sabit_vektor.hpp` içinde; tüm uygulama bu başlıkta olacak.

## Gereksinimler

- Elemanlar nesnenin **içindeki** depoda tutulur; hiçbir işlem `new`/`malloc` ile yığın belleği kullanmaz.
- Boş bir `SabitVektor` hiç `T` nesnesi kurmaz; yalnızca gerçekten eklenen elemanlar kurulur ve kaldırılan ya da
  kap yok edilirken kalan elemanlar tam bir kez yok edilir. `T`'nin varsayılan kurucusu olmayabilir.
- Elemanlar `alignof(T)`'ye uygun hizalanmalı (ör. `alignas(32)` bir tür).
- `push_back` (kopya ve taşıma) ve `emplace_back`: kap doluysa hiçbir şey yapmadan sırasıyla `false` /
  `nullptr` döndürür; başarıda `true` / yeni elemanın adresi.
- `pop_back` son elemanı yok eder (boşsa etkisiz); `clear` tüm elemanları yok eder.
- `insert(konum, v)`: `konum ≤ size()` ve yer varsa `v`'yi `konum`'a koyar, sonrakileri bir kaydırır (taşıma
  ile); aksi hâlde `false`. `v` kabın kendi elemanlarından birine referans olabilir.
- `erase(konum)`: `konum < size()` ise elemanı kaldırır, sonrakileri sola kaydırır; aksi hâlde `false`.
- Kopyalama kurucusu ve atama: elemanları kopyalar (kendine atama güvenli). Taşıma kurucusu ve atama:
  elemanları tek tek taşır, kopyalamaz; **taşınan kaynak boş kalır** ve yeniden kullanılabilir.
- `size`, `capacity` (`constexpr`), `empty`, `full`, `data`, `operator[]`, `begin`/`end` var olan arayüzle
  çalışmalı.

`testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra kurulum/yok etme sayılarını ve yığın kullanımını ölçen kapsamlı testler çalıştırılacak.
