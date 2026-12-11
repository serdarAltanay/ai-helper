# Arena ayırıcıyı düzelt

`src/arena.c` içindeki arena ayırıcı, `include/arena.h` başındaki sözleşmeye uymuyor. Sahada ve testlerde
şunlar görüldü:

- Bölge başlangıcı hizalı olmayan bir arenada (ör. bir yapının ortasından verilen tampon) DMA tanımlayıcıları
  için istenen 8 ve 32 bayt hizalı bloklar hizasız çıkıyor.
- Fuzz testinde çok büyük `boyut` ya da `adet` değerleriyle yapılan isteklere NULL yerine geçerli görünen
  işaretçiler döndü; ardından arenadaki önceki bloklar bozuldu.
- Yanlışlıkla eski bir işaretle yapılan `arena_geri_al` çağrısından sonra `arena_bos` anlamsız değerler
  verdi.
- `arena_yeniden_boyutla` bazen arena dolu olduğu halde başarılı dönüyor, bazen de taşıdığı bloğun dışına
  yazıyor.

Başlıktaki sözleşmenin tamamını sağlayacak şekilde `src/arena.c` dosyasını düzelt. Arayüz değişmemeli;
`include/arena.h` ve `testler/` altındaki dosyaları değiştirme.

## Derleme ve test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/arena.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslimden sonra kapsamlı testler (tanımsız davranış denetimi açık) çalıştırılacak. Kod uyarısız derlenmeli.
