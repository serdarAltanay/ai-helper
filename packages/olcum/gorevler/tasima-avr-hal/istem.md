# AVR uygulamasını HAL'e taşı

`src/uygulama.c` bir ATmega328P kartı için yazılmış küçük bir uygulama: durum LED'ini yakıp söndürüyor,
bir düğmeyle yanıp sönme hızını değiştiriyor ve UART'tan mesaj gönderiyor. Kod doğrudan AVR
yazmaçlarını (`PORTB`, `TCCR0A`, `UCSR0B`, ...) ve `ISR`/`sei`/`cli` makrolarını kullanıyor; bu yüzden
yalnızca avr-gcc ile derleniyor ve masaüstünde test edilemiyor.

Ürün başka bir mikrodenetleyiciye geçecek. Uygulamayı, `include/hal.h`'deki kart bağımsız arayüzü
kullanacak ve `include/uygulama.h`'deki iki işlevi sağlayacak şekilde taşı:

- `uygulama_baslat()`: AVR sürümündeki `main()`'in döngüden önceki kısmı (pin, UART, zamanlayıcı
  kurulumu, kesmeleri açma, açılış mesajı).
- `uygulama_adim()`: sonsuz döngünün tek turu; o ana kadar biriken tüm tikleri işler ve döner.

Gözlenen davranış birebir aynı kalmalı: zamanlayıcı frekansı ve UART hızı AVR yapılandırmasının
karşılığı olmalı, LED'in her geçişi aynı tikte olmalı, düğme kararlılık süresi ve mod geçişleri ile
UART mesajları aynı olmalı. Kesme ile paylaşılan veriye erişim kesme güvenliğini korumalı.

- `src/uygulama.c` artık AVR başlıklarını içermemeli ve `main` tanımlamamalı; yalnızca `hal.h`
  kullanmalı. İstersen AVR'ye özgü HAL gerçeklemesini ayrı bir dosyaya (örn. `src/hal_avr.c`)
  yazabilirsin, ama testlerde yalnızca `src/uygulama.c` derlenir.
- `include/` ve `testler/` altındaki dosyaları değiştirme. `testler/sahte_hal.c` masaüstü testleri
  için HAL'in sahte gerçeklemesi; pin durumlarını, LED geçişlerinin zamanını (tik sayısı) ve UART
  çıktısını kaydeder.

## Derleme ve örnek test

```
clang -std=c11 -Wall -Wextra -Iinclude -Itestler src/uygulama.c testler/sahte_hal.c testler/ornek_test.c -o ornek_test.exe
./ornek_test.exe
```

Teslim sonrası tanımsız davranış denetimi açık, ayrıntılı zamanlama testleri çalıştırılacak. Kod
uyarısız derlenmeli.
