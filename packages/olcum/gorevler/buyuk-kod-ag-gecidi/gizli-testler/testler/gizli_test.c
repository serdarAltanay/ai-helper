/* Ağ geçidi: modül sözleşmeleri (birim) ve saha senaryoları (entegrasyon). */
#include <stdio.h>
#include <string.h>

#include "config/gecit_ayar.h"
#include "protokol/cerceve.h"
#include "protokol/komut.h"
#include "protokol/telemetri.h"
#include "surucu/adc_kanal.h"
#include "surucu/sicaklik_sensor.h"
#include "surucu/uart_surucu.h"
#include "testler/sahte_hal.h"
#include "util/crc16.h"
#include "util/halka.h"
#include "uygulama/ayarlar.h"
#include "uygulama/durum.h"
#include "uygulama/gecit.h"
#include "uygulama/olcum.h"
#include "uygulama/zamanlayici.h"

#define TEST_AYRI_ZAMAN_ASIMI_SN 20
#include "test_ayri.h"

/* ---------------------------------------------------------------- testin kendi çerçeve çözücüsü */

static uint16_t t_crc(const uint8_t *p, size_t n)
{
    uint16_t c = 0xFFFFu;
    for (size_t i = 0; i < n; ++i) {
        c ^= (uint16_t)(p[i] << 8);
        for (int b = 0; b < 8; ++b) {
            c = (c & 0x8000u) ? (uint16_t)((c << 1) ^ 0x1021u) : (uint16_t)(c << 1);
        }
    }
    return c;
}

typedef struct {
    uint32_t an;
    uint8_t tip;
    uint8_t n;
    uint8_t yuk[64];
} cerceve_t;

static cerceve_t cerceveler[256];
static size_t cerceve_adet;
static int bozuk;
static uint8_t bekleyen[16384];
static size_t bekleyen_adet;

static void cikti_topla(uint32_t an)
{
    bekleyen_adet += sahte_uart_tx_al(&bekleyen[bekleyen_adet], sizeof bekleyen - bekleyen_adet);
    size_t i = 0;
    while (i < bekleyen_adet) {
        if (bekleyen[i] != 0x7Eu) {
            ++bozuk;
            ++i;
            continue;
        }
        if (i + 3u > bekleyen_adet) {
            break;
        }
        const size_t n = bekleyen[i + 1u];
        if (n > 64u) {
            ++bozuk;
            ++i;
            continue;
        }
        if (i + n + 5u > bekleyen_adet) {
            break;
        }
        const uint16_t crc = (uint16_t)((bekleyen[i + 3u + n] << 8) | bekleyen[i + 4u + n]);
        if (crc != t_crc(&bekleyen[i + 1u], n + 2u)) {
            ++bozuk;
            ++i;
            continue;
        }
        if (cerceve_adet < sizeof cerceveler / sizeof cerceveler[0]) {
            cerceve_t *c = &cerceveler[cerceve_adet++];
            c->an = an;
            c->tip = bekleyen[i + 2u];
            c->n = (uint8_t)n;
            memcpy(c->yuk, &bekleyen[i + 3u], n);
        }
        i += n + 5u;
    }
    memmove(bekleyen, &bekleyen[i], bekleyen_adet - i);
    bekleyen_adet -= i;
}

static size_t komut_cercevesi(uint8_t tip, const uint8_t *yuk, uint8_t n, uint8_t *c)
{
    c[0] = 0x7Eu;
    c[1] = n;
    c[2] = tip;
    if (n > 0u) {
        memcpy(&c[3], yuk, n);
    }
    const uint16_t crc = t_crc(&c[1], (size_t)n + 2u);
    c[3u + n] = (uint8_t)(crc >> 8);
    c[4u + n] = (uint8_t)crc;
    return (size_t)n + 5u;
}

static void komut_gonder(uint8_t tip, const uint8_t *yuk, uint8_t n)
{
    uint8_t c[80];
    sahte_uart_rx_ekle(c, komut_cercevesi(tip, yuk, n, c));
}

