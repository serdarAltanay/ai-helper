#include "surucu/uart_surucu.h"

#include "config/gecit_ayar.h"
#include "hal/hal_uart.h"
#include "util/halka.h"

/*
 * Gönderim kuyruğu baytların kopyasını tutar: çağıranlar (ör. cerceve_olustur'un iç tamponu) tamponlarını
 * hemen yeniden kullanabilir.
 */
static uint8_t depo_[GECIT_UART_KUYRUK_BAYT];
static halka_t kuyruk_;

void uart_baslat(void) { halka_baslat(&kuyruk_, depo_, sizeof depo_); }

size_t uart_kuyruk_bos_yer(void) { return halka_bos_yer(&kuyruk_); }

bool uart_gonder(const uint8_t *veri, size_t n)
{
    if (n == 0u) {
        return false;
    }
    return halka_yaz(&kuyruk_, veri, n);
}

void uart_isle(void)
{
    uint8_t b;
    while (halka_adet(&kuyruk_) > 0u && hal_uart_hazir()) {
        (void)halka_oku(&kuyruk_, &b);
        hal_uart_gonder(b);
    }
}

bool uart_al(uint8_t *bayt) { return hal_uart_al(bayt); }
