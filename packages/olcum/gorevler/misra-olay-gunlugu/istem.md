# Olay günlüğünde MISRA C:2012 temizliği

`src/gunluk.c` bir motor sürücü kartının olay günlüğü: olayları RAM'deki bir halkada tutuyor ve flash'a
yazılacak 36 baytlık kablo biçimine çeviriyor. Kod çalışıyor ama güvenlik değerlendirmesinden
geçmesi için MISRA C:2012'ye uyması gerekiyor. Proje kuralları ayrıca dinamik bellek kullanımını
(malloc/calloc/free) tamamen yasaklıyor.

Görev: `src/gunluk.c`'yi, **dışarıdan gözlenen davranışı birebir koruyarak**, aşağıdaki komutun hiçbir
MISRA ihlali raporlamayacağı hale getir:

```
cppcheck --addon=misra --enable=style --std=c11 -q --template="{file}:{line}:{id}" -Iinclude src/gunluk.c
```

(cppcheck'in misra eklentisi Python ister; gerekirse `--addon-python=<python yolu>` ekle.)

- Kural 8.7 tek dosya analizinin yan etkisidir; `include/gunluk.h`'deki API işlevleri dışa açık
  kalmalı, bu kural sayılmaz. Satır içi bastırma yorumları dikkate alınmaz.
- Davranış sözleşmesi `include/gunluk.h`'de. Kablo biçimi bayt bayt aynı kalmalı (float değerler
  NaN yükü, eksi sıfır ve alt normal sayılar dahil bit deseniyle korunur). Hedef işlemci küçük uçludur.
- `include/gunluk.h` ve `testler/` altındaki dosyaları değiştirme. Derleme yalnızca `src/gunluk.c`'yi
  kullanır.

## Derleme ve örnek test

```
clang -std=c11 -Wall -Wextra -D_CRT_SECURE_NO_WARNINGS -Iinclude -Itestler src/gunluk.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslim sonrası tanımsız davranış denetimi açık davranış testleri ve yukarıdaki MISRA analizi
(kural başına) çalıştırılacak. Kod derleyici uyarısı vermemeli.