typedef struct {
    uint8_t kimlik;
    uint16_t sira;
    uint32_t zaman;
    int16_t ort, min, max;
    uint16_t nem, pil;
    uint8_t ornek, bayrak;
} tel_t;

static uint16_t u16(const uint8_t *p) { return (uint16_t)((p[0] << 8) | p[1]); }

static tel_t tel_coz(const cerceve_t *c)
{
    tel_t t;
    const uint8_t *p = c->yuk;
    t.kimlik = p[0];
    t.sira = u16(&p[1]);
    t.zaman = ((uint32_t)p[3] << 24) | ((uint32_t)p[4] << 16) | ((uint32_t)p[5] << 8) | p[6];
    t.ort = (int16_t)u16(&p[7]);
    t.min = (int16_t)u16(&p[9]);
    t.max = (int16_t)u16(&p[11]);
    t.nem = u16(&p[13]);
    t.pil = u16(&p[15]);
    t.ornek = p[17];
    t.bayrak = p[18];
    return t;
}

/* tip'teki k. çerçeve (yoksa NULL) */
static const cerceve_t *bul(uint8_t tip, size_t k)
{
    for (size_t i = 0; i < cerceve_adet; ++i) {
        if (cerceveler[i].tip == tip && k-- == 0u) {
            return &cerceveler[i];
        }
    }
    return NULL;
}

static size_t say(uint8_t tip)
{
    size_t n = 0;
    for (size_t i = 0; i < cerceve_adet; ++i) {
        n += cerceveler[i].tip == tip;
    }
    return n;
}

static void sistem_baslat(void)
{
    sahte_sifirla();
    sahte_adc_ayarla(GECIT_PIL_ADC_KANALI, 2048u);
    cerceve_adet = 0;
    bozuk = 0;
    bekleyen_adet = 0;
    sahte_saat_ayarla(0);
    gecit_baslat();
}

static void calistir(uint32_t bas, uint32_t son)
{
    for (uint32_t t = bas; t <= son; ++t) {
        sahte_saat_ayarla(t);
        gecit_adim();
        cikti_topla(t);
    }
}

/* ---------------------------------------------------------------- birim testleri */

static void birim_halka(void)
{
    uint8_t depo[4];
    halka_t h;
    halka_baslat(&h, depo, sizeof depo);
    const uint8_t a[] = {1, 2, 3};
    TEST_KONTROL(halka_yaz(&h, a, 3));
    TEST_KONTROL(!halka_yaz(&h, a, 2)); /* ya hepsi ya hiçbiri */
    TEST_ESIT(3u, halka_adet(&h));
    TEST_ESIT(1u, halka_bos_yer(&h));
    uint8_t b = 0;
    TEST_KONTROL(halka_oku(&h, &b) && b == 1u);
    TEST_KONTROL(halka_oku(&h, &b) && b == 2u);
    const uint8_t c[] = {4, 5, 6};
    TEST_KONTROL(halka_yaz(&h, c, 3)); /* sarma */
    for (uint8_t beklenen = 3; beklenen <= 6u; ++beklenen) {
        TEST_KONTROL(halka_oku(&h, &b) && b == beklenen);
    }
    TEST_KONTROL(!halka_oku(&h, &b));
}

