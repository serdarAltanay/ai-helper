# Sensör ağ geçidi ürün yazılımı

Kart, I2C üzerindeki TMP-H sıcaklık/nem sensörünü ve pil gerilimini örnekler, dönem özetlerini seri hat
üzerinden çerçeveli telemetri olarak gönderir ve aynı hattan gelen komutları yanıtlar.

## Katmanlar

| Dizin       | İçerik |
|-------------|--------|
| `config/`   | Derleme zamanı sabitleri (`gecit_ayar.h`) |
| `hal/`      | Donanım soyutlama arayüzleri (kartta BSP, masaüstünde `testler/sahte_hal.c` gerçekler) |
| `util/`     | Halka tampon, CRC-16, bayt sırası, sabit nokta yardımcıları, olay günlüğü |
| `surucu/`   | Sensör, ADC ve UART sürücüleri |
| `protokol/` | Çerçeveleme, telemetri kodlama, komut işleme |
| `uygulama/` | Ölçüm toplama, görev zamanlayıcı, kalıcı ayarlar, durum sayaçları, ana akış (`gecit.c`) |
| `hedef/`    | Kart giriş noktası |
| `testler/`  | Sahte HAL ve masaüstü testleri |

Her modülün sözleşmesi (birimler, yuvarlama, sahiplik, hata davranışı) kendi başlığındaki açıklamadadır.

## Veri akışı

```
sensör/ADC ──(100 ms, ornek_gorevi)──► olcum toplayıcı
                                           │ (telemetri_ms, telemetri_gorevi)
                                           ▼
                         telemetri_kodla ─► cerceve_olustur ─► uart_gonder ─► uart_isle ─► HAL UART
HAL UART ─► uart_al ─► cerceve_bayt_isle ─► komut_isle ─► (yanıt) cerceve_olustur ─► uart_gonder
```

## Masaüstünde derleme

```
clang -std=c11 -Wall -Wextra -O1 -fsanitize=undefined -fsanitize-trap=undefined -I. -Itestler util/halka.c util/crc16.c util/sabit_nokta.c util/gunluk.c surucu/sicaklik_sensor.c surucu/adc_kanal.c surucu/uart_surucu.c protokol/cerceve.c protokol/telemetri.c protokol/komut.c uygulama/olcum.c uygulama/zamanlayici.c uygulama/ayarlar.c uygulama/durum.c uygulama/gecit.c testler/sahte_hal.c testler/ornek_test.c -o ornek_test.exe
```
