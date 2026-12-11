#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#include "sahte_hal.h"
#include "test.h"
#include "test_ayri.h"
#include "uygulama.h"

static void calistir(uint32_t tik)
{
    for (uint32_t i = 0; i < tik; ++i) {
        sahte_tik();
        uygulama_adim();
    }
}

/* LED geçişlerinin zamanlarını ve seviyelerini karşılaştırır (seviyeler on/off sırayla). */
static void gecisler_esit(const uint32_t *zamanlar, size_t n, bool ilk_seviye)
{
    const sahte_gecis_t *g = sahte_led_gecisleri();
    TEST_ESIT(n, sahte_led_gecis_sayisi());
    const size_t m = n < sahte_led_gecis_sayisi() ? n : sahte_led_gecis_sayisi();
    for (size_t i = 0; i < m; ++i) {
        if (g[i].zaman != zamanlar[i] || g[i].seviye != (((i % 2u) == 0u) ? ilk_seviye : !ilk_seviye)) {
            TEST_ESIT(zamanlar[i], g[i].zaman);
            TEST_ESIT((((i % 2u) == 0u) ? ilk_seviye : !ilk_seviye), g[i].seviye);
            break;
        }
    }
}

static void baslatma(void)
{
    sahte_sifirla();
    uygulama_baslat();
    TEST_KONTROL(sahte_led_cikis_mi());
    TEST_KONTROL(!sahte_led());
    TEST_KONTROL(sahte_dugme_pullup_giris_mi());
    TEST_ESIT(9600, sahte_baud());
    TEST_ESIT(1000, sahte_tik_hz());
    TEST_KONTROL(sahte_kesmeler_acik());
    TEST_METIN("basladi\r\n", sahte_uart());
    calistir(100);
    TEST_ESIT(0, sahte_led_gecis_sayisi());
    TEST_METIN("basladi\r\n", sahte_uart());
    TEST_ESIT(0, sahte_hata_sayisi());
}

static void normal_yanip_sonme(void)
{
    static const uint32_t z[] = {500, 1000, 1500, 2000, 2500};
    sahte_sifirla();
    uygulama_baslat();
    calistir(2999);
    gecisler_esit(z, 5, true);
    TEST_ESIT(0, sahte_hata_sayisi());
}

static void basis_hizli_mod(void)
{
    static const uint32_t z[] = {500, 1000, 1119, 1219, 1319, 1419, 1519, 1619, 1719, 1819, 1919};
    sahte_sifirla();
    uygulama_baslat();
    calistir(999);
    sahte_dugme(true);
    calistir(19); /* tik 1000..1018 */
    TEST_METIN("basladi\r\n", sahte_uart());
    calistir(1); /* tik 1019: henüz kararlı değil */
    TEST_METIN("basladi\r\n", sahte_uart());
    calistir(1); /* tik 1020: kabul */
    TEST_METIN("basladi\r\nmod:hizli\r\n", sahte_uart());
    calistir(479); /* tik 1499'a kadar */
    sahte_dugme(false);
    calistir(501); /* tik 2000'e kadar */
    gecisler_esit(z, 11, true);
    TEST_METIN("basladi\r\nmod:hizli\r\n", sahte_uart());
    TEST_ESIT(0, sahte_hata_sayisi());
}

static void titresim_yok_sayilir(void)
{
    sahte_sifirla();
    uygulama_baslat();
    calistir(100);
    for (int i = 0; i < 20; ++i) {
        sahte_dugme((i % 2) == 0);
        calistir(19);
    }
    sahte_dugme(false);
    calistir(300);
    TEST_METIN("basladi\r\n", sahte_uart());
    static const uint32_t z[] = {500};
    gecisler_esit(z, 1, true);
    TEST_ESIT(0, sahte_hata_sayisi());
}

static void ikinci_basis_normale_doner(void)
{
    sahte_sifirla();
    uygulama_baslat();
    calistir(999);
    sahte_dugme(true);
    calistir(100); /* 1000..1099 */
    sahte_dugme(false);
    calistir(900); /* 1100..1999 */
    sahte_dugme(true);
    calistir(100); /* 2000..2099 */
    sahte_dugme(false);
    calistir(1000); /* ..3099 */
    TEST_METIN("basladi\r\nmod:hizli\r\nmod:normal\r\n", sahte_uart());
    const sahte_gecis_t *g = sahte_led_gecisleri();
    const size_t n = sahte_led_gecis_sayisi();
    /* hızlı modda son geçiş 1919 + 100k; normal moda dönüş 2020'de, sonraki geçiş 2519 ve 3019 */
    TEST_KONTROL(n >= 3u);
    if (n >= 3u) {
        TEST_ESIT(3019, g[n - 1u].zaman);
        TEST_ESIT(2519, g[n - 2u].zaman);
        TEST_ESIT(2019, g[n - 3u].zaman);
    }
    TEST_ESIT(0, sahte_hata_sayisi());
}

static void biriken_tikler(void)
{
    sahte_sifirla();
    uygulama_baslat();
    for (int i = 0; i < 499; ++i) {
        sahte_tik();
    }
    uygulama_adim();
    TEST_ESIT(0, sahte_led_gecis_sayisi());
    uygulama_adim();
    TEST_ESIT(0, sahte_led_gecis_sayisi());
    calistir(1);
    TEST_ESIT(1, sahte_led_gecis_sayisi());
    TEST_KONTROL(sahte_led());
    for (int i = 0; i < 1000; ++i) {
        sahte_tik();
    }
    uygulama_adim();
    TEST_ESIT(3, sahte_led_gecis_sayisi());
    TEST_KONTROL(sahte_led());
    TEST_KONTROL(sahte_kesmeler_acik());
    TEST_ESIT(0, sahte_hata_sayisi());
}

static void bastan_basili_dugme(void)
{
    sahte_sifirla();
    sahte_dugme(true);
    uygulama_baslat();
    calistir(20);
    TEST_METIN("basladi\r\n", sahte_uart());
    calistir(1);
    TEST_METIN("basladi\r\nmod:hizli\r\n", sahte_uart());
    calistir(99);
    static const uint32_t z[] = {120};
    gecisler_esit(z, 1, true);
    TEST_ESIT(0, sahte_hata_sayisi());
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(baslatma),           TEST_AYRI(normal_yanip_sonme),         TEST_AYRI(basis_hizli_mod),
    TEST_AYRI(titresim_yok_sayilir), TEST_AYRI(ikinci_basis_normale_doner), TEST_AYRI(biriken_tikler),
    TEST_AYRI(bastan_basili_dugme),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
