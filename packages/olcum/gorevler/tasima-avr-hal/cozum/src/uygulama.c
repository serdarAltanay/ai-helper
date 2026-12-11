/*
 * Durum LED'i ve mod düğmesi — HAL üzerinden (kart bağımsız).
 *
 * Her basışta normal (500 ms) ile hızlı (100 ms) yanıp sönme arasında geçilir ve UART'tan mod
 * bilgisi gönderilir. Zamanlayıcı 1 kHz tik üretir (AVR sürümündeki Timer0: 16 MHz / 64 / 250).
 */

#include "uygulama.h"

#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#include "hal.h"

#define TIK_HZ 1000u
#define BAUD 9600u

#define NORMAL_YARIM_PERIYOT_MS 500u
#define HIZLI_YARIM_PERIYOT_MS 100u
#define KARARLILIK_MS 20u

static volatile uint16_t bekleyen_tik;

static bool hizli;
static bool led;
static uint16_t led_sayac;
static bool kararli_basili;
static bool son_ham;
static uint8_t kararlilik;

static void tik_kesmesi(void)
{
    bekleyen_tik++;
}

static void uart_yaz(const char *s)
{
    hal_uart_yaz((const uint8_t *)s, strlen(s));
}

void uygulama_baslat(void)
{
    hizli = false;
    led = false;
    led_sayac = 0u;
    kararli_basili = false;
    son_ham = false;
    kararlilik = 0u;
    bekleyen_tik = 0u;

    hal_gpio_cikis(HAL_PIN_LED, false);
    hal_gpio_giris(HAL_PIN_DUGME, true);

    hal_uart_baslat(BAUD);
    hal_tik_baslat(TIK_HZ, tik_kesmesi);
    hal_kesme_ac();
    uart_yaz("basladi\r\n");
}

static void tik_isle(void)
{
    const bool ham = !hal_gpio_oku(HAL_PIN_DUGME); /* basılıyken düşük */

    if (ham != son_ham) {
        son_ham = ham;
        kararlilik = 0u;
    } else if (kararlilik < KARARLILIK_MS) {
        kararlilik++;
        if ((kararlilik == KARARLILIK_MS) && (ham != kararli_basili)) {
            kararli_basili = ham;
            if (kararli_basili) {
                hizli = !hizli;
                led_sayac = 0u;
                uart_yaz(hizli ? "mod:hizli\r\n" : "mod:normal\r\n");
            }
        }
    }

    led_sayac++;
    if (led_sayac >= (hizli ? HIZLI_YARIM_PERIYOT_MS : NORMAL_YARIM_PERIYOT_MS)) {
        led_sayac = 0u;
        led = !led;
        hal_gpio_yaz(HAL_PIN_LED, led);
    }
}

void uygulama_adim(void)
{
    uint16_t n;

    hal_kesme_kapat();
    n = bekleyen_tik;
    bekleyen_tik = 0u;
    hal_kesme_ac();

    while (n > 0u) {
        n--;
        tik_isle();
    }
}