static void birim_crc_cerceve(void)
{
    TEST_ESIT_HEX(0x29B1u, crc16_ccitt((const uint8_t *)"123456789", 9, CRC16_BASLANGIC));
    TEST_ESIT_HEX(0x29B1u, crc16_ccitt((const uint8_t *)"6789", 4, crc16_ccitt((const uint8_t *)"12345", 5, CRC16_BASLANGIC)));
    size_t boy = 0;
    const uint8_t yuk[] = {0xAB, 0xCD};
    const uint8_t *c = cerceve_olustur(0x22, yuk, 2, &boy);
    TEST_KONTROL(c != NULL);
    TEST_ESIT(7u, boy);
    if (c != NULL) {
        const uint8_t beklenen[5] = {0x7E, 0x02, 0x22, 0xAB, 0xCD};
        TEST_BELLEK(beklenen, c, 5);
        TEST_ESIT_HEX(t_crc(&c[1], 4), (uint16_t)((c[5] << 8) | c[6]));
    }
    uint8_t buyuk[65] = {0};
    TEST_KONTROL(cerceve_olustur(0x22, buyuk, 65, &boy) == NULL);

    cerceve_ayristirici_t a;
    cerceve_ayristirici_baslat(&a);
    uint8_t ham[80];
    const uint8_t y[] = {1, 2, 3};
    const size_t n = komut_cercevesi(0x33, y, 3, ham);
    TEST_ESIT(0, cerceve_bayt_isle(&a, 0x00));
    TEST_ESIT(0, cerceve_bayt_isle(&a, 0x55));
    int r = 0;
    for (size_t i = 0; i < n; ++i) {
        r = cerceve_bayt_isle(&a, ham[i]);
        if (i + 1u < n) {
            TEST_ESIT(0, r);
        }
    }
    TEST_ESIT(1, r);
    TEST_ESIT(0x33, a.tip);
    TEST_ESIT(3, a.uzunluk);
    TEST_BELLEK(y, a.yuk, 3);
    ham[4] ^= 0x01u; /* yük bozuk */
    for (size_t i = 0; i < n; ++i) {
        r = cerceve_bayt_isle(&a, ham[i]);
    }
    TEST_ESIT(-1, r);
    const size_t m = komut_cercevesi(0x44, NULL, 0, ham);
    for (size_t i = 0; i < m; ++i) {
        r = cerceve_bayt_isle(&a, ham[i]);
    }
    TEST_ESIT(1, r);
    TEST_ESIT(0x44, a.tip);
    TEST_ESIT(0, a.uzunluk);
    TEST_ESIT(0, cerceve_bayt_isle(&a, 0x7E));
    TEST_ESIT(-1, cerceve_bayt_isle(&a, 65));
}

static void birim_telemetri(void)
{
    const telemetri_t t = {0x2A, 0x1234, 0x01020304u, -525, -1000, 300, 5000, 3300, 10, 0x01};
    uint8_t c[19];
    TEST_ESIT(19u, telemetri_kodla(&t, c, sizeof c));
    const uint8_t beklenen[19] = {0x2A, 0x12, 0x34, 0x01, 0x02, 0x03, 0x04, 0xFD, 0xF3, 0xFC,
                                  0x18, 0x01, 0x2C, 0x13, 0x88, 0x0C, 0xE4, 0x0A, 0x01};
    TEST_BELLEK(beklenen, c, 19);
    TEST_ESIT(0u, telemetri_kodla(&t, c, 18));
}

static void birim_komut(void)
{
    sahte_sifirla();
    (void)ayarlar_yukle();
    durum_sifirla();
    uint8_t y[KOMUT_YANIT_AZAMI];
    const uint8_t p250[] = {0x00, 0xFA};
    TEST_ESIT(1u, komut_isle(KOMUT_PERIYOT, p250, 2, y));
    TEST_ESIT(KOMUT_TAMAM, y[0]);
    TEST_ESIT(250u, ayarlar_al()->telemetri_ms);
    const uint8_t p99[] = {0x00, 0x63};
    const uint8_t p60001[] = {0xEA, 0x61};
    TEST_ESIT(1u, komut_isle(KOMUT_PERIYOT, p99, 2, y));
    TEST_ESIT(KOMUT_GECERSIZ, y[0]);
    TEST_ESIT(1u, komut_isle(KOMUT_PERIYOT, p60001, 2, y));
    TEST_ESIT(KOMUT_GECERSIZ, y[0]);
    TEST_ESIT(1u, komut_isle(KOMUT_PERIYOT, p250, 1, y));
    TEST_ESIT(KOMUT_GECERSIZ, y[0]);
    TEST_ESIT(250u, ayarlar_al()->telemetri_ms);
    durum()->gonderilen = 0x01020304u;
    durum()->crc_hata = 5;
    durum()->sensor_hata = 0x0102;
    TEST_ESIT(9u, komut_isle(KOMUT_DURUM, NULL, 0, y));
    const uint8_t d[9] = {0, 1, 2, 3, 4, 0, 5, 1, 2};
    TEST_BELLEK(d, y, 9);
    TEST_ESIT(1u, komut_isle(KOMUT_SAYAC_SIFIRLA, NULL, 0, y));
    TEST_ESIT(KOMUT_TAMAM, y[0]);
    TEST_ESIT(0u, durum()->gonderilen);
    TEST_ESIT(1u, komut_isle(0x55, NULL, 0, y));
    TEST_ESIT(KOMUT_BILINMIYOR, y[0]);
}

