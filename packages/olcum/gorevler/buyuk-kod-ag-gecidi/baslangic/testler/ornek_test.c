/* Örnek senaryo: varsayılan ayarlarla 3,5 saniye çalıştır, gönderilen telemetri çerçevelerini say. */
#include <string.h>

#include "config/gecit_ayar.h"
#include "protokol/telemetri.h"
#include "test.h"
#include "testler/sahte_hal.h"
#include "uygulama/gecit.h"

static size_t telemetri_say(const uint8_t *b, size_t n)
{
    size_t adet = 0;
    size_t i = 0;
    while (i + 5u <= n) {
        if (b[i] != 0x7Eu) {
            ++i;
            continue;
        }
        if (b[i + 2u] == TELEMETRI_TIP) {
            ++adet;
        }
        i += (size_t)b[i + 1u] + 5u;
    }
    return adet;
}

static void varsayilan_telemetri(void)
{
    static uint8_t tx[8192];
    size_t n = 0;
    sahte_sifirla();
    sahte_adc_ayarla(GECIT_PIL_ADC_KANALI, 2048u);
    gecit_baslat();
    for (uint32_t t = 1; t <= 3500u; ++t) {
        sahte_saat_ayarla(t);
        gecit_adim();
        n += sahte_uart_tx_al(&tx[n], sizeof tx - n);
    }
    TEST_ESIT(3u, telemetri_say(tx, n)); /* 1000, 2000 ve 3000 ms */
}

int main(void)
{
    TEST_CALISTIR(varsayilan_telemetri);
    return TEST_SONUC();
}
