# Genel sinyal yardımcıları (concepts + ranges)

Test tezgâhı yazılımında ADC kayıtlarını işlemek için genel yardımcılar istiyoruz: `include/sinyal.hpp`
(tek başlık). İskelet dosyada; `TODO` olan yerleri tamamla. Fonksiyon adlarını, parametre sırasını ve
dönüş tiplerini (`kanal` hariç) koru.

- `Ornek<T>`: aritmetik tipler, ama `bool` (const/volatile nitelikli olanlar dahil) değil.
- `OrnekAraligi<R>`: elemanları `Ornek` olan, en az tek geçişli (input) aralıklar. Fonksiyonlar tek
  geçişli aralıklarla (ör. `std::ranges::istream_view`) ve görünüm zincirleriyle de çalışmalı.
- Uygun olmayan argümanlarla yapılan çağrılar kısıtlarla reddedilmeli (aşırı yükleme çözümünde aday
  olmamalı; ör. `ortalama(std::vector<std::string>{})` için `requires` ifadesi `false` vermeli).
- `ortalama(r)`: aritmetik ortalama (`double`); boş aralıkta `std::nullopt`. Büyük tamsayılarda taşma
  olmamalı.
- `kanal(s, n, k)`: `n` kanallı serpiştirilmiş örneklerden `k`. kanalı (`s[k]`, `s[k+n]`, ... — eksik son
  çerçevedekiler dahil) kopyalamadan, **tembel bir görünüm** olarak döndürür. Görünüm rastgele erişimli ve
  boyutlu (`sized_range`) olmalı. `n == 0` ya da `k >= n` ise boş görünüm.
- `esik_gecisleri(r, esik)`: `onceki < esik <= simdiki` olan indeksler (ilk eleman hiçbir zaman sayılmaz).
  Her ikisi de tamsayıysa karşılaştırma işaret güvenli olmalı (ör. işaretsiz bir değer hiçbir zaman -1'in
  altında sayılmaz); esik `Ornek` olmalı.
- `doyumlu_donustur<Hedef>(r)`: her örneği `Hedef`'e çevirir. `Hedef` `bool` olmayan bir tamsayı tipi
  olmalı. Kayan noktalı değerler en yakın tamsayıya yuvarlanır (yarılar sıfırdan uzağa), sonra `Hedef`
  aralığına doyurulur; NaN 0 olur, ±sonsuz doyurulur. Tamsayılar da doyurulur. Tanımsız davranış olmamalı.

`testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang++ -std=c++20 -Wall -Wextra -Iinclude -Itestler testler/ornek_test.cpp -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra kapsamlı testler (tanımsız davranış denetimi açık) çalıştırılacak. Kod uyarısız derlenmeli.