static void birim_olcum(void)
{
    olcum_toplayici_t t;
    olcum_ozet_t o;
    olcum_sifirla(&t);
    TEST_KONTROL(!olcum_ozet(&t, &o));
    TEST_ESIT(0, o.sicaklik_ort);
    TEST_ESIT(0u, o.adet);
    olcum_ekle(&t, 2500, 4000, 3000);
    olcum_ekle(&t, 2501, 4001, 3001);
    TEST_KONTROL(olcum_ozet(&t, &o));
    TEST_ESIT(2501, o.sicaklik_ort); /* 2500,5 → 2501 */
    TEST_ESIT(4001u, o.nem_ort);
    TEST_ESIT(3001u, o.pil_ort);
    TEST_ESIT(2500, o.sicaklik_min);
    TEST_ESIT(2501, o.sicaklik_max);
    TEST_ESIT(2u, o.adet);
    olcum_sifirla(&t);
    olcum_ekle(&t, -2500, 0, 0);
    olcum_ekle(&t, -2501, 0, 0);
    TEST_KONTROL(olcum_ozet(&t, &o));
    TEST_ESIT(-2501, o.sicaklik_ort); /* -2500,5 → -2501 */
    TEST_ESIT(-2501, o.sicaklik_min);
    TEST_ESIT(-2500, o.sicaklik_max);
    olcum_sifirla(&t);
    for (int i = 0; i < 3; ++i) {
        olcum_ekle(&t, -525, 100, 0);
    }
    TEST_KONTROL(olcum_ozet(&t, &o));
    TEST_ESIT(-525, o.sicaklik_ort);
    olcum_sifirla(&t);
    olcum_ekle(&t, -100, 0, 0);
    olcum_ekle(&t, 100, 0, 0);
    olcum_ekle(&t, -2, 0, 0);
    TEST_KONTROL(olcum_ozet(&t, &o));
    TEST_ESIT(-1, o.sicaklik_ort); /* -0,67 → -1 */
}

static int zt_sayac[2];
static uint32_t zt_an[2][8];
static uint32_t zt_simdi;
static uint8_t zt_sira[16];
static size_t zt_sira_adet;
static void zt_kaydet(int g)
{
    if (zt_sayac[g] < 8) {
        zt_an[g][zt_sayac[g]] = zt_simdi;
    }
    zt_sayac[g]++;
    if (zt_sira_adet < sizeof zt_sira) {
        zt_sira[zt_sira_adet++] = (uint8_t)g;
    }
}
static void zt_g0(void) { zt_kaydet(0); }
static void zt_g1(void) { zt_kaydet(1); }

