# Katı JSON belirteçleyici (C11, dinamik bellek yok)

Cihazın yapılandırması ve uzaktan komutları JSON olarak geliyor. Gelen veri güvenilmez: bozuk, yarım
kalmış ya da kasıtlı olarak aşırı iç içe olabilir. Çağıran taraf kendi verdiği belirteç dizisiyle
çalışıyor; hata olduğunda kullanıcıya hatanın tam yerini göstermek istiyor.

`include/json.h`'deki `json_ayristir` ve `json_dizgi_coz` işlevlerini `src/json.c`'de gerçekle.
Dilbilgisi, belirteç alanlarının anlamı (sınırlar, çocuk sayısı, üst indeks), sayma kipi, hata
kodları ve her hata için bildirilecek konum başlıktaki açıklamada. Özetle:
- belge RFC 8259'a göre katı biçimde doğrulanır (sondaki virgül, başta sıfır, tek tırnak vb. yok);
- hata konumu, girişin geçerli bir belgenin öneki olmaktan çıktığı bayttır; giriş erken biterse
  `JSON_HATA_EKSIK`;
- belirteç dizisi yetmezse ya da derinlik sınırı aşılırsa ilgili hata, belgedeki sıraya göre ilk
  karşılaşılan hata olarak bildirilir;
- `json_dizgi_coz` kaçışları çözüp UTF-8 üretir (vekil çiftleri dahil).

Dinamik bellek kullanma; giriş NUL ile bitmek zorunda değil ve sınırının ötesi okunmamalı. Megabaytlık
belgeler de hızlı ayrıştırılmalı.

## Derleme ve çalıştırma

```
clang -std=c11 -Wall -Wextra -O1 -fsanitize=undefined -fsanitize-trap=undefined -Iinclude -Itestler src/json.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslim sonrası çok sayıda geçerli/geçersiz girişle kapsamlı gizli testler aynı biçimde çalıştırılacak
(her test için süre sınırı 10 saniye). `include/json.h` ve `testler/` altındaki dosyaları değiştirme;
kod uyarısız derlenmeli.
