#include <string.h>

#include "gpio.h"
#include "test.h"

static gpio_regs_t port;

static void sifirla(uint32_t dolgu)
{
    memset((void *)&port, (int)(dolgu & 0xFFu), sizeof port);
}

static void cikis_ayari_alanlari(void)
{
    gpio_ayar_t a = {GPIO_CIKIS, GPIO_ACIK_SAVAK, 3, GPIO_YUKARI, 0};
    sifirla(0);
    TEST_ESIT(0, gpio_ayarla(&port, 7, &a));
    TEST_ESIT_HEX(0x1u << 14, port.MODER);
    TEST_ESIT_HEX(1u << 7, port.OTYPER);
    TEST_ESIT_HEX(0x3u << 14, port.OSPEEDR);
    TEST_ESIT_HEX(0x1u << 14, port.PUPDR);
}

static void diger_pinler_korunur(void)
{
    gpio_ayar_t a = {GPIO_GIRIS, GPIO_ITME_CEKME, 0, GPIO_ASAGI, 0};
    sifirla(0xFF); /* tüm bitler 1 */
    TEST_ESIT(0, gpio_ayarla(&port, 9, &a));
    TEST_ESIT_HEX(0xFFFFFFFFu & ~(0x3u << 18), port.MODER);
    TEST_ESIT_HEX(0xFFFFFFFFu & ~(1u << 9), port.OTYPER);
    TEST_ESIT_HEX(0xFFFFFFFFu & ~(0x3u << 18), port.OSPEEDR);
    TEST_ESIT_HEX((0xFFFFFFFFu & ~(0x3u << 18)) | (0x2u << 18), port.PUPDR);
    TEST_ESIT_HEX(0xFFFFFFFFu, port.AFR[0]);
    TEST_ESIT_HEX(0xFFFFFFFFu, port.AFR[1]);
}

static void alternatif_dusuk_pin(void)
{
    gpio_ayar_t a = {GPIO_ALTERNATIF, GPIO_ITME_CEKME, 1, GPIO_CEKME_YOK, 7};
    sifirla(0);
    port.AFR[0] = 0x0000F00Fu;
    TEST_ESIT(0, gpio_ayarla(&port, 2, &a));
    TEST_ESIT_HEX(0x2u << 4, port.MODER);
    TEST_ESIT_HEX(0x0000F70Fu, port.AFR[0]);
    TEST_ESIT_HEX(0, port.AFR[1]);
}

static void alternatif_yuksek_pin(void)
{
    gpio_ayar_t a = {GPIO_ALTERNATIF, GPIO_ITME_CEKME, 0, GPIO_CEKME_YOK, 0xA};
    sifirla(0);
    port.AFR[1] = 0x12345678u;
    TEST_ESIT(0, gpio_ayarla(&port, 15, &a));
    TEST_ESIT_HEX(0x2u << 30, port.MODER);
    TEST_ESIT_HEX(0xA2345678u, port.AFR[1]);
    TEST_ESIT_HEX(0, port.AFR[0]);
}

static void af_yalnizca_alternatifte(void)
{
    gpio_ayar_t a = {GPIO_ANALOG, GPIO_ITME_CEKME, 0, GPIO_CEKME_YOK, 5};
    sifirla(0);
    port.AFR[1] = 0x00000030u;
    TEST_ESIT(0, gpio_ayarla(&port, 8, &a));
    TEST_ESIT_HEX(0x3u << 16, port.MODER);
    TEST_ESIT_HEX(0x00000030u, port.AFR[1]);
}