static void birim_zamanlayici(void)
{
    zamanlayici_sifirla();
    zamanlayici_kur(1, 5, zt_g1, 1000); /* 5 tik = 50 ms */
    zamanlayici_kur(0, 5, zt_g0, 1000);
    for (zt_simdi = 1000; zt_simdi <= 1100; ++zt_simdi) {
        zamanlayici_isle(zt_simdi);
    }
    TEST_ESIT(2, zt_sayac[0]);
    TEST_ESIT(2, zt_sayac[1]);
    TEST_ESIT(1050u, zt_an[0][0]);
    TEST_ESIT(1100u, zt_an[0][1]);
    TEST_ESIT(1050u, zt_an[1][0]);
    TEST_ESIT(4u, zt_sira_adet);
    TEST_ESIT(0, zt_sira[0]); /* aynı anda: numara sırası */
    TEST_ESIT(1, zt_sira[1]);
    /* gecikme: 1300'de bir kez çalışır, sonraki 1350 */
    zt_simdi = 1300;
    zamanlayici_isle(1300);
    TEST_ESIT(3, zt_sayac[0]);
    for (zt_simdi = 1301; zt_simdi <= 1350; ++zt_simdi) {
        zamanlayici_isle(zt_simdi);
    }
    TEST_ESIT(4, zt_sayac[0]);
    TEST_ESIT(1350u, zt_an[0][3]);
    zamanlayici_kur(1, 0, zt_g1, 1350); /* durdur */
    const int once = zt_sayac[1];
    for (zt_simdi = 1351; zt_simdi <= 1500; ++zt_simdi) {
        zamanlayici_isle(zt_simdi);
    }
    TEST_ESIT(once, zt_sayac[1]);
    /* sarma */
    zamanlayici_sifirla();
    zt_sayac[0] = 0;
    zamanlayici_kur(0, 3, zt_g0, 0xFFFFFFF0u);
    for (zt_simdi = 0xFFFFFFF0u; zt_simdi != 0x20u; ++zt_simdi) {
        zamanlayici_isle(zt_simdi);
    }
    TEST_ESIT(1, zt_sayac[0]);
    TEST_ESIT_HEX(0x0Eu, zt_an[0][0]);
}

static void birim_ayarlar(void)
{
    sahte_sifirla();
    TEST_ESIT(1, ayarlar_yukle());
    TEST_ESIT(GECIT_VARSAYILAN_TELEMETRI_MS, ayarlar_al()->telemetri_ms);
    TEST_ESIT(GECIT_VARSAYILAN_KIMLIK, ayarlar_al()->kimlik);
    TEST_ESIT(GECIT_VARSAYILAN_PIL_BOLUCU_X100, ayarlar_al()->pil_bolucu_x100);
    TEST_ESIT(0, ayarlar_periyot_ayarla(5000));
    const uint8_t *e = sahte_eeprom();
    const uint8_t beklenen[7] = {'G', 'A', 0x13, 0x88, 0x2A, 0x00, 0xC8};
    TEST_BELLEK(beklenen, e, 7);
    TEST_ESIT_HEX(t_crc(e, 7), (uint16_t)((e[7] << 8) | e[8]));
    TEST_ESIT(-1, ayarlar_periyot_ayarla(60001u));
    TEST_ESIT(0, ayarlar_yukle());
    TEST_ESIT(5000u, ayarlar_al()->telemetri_ms);
    sahte_eeprom()[4] = 0x2B; /* CRC bozulur */
    TEST_ESIT(1, ayarlar_yukle());
    TEST_ESIT(GECIT_VARSAYILAN_TELEMETRI_MS, ayarlar_al()->telemetri_ms);
    uint8_t *k = sahte_eeprom(); /* CRC'si doğru ama aralık dışı */
    const uint8_t kayit[7] = {'G', 'A', 0x00, 0x32, 0x2A, 0x00, 0xC8};
    memcpy(k, kayit, 7);
    const uint16_t c = t_crc(k, 7);
    k[7] = (uint8_t)(c >> 8);
    k[8] = (uint8_t)c;
    TEST_ESIT(1, ayarlar_yukle());
    TEST_ESIT(GECIT_VARSAYILAN_TELEMETRI_MS, ayarlar_al()->telemetri_ms);
}

