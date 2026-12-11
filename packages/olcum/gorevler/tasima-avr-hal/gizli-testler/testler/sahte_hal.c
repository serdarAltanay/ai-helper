#include "sahte_hal.h"

#include <string.h>

#include "hal.h"

enum { MOD_YOK, MOD_CIKIS, MOD_GIRIS, MOD_GIRIS_PULLUP };

static struct {
    int mod[2];
    bool cikis_seviye[2];
    bool dugme_basili;
    uint32_t zaman;
    sahte_gecis_t gecis[SAHTE_AZAMI_GECIS];
    size_t gecis_n;
    char uart[4096];
    size_t uart_n;
    uint32_t baud;
    uint32_t tik_hz;
    hal_tik_fn tik_fn;
    bool kesme_acik;
    unsigned bekleyen;
    unsigned hata;
    const char *son_hata;
} s;

static void hata(const char *m)
{
    s.hata++;
    s.son_hata = m;
}

void sahte_sifirla(void)
{
    memset(&s, 0, sizeof s);
    s.son_hata = "";
}

static void bekleyenleri_ver(void)
{
    while (s.kesme_acik && s.bekleyen > 0u && s.tik_fn != NULL) {
        s.bekleyen--;
        s.kesme_acik = false; /* kesme işleyicisi içinde kesmeler kapalı */
        s.tik_fn();
        s.kesme_acik = true;
    }
}

void sahte_tik(void)
{
    s.zaman++;
    if (s.tik_fn == NULL) {
        return;
    }
    s.bekleyen++;
    bekleyenleri_ver();
}

void sahte_dugme(bool basili)
{
    s.dugme_basili = basili;
}

uint32_t sahte_zaman(void) { return s.zaman; }
bool sahte_led(void) { return s.cikis_seviye[HAL_PIN_LED]; }
size_t sahte_led_gecis_sayisi(void) { return s.gecis_n; }
const sahte_gecis_t *sahte_led_gecisleri(void) { return s.gecis; }
const char *sahte_uart(void) { return s.uart; }
uint32_t sahte_baud(void) { return s.baud; }
uint32_t sahte_tik_hz(void) { return s.tik_hz; }
bool sahte_kesmeler_acik(void) { return s.kesme_acik; }
bool sahte_led_cikis_mi(void) { return s.mod[HAL_PIN_LED] == MOD_CIKIS; }
bool sahte_dugme_pullup_giris_mi(void) { return s.mod[HAL_PIN_DUGME] == MOD_GIRIS_PULLUP; }
unsigned sahte_hata_sayisi(void) { return s.hata; }
const char *sahte_son_hata(void) { return s.son_hata; }

static bool gecerli(hal_pin_t pin)
{
    if ((unsigned)pin > 1u) {
        hata("gecersiz pin");
        return false;
    }
    return true;
}

void hal_gpio_cikis(hal_pin_t pin, bool ilk_seviye)
{
    if (!gecerli(pin)) {
        return;
    }
    if (pin == HAL_PIN_DUGME) {
        hata("dugme pini cikis yapildi");
    }
    s.mod[pin] = MOD_CIKIS;
    s.cikis_seviye[pin] = ilk_seviye;
}

void hal_gpio_giris(hal_pin_t pin, bool pullup)
{
    if (!gecerli(pin)) {
        return;
    }
    s.mod[pin] = pullup ? MOD_GIRIS_PULLUP : MOD_GIRIS;
}

void hal_gpio_yaz(hal_pin_t pin, bool seviye)
{
    if (!gecerli(pin)) {
        return;
    }
    if (s.mod[pin] != MOD_CIKIS) {
        hata("cikis olmayan pine yazildi");
        return;
    }
    if (pin == HAL_PIN_LED && seviye != s.cikis_seviye[pin] && s.gecis_n < SAHTE_AZAMI_GECIS) {
        s.gecis[s.gecis_n].zaman = s.zaman;
        s.gecis[s.gecis_n].seviye = seviye;
        s.gecis_n++;
    }
    s.cikis_seviye[pin] = seviye;
}

bool hal_gpio_oku(hal_pin_t pin)
{
    if (!gecerli(pin)) {
        return false;
    }
    if (s.mod[pin] == MOD_CIKIS) {
        return s.cikis_seviye[pin];
    }
    if (s.mod[pin] == MOD_YOK) {
        hata("yapilandirilmamis pin okundu");
        return false;
    }
    if (pin == HAL_PIN_DUGME) {
        if (s.dugme_basili) {
            return false;
        }
        return s.mod[pin] == MOD_GIRIS_PULLUP; /* pull-up yoksa pin boşta: düşük okunur */
    }
    return false;
}

void hal_tik_baslat(uint32_t hz, hal_tik_fn fn)
{
    if (s.tik_fn != NULL) {
        hata("zamanlayici iki kez baslatildi");
    }
    s.tik_hz = hz;
    s.tik_fn = fn;
}

void hal_uart_baslat(uint32_t baud)
{
    s.baud = baud;
}

void hal_uart_yaz(const uint8_t *veri, size_t n)
{
    if (s.baud == 0u) {
        hata("uart acilmadan yazildi");
        return;
    }
    for (size_t i = 0; i < n && s.uart_n + 1u < sizeof s.uart; ++i) {
        s.uart[s.uart_n++] = (char)veri[i];
    }
    s.uart[s.uart_n] = '\0';
}

void hal_kesme_kapat(void)
{
    s.kesme_acik = false;
}

void hal_kesme_ac(void)
{
    s.kesme_acik = true;
    bekleyenleri_ver();
}
