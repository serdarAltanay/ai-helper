#ifndef HAL_H
#define HAL_H

/*
 * Kart bağımsız donanım soyutlama katmanı. Uygulama kodu yalnızca bu arayüzü kullanır.
 */

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef enum {
    HAL_PIN_LED = 0,  /* durum LED'i: yüksek seviye = yanık */
    HAL_PIN_DUGME = 1 /* mod düğmesi: basılıyken pini toprağa çeker */
} hal_pin_t;

typedef void (*hal_tik_fn)(void);

/* Pini çıkış yapar ve ilk seviyesini ayarlar. */
void hal_gpio_cikis(hal_pin_t pin, bool ilk_seviye);
/* Pini giriş yapar; pullup true ise iç çekme direnci açılır. */
void hal_gpio_giris(hal_pin_t pin, bool pullup);
void hal_gpio_yaz(hal_pin_t pin, bool seviye);
/* Pinin elektriksel seviyesi (true = yüksek). */
bool hal_gpio_oku(hal_pin_t pin);

/* fn'yi kesme bağlamında saniyede hz kez çağıran zamanlayıcıyı başlatır. */
void hal_tik_baslat(uint32_t hz, hal_tik_fn fn);

/* UART'ı 8N1, verilen baud hızıyla açar (yalnızca gönderim). */
void hal_uart_baslat(uint32_t baud);
/* Baytları gönderir; hepsi gönderilene kadar bloklar. */
void hal_uart_yaz(const uint8_t *veri, size_t n);

/* Genel kesme maskesi. Sistem açılışta kesmeler kapalı başlar. */
void hal_kesme_kapat(void);
void hal_kesme_ac(void);

#endif