static void birim_uart_kopya(void)
{
    sahte_sifirla();
    uart_baslat();
    sahte_uart_tx_hazir(false);
    uint8_t tampon[3] = {1, 2, 3};
    TEST_KONTROL(uart_gonder(tampon, 3));
    tampon[0] = tampon[1] = tampon[2] = 9; /* veri kopyalanmış olmalı */
    TEST_KONTROL(uart_gonder(tampon, 3));
    TEST_KONTROL(!uart_gonder(tampon, 0));
    uart_isle();
    uint8_t tx[1024];
    TEST_ESIT(0u, sahte_uart_tx_al(tx, sizeof tx));
    sahte_uart_tx_hazir(true);
    uart_isle();
    const uint8_t beklenen[6] = {1, 2, 3, 9, 9, 9};
    TEST_ESIT(6u, sahte_uart_tx_al(tx, sizeof tx));
    TEST_BELLEK(beklenen, tx, 6);

    static uint8_t buyuk[GECIT_UART_KUYRUK_BAYT];
    for (size_t i = 0; i < sizeof buyuk; ++i) {
        buyuk[i] = (uint8_t)(i * 7u);
    }
    sahte_uart_tx_hazir(false);
    TEST_ESIT((size_t)GECIT_UART_KUYRUK_BAYT, uart_kuyruk_bos_yer());
    TEST_KONTROL(uart_gonder(buyuk, 500));
    TEST_KONTROL(!uart_gonder(&buyuk[500], 13));
    TEST_ESIT(12u, uart_kuyruk_bos_yer());
    TEST_KONTROL(uart_gonder(&buyuk[500], 12));
    TEST_ESIT(0u, uart_kuyruk_bos_yer());
    memset(buyuk, 0, sizeof buyuk);
    sahte_uart_tx_hazir(true);
    uart_isle();
    TEST_ESIT((size_t)GECIT_UART_KUYRUK_BAYT, sahte_uart_tx_al(tx, sizeof tx));
    int farkli = 0;
    for (size_t i = 0; i < GECIT_UART_KUYRUK_BAYT; ++i) {
        farkli += tx[i] != (uint8_t)(i * 7u);
    }
    TEST_ESIT(0, farkli);
}

static void birim_sensor_adc(void)
{
    TEST_ESIT(-525, sensor_sicaklik_cevir(-672));
    TEST_ESIT(0, sensor_sicaklik_cevir(-1));
    TEST_ESIT(25599, sensor_sicaklik_cevir(32767));
    TEST_ESIT(-25600, sensor_sicaklik_cevir(-32768));
    TEST_ESIT(5000u, sensor_nem_cevir(25600));
    TEST_ESIT(10000u, sensor_nem_cevir(51200));
    TEST_ESIT(10000u, sensor_nem_cevir(65535));
    sahte_sifirla();
    sahte_adc_ayarla(0, 2048);
    TEST_ESIT(3300u, adc_mv(0, 200));
    sahte_adc_ayarla(1, 4095);
    TEST_ESIT(3300u, adc_mv(1, 100));
    TEST_ESIT(0u, adc_mv(2, 200));
    TEST_ESIT(0, sensor_baslat());
    sensor_olcum_t o = {7, 7};
    sahte_sensor_ayarla(-672, 51200);
    TEST_ESIT(0, sensor_oku(&o));
    TEST_ESIT(-525, o.sicaklik_c);
    TEST_ESIT(10000u, o.nem_c);
    sahte_i2c_hata(true);
    TEST_ESIT(-1, sensor_oku(&o));
    TEST_ESIT(-525, o.sicaklik_c);
    sahte_i2c_hata(false);
    sahte_sensor_kimlik(0x74);
    TEST_ESIT(-1, sensor_baslat());
}

/* ---------------------------------------------------------------- entegrasyon */