static void gecersiz_bagimsiz_degiskenler(void)
{
    gpio_ayar_t iyi = {GPIO_CIKIS, GPIO_ITME_CEKME, 0, GPIO_CEKME_YOK, 0};
    gpio_ayar_t kotu_hiz = {GPIO_CIKIS, GPIO_ITME_CEKME, 4, GPIO_CEKME_YOK, 0};
    gpio_ayar_t kotu_af = {GPIO_ALTERNATIF, GPIO_ITME_CEKME, 0, GPIO_CEKME_YOK, 16};
    gpio_ayar_t kotu_cekme = {GPIO_CIKIS, GPIO_ITME_CEKME, 0, (gpio_cekme_t)3, 0};
    gpio_ayar_t kotu_mod = {(gpio_mod_t)4, GPIO_ITME_CEKME, 0, GPIO_CEKME_YOK, 0};
    gpio_ayar_t kotu_cikis = {GPIO_CIKIS, (gpio_cikis_t)2, 0, GPIO_CEKME_YOK, 0};
    gpio_regs_t once;
    sifirla(0);
    port.MODER = 0xA5A5A5A5u;
    port.PUPDR = 0x5A5A5A5Au;
    port.AFR[0] = 0x11111111u;
    memcpy(&once, (const void *)&port, sizeof once);
    TEST_ESIT(-1, gpio_ayarla(&port, 16, &iyi));
    TEST_ESIT(-1, gpio_ayarla(&port, 1, &kotu_hiz));
    TEST_ESIT(-1, gpio_ayarla(&port, 1, &kotu_af));
    TEST_ESIT(-1, gpio_ayarla(&port, 1, &kotu_cekme));
    TEST_ESIT(-1, gpio_ayarla(&port, 1, &kotu_mod));
    TEST_ESIT(-1, gpio_ayarla(&port, 1, &kotu_cikis));
    TEST_ESIT(-1, gpio_ayarla(&port, 1, NULL));
    TEST_ESIT(-1, gpio_ayarla(NULL, 1, &iyi));
    TEST_KONTROL(memcmp(&once, (const void *)&port, sizeof once) == 0);
}

static void yaz_bsrr_kullanir(void)
{
    sifirla(0);
    port.ODR = 0x00FFu;
    gpio_yaz(&port, 4, 0);
    TEST_ESIT_HEX(1u << 20, port.BSRR);
    TEST_ESIT_HEX(0x00FFu, port.ODR); /* ODR'ye doğrudan dokunulmaz */
    gpio_yaz(&port, 15, 42);
    TEST_ESIT_HEX(1u << 15, port.BSRR);
    gpio_yaz(&port, 0, 0);
    TEST_ESIT_HEX(1u << 16, port.BSRR);
}

static void maske_tek_yazma(void)
{
    sifirla(0);
    gpio_maske_yaz(&port, 0x00F0u, 0x0050u);
    TEST_ESIT_HEX(0x00A00050u, port.BSRR);
    gpio_maske_yaz(&port, 0xFFFFu, 0x0000u);
    TEST_ESIT_HEX(0xFFFF0000u, port.BSRR);
    gpio_maske_yaz(&port, 0x8001u, 0xFFFFu);
    TEST_ESIT_HEX(0x00008001u, port.BSRR);
}

static void oku_idr(void)
{
    sifirla(0);
    port.IDR = 0x8004u;
    port.ODR = 0x0000u;
    TEST_ESIT(1, gpio_oku(&port, 2));
    TEST_ESIT(0, gpio_oku(&port, 3));
    TEST_ESIT(1, gpio_oku(&port, 15));
    port.IDR = 0xFFFF7FFFu;
    TEST_ESIT(0, gpio_oku(&port, 15));
    TEST_ESIT(1, gpio_oku(&port, 0));
}

static void degistir_odr_ye_gore(void)
{
    sifirla(0);
    port.ODR = 1u << 6;
    port.IDR = 0;
    gpio_degistir(&port, 6);
    TEST_ESIT_HEX(1u << 22, port.BSRR);
    port.ODR = 0;
    port.IDR = 0xFFFFu; /* giriş seviyesi değil, çıkış kaydı esas alınır */
    gpio_degistir(&port, 11);
    TEST_ESIT_HEX(1u << 11, port.BSRR);
}

int main(void)
{
    TEST_CALISTIR(cikis_ayari_alanlari);
    TEST_CALISTIR(diger_pinler_korunur);
    TEST_CALISTIR(alternatif_dusuk_pin);
    TEST_CALISTIR(alternatif_yuksek_pin);
    TEST_CALISTIR(af_yalnizca_alternatifte);
    TEST_CALISTIR(gecersiz_bagimsiz_degiskenler);
    TEST_CALISTIR(yaz_bsrr_kullanir);
    TEST_CALISTIR(maske_tek_yazma);
    TEST_CALISTIR(oku_idr);
    TEST_CALISTIR(degistir_odr_ye_gore);
    return TEST_SONUC();
}
