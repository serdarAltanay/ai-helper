# UART sürücüsü kod incelemesi

Bir STM32 benzeri USART için yazılmış kesme tabanlı sürücü (`include/uart.h`, `include/uart_reg.h`,
`include/port.h`, `src/uart.c`) sürüm öncesi incelemeye geldi. Hedef tek çekirdekli bir Cortex-M;
`uart_kesme()` USART IRQ işleyicisinden, diğer işlevler ana döngüden çağrılıyor. Davranış sözleşmesi
`include/uart.h` içindeki açıklamalarda, yazmaç davranışı `include/uart_reg.h` içinde.

Kodu **değiştirme**. Bulduğun gerçek hataları proje kökünde `bulgular.json` dosyasına yaz:

```json
[
  { "dosya": "src/uart.c", "satir": 42, "tur": "tasma", "aciklama": "Ne yanlış, hangi durumda ne olur." }
]
```

- `dosya`: proje köküne göre yol (`src/uart.c` gibi).
- `satir`: hatanın bulunduğu satır (1'den başlar). Eksik bir işlem söz konusuysa, eksikliğin olması
  gereken yerin hemen yanındaki satırı ver.
- `tur`: kısa bir etiket; örn. `tasma`, `eszamanlilik`, `kesme`, `donanim`, `tip`, `sifira-bolme`,
  `bellek`, `mantik`.
- `aciklama`: hatanın ne olduğu ve hangi koşulda ortaya çıktığı.

Her hatayı bir kez yaz. Yalnızca gerçek hataları (yanlış davranış, tanımsız davranış, sözleşmeye
aykırılık) bildir; stil, adlandırma ya da "şöyle daha iyi olur" türü öneriler yanlış bulgu sayılır ve
puanı düşürür. Puanlama, beklenen hatalarla dosya ve satır (±2) eşleşmesine göre yapılır.
