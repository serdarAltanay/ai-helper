# Statik bellek havuzu

Heap kullanılmayan bir projede sabit boyutlu mesaj tamponları için bir blok havuzu gerekiyor. Arayüz, yapı ve
kurallar `include/havuz.h` içinde ayrıntılı yazılı; uygulamayı `src/havuz.c` dosyasına yaz.

Özet:

- Havuz, çağıranın verdiği bellek bölgesini eşit bloklara böler; `malloc`/`free` ya da başka bir ayırıcı
  kullanılmaz. Blok boyutu ve ilk bloğun adresi başlıkta tarif edildiği gibi hizalanır; bellek bölgesinin
  başlangıcı hizalı olmayabilir.
- `havuz_al` ve `havuz_birak` sabit zamanda (O(1)) çalışmalı: blok sayısıyla orantılı arama yapma. Boş bloklar
  için ek bellek ayırma; boş bloğun kendi alanı kullanılabilir.
- `havuz_birak` havuza ait olmayan, blok başlangıcı olmayan ya da zaten boş olan bloğu reddetmeli (başlıktaki
  dönüş kodlarıyla) ve bu durumda havuzu değiştirmemeli.
- Birden fazla havuz aynı anda kullanılabilir; global durum olmamalı.

`include/havuz.h` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/havuz.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra kapsamlı testler (tanımsız davranış denetimi açık) çalıştırılacak. Kod uyarısız derlenmeli.