static void ent_telemetri_periyodu(void)
{
    sistem_baslat();
    calistir(1, 3500);
    TEST_ESIT(0, bozuk);
    TEST_ESIT(3u, say(TELEMETRI_TIP));
    for (size_t k = 0; k < 3u; ++k) {
        const cerceve_t *c = bul(TELEMETRI_TIP, k);
        if (c == NULL) {
            continue;
        }
        const tel_t t = tel_coz(c);
        TEST_ESIT(19u, c->n);
        TEST_ESIT(1000u * (k + 1u), c->an);
        TEST_ESIT(1000u * (k + 1u), t.zaman);
        TEST_ESIT(k, t.sira);
        TEST_ESIT(0x2A, t.kimlik);
        TEST_ESIT(2500, t.ort);
        TEST_ESIT(2500, t.min);
        TEST_ESIT(2500, t.max);
        TEST_ESIT(5000u, t.nem);
        TEST_ESIT(3300u, t.pil);
        TEST_ESIT(10u, t.ornek);
        TEST_ESIT(0u, t.bayrak);
    }
}

static void ent_periyot_komutu(void)
{
    sistem_baslat();
    calistir(1, 1499);
    const uint8_t p250[] = {0x00, 0xFA};
    komut_gonder(KOMUT_PERIYOT, p250, 2);
    calistir(1500, 2600);
    const uint8_t p50[] = {0x00, 0x32};
    komut_gonder(KOMUT_PERIYOT, p50, 2); /* geçersiz: aralık değişmez */
    calistir(2601, 2760);
    TEST_ESIT(0, bozuk);
    TEST_ESIT(2u, say(KOMUT_PERIYOT | KOMUT_YANIT_BITI));
    const cerceve_t *y = bul(KOMUT_PERIYOT | KOMUT_YANIT_BITI, 0);
    TEST_KONTROL(y != NULL && y->an == 1500u && y->n == 1u && y->yuk[0] == KOMUT_TAMAM);
    y = bul(KOMUT_PERIYOT | KOMUT_YANIT_BITI, 1);
    TEST_KONTROL(y != NULL && y->an == 2601u && y->n == 1u && y->yuk[0] == KOMUT_GECERSIZ);
    static const uint32_t anlar[] = {1000, 1750, 2000, 2250, 2500, 2750};
    TEST_ESIT(6u, say(TELEMETRI_TIP));
    for (size_t k = 0; k < 6u; ++k) {
        const cerceve_t *c = bul(TELEMETRI_TIP, k);
        TEST_KONTROL(c != NULL && tel_coz(c).zaman == anlar[k]);
    }
    const cerceve_t *c = bul(TELEMETRI_TIP, 1);
    TEST_KONTROL(c != NULL && tel_coz(c).ornek == 7u);
    TEST_ESIT(0, ayarlar_yukle()); /* kalıcı */
    TEST_ESIT(250u, ayarlar_al()->telemetri_ms);
}

static void ent_eksi_sicaklik(void)
{
    sistem_baslat();
    for (uint32_t t = 1; t <= 1000; ++t) {
        if (t % 100u == 0u) {
            sahte_sensor_ayarla((t / 100u) % 2u ? -320 : -288, 25600); /* -2,50 °C / -2,25 °C */
        }
        sahte_saat_ayarla(t);
        gecit_adim();
        cikti_topla(t);
    }
    TEST_ESIT(1u, say(TELEMETRI_TIP));
    const cerceve_t *c = bul(TELEMETRI_TIP, 0);
    if (c != NULL) {
        const tel_t t = tel_coz(c);
        TEST_ESIT(-238, t.ort); /* -2,375 °C → -237,5 → -238 */
        TEST_ESIT(-250, t.min);
        TEST_ESIT(-225, t.max);
        TEST_ESIT(10u, t.ornek);
    }
}

