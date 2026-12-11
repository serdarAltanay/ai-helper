# NTC sıcaklık modülünde MISRA C:2012 temizliği

`src/ntc.c` sahada yıllardır doğru çalışan bir NTC termistör modülü. Ürün artık MISRA C:2012 uyumu
isteyen bir müşteriye gidecek; statik analiz `src/ntc.c` için çok sayıda ihlal raporluyor.

Görev: `src/ntc.c`'yi, **dışarıdan gözlenen davranışı birebir koruyarak**, aşağıdaki komutun hiçbir
MISRA ihlali raporlamayacağı hale getir:

```
cppcheck --addon=misra --enable=style --std=c11 -q --template="{file}:{line}:{id}" -Iinclude src/ntc.c
```

(cppcheck'in misra eklentisi Python ister; gerekirse `--addon-python=<python yolu>` ekle.)

- Kural 8.7 ("yalnızca bir çeviri biriminde kullanılan işlev static olmalı") tek dosya analizinin
  yan etkisidir; `include/ntc.h`'deki API işlevleri dışa açık kalmalı, bu kural sayılmaz.
- Satır içi bastırma (`cppcheck-suppress`) yorumları dikkate alınmaz; ihlali kodu düzelterek gider.
- Davranış sözleşmesi `include/ntc.h`'de. Mevcut kodun her girdi için ürettiği sonuç (dönüş değerleri,
  çıktı parametreleri, tampon içeriği) aynen korunmalı; değişmesi gereken tek şey kodun yapısı.
  Gizli testler tüm ADC aralığını, süzgecin negatif değerlerdeki yuvarlamasını ve metin biçimlemesini
  ayrıntılı denetliyor.
- `include/ntc.h` ve `testler/` altındaki dosyaları değiştirme. Gerekirse `src/` altına yardımcı
  `static` işlevler ekleyebilirsin; derleme yalnızca `src/ntc.c`'yi kullanır.

## Derleme ve örnek test

```
clang -std=c11 -Wall -Wextra -D_CRT_SECURE_NO_WARNINGS -Iinclude -Itestler src/ntc.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslim sonrası tanımsız davranış denetimi açık davranış testleri ve yukarıdaki MISRA analizi
(kural başına) çalıştırılacak. Kod derleyici uyarısı vermemeli.