static void ent_yanit_ve_telemetri(void)
{
    sistem_baslat();
    calistir(1, 999);
    komut_gonder(KOMUT_DURUM, NULL, 0);
    calistir(1000, 1000);
    TEST_ESIT(0, bozuk);
    TEST_ESIT(2u, cerceve_adet);
    if (cerceve_adet == 2u) {
        TEST_ESIT(KOMUT_DURUM | KOMUT_YANIT_BITI, cerceveler[0].tip);
        TEST_ESIT(9u, cerceveler[0].n);
        const uint8_t d[9] = {0, 0, 0, 0, 0, 0, 0, 0, 0};
        TEST_BELLEK(d, cerceveler[0].yuk, 9);
        TEST_ESIT(TELEMETRI_TIP, cerceveler[1].tip);
        TEST_ESIT(0u, tel_coz(&cerceveler[1]).sira);
        TEST_ESIT(1000u, tel_coz(&cerceveler[1]).zaman);
    }
    komut_gonder(KOMUT_DURUM, NULL, 0);
    calistir(1001, 1001);
    const cerceve_t *c = bul(KOMUT_DURUM | KOMUT_YANIT_BITI, 1);
    TEST_KONTROL(c != NULL && c->yuk[4] == 2u); /* gonderilen = 2 */
}

static void ent_sensor_hatasi(void)
{
    sistem_baslat();
    for (uint32_t t = 1; t <= 2000; ++t) {
        sahte_i2c_hata(t >= 450u && t < 650u);
        if (t == 1500u) {
            komut_gonder(KOMUT_DURUM, NULL, 0);
        }
        sahte_saat_ayarla(t);
        gecit_adim();
        cikti_topla(t);
    }
    TEST_ESIT(0, bozuk);
    const cerceve_t *c = bul(TELEMETRI_TIP, 0);
    TEST_KONTROL(c != NULL && tel_coz(c).ornek == 8u && tel_coz(c).bayrak == TELEMETRI_BAYRAK_SENSOR_HATASI);
    c = bul(TELEMETRI_TIP, 1);
    TEST_KONTROL(c != NULL && tel_coz(c).ornek == 10u && tel_coz(c).bayrak == 0u);
    c = bul(KOMUT_DURUM | KOMUT_YANIT_BITI, 0);
    TEST_KONTROL(c != NULL && c->n == 9u && c->yuk[7] == 0u && c->yuk[8] == 2u);
}

static void ent_crc_ve_cop(void)
{
    sistem_baslat();
    calistir(1, 499);
    uint8_t c[80];
    const uint8_t cop[] = {0x00, 0xFF, 0x13};
    sahte_uart_rx_ekle(cop, sizeof cop);
    size_t n = komut_cercevesi(KOMUT_DURUM, NULL, 0, c);
    c[n - 1u] ^= 0x5Au;
    sahte_uart_rx_ekle(c, n);
    komut_gonder(KOMUT_DURUM, NULL, 0);
    calistir(500, 600);
    const cerceve_t *y = bul(KOMUT_DURUM | KOMUT_YANIT_BITI, 0);
    TEST_KONTROL(y != NULL && y->n == 9u && y->yuk[0] == 0u && y->yuk[6] == 1u);
    TEST_ESIT(1u, say(KOMUT_DURUM | KOMUT_YANIT_BITI));
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(birim_halka),          TEST_AYRI(birim_crc_cerceve), TEST_AYRI(birim_telemetri),
    TEST_AYRI(birim_komut),          TEST_AYRI(birim_olcum),       TEST_AYRI(birim_zamanlayici),
    TEST_AYRI(birim_ayarlar),        TEST_AYRI(birim_uart_kopya),  TEST_AYRI(birim_sensor_adc),
    TEST_AYRI(ent_telemetri_periyodu), TEST_AYRI(ent_periyot_komutu), TEST_AYRI(ent_eksi_sicaklik),
    TEST_AYRI(ent_yanit_ve_telemetri), TEST_AYRI(ent_sensor_hatasi), TEST_AYRI(ent_crc_ve_cop),
};

int main(int argc, char **argv) { return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER)); }
