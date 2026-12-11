#include <string.h>

#include "modbus.h"
#include "test.h"
#include "test_ayri.h"

/* testin kendi başvuru CRC'si (uygulamadan bağımsız) */
static uint16_t ref_crc(const uint8_t *p, size_t n)
{
    uint16_t c = 0xFFFFu;
    for (size_t i = 0; i < n; i++) {
        c ^= p[i];
        for (int b = 0; b < 8; b++) {
            c = (c & 1u) ? (uint16_t)((c >> 1) ^ 0xA001u) : (uint16_t)(c >> 1);
        }
    }
    return c;
}

static size_t cerceve(uint8_t *f, size_t n)
{
    uint16_t c = ref_crc(f, n);
    f[n] = (uint8_t)(c & 0xFFu);
    f[n + 1] = (uint8_t)(c >> 8);
    return n + 2;
}

static uint16_t regler[20];
static modbus_kole_t kole;
static uint8_t yanit[300];

static void hazirla(void)
{
    for (int i = 0; i < 20; i++) {
        regler[i] = (uint16_t)(0x1000 + i * 0x0101);
    }
    kole.adres = 0x11;
    kole.registerler = regler;
    kole.register_sayisi = 20;
    memset(yanit, 0xEE, sizeof yanit);
}

static int crc_dogru(const uint8_t *y, size_t n)
{
    if (n < 4) {
        return 0;
    }
    uint16_t c = ref_crc(y, n - 2);
    return y[n - 2] == (c & 0xFFu) && y[n - 1] == (c >> 8);
}

static void crc_vektorleri(void)
{
    const uint8_t a[6] = {0x01, 0x03, 0x00, 0x00, 0x00, 0x0A};
    TEST_ESIT_HEX(0xCDC5u, modbus_crc16(a, 6));
    TEST_ESIT_HEX(0x4B37u, modbus_crc16((const uint8_t *)"123456789", 9));
    TEST_ESIT_HEX(0xFFFFu, modbus_crc16(a, 0));
}

static void oku_03(void)
{
    uint8_t f[16] = {0x11, 0x03, 0x00, 0x02, 0x00, 0x03};
    hazirla();
    size_t n = modbus_isle(&kole, f, cerceve(f, 6), yanit, sizeof yanit);
    TEST_ESIT(11, n);
    const uint8_t b[9] = {0x11, 0x03, 0x06, 0x12, 0x02, 0x13, 0x03, 0x14, 0x04};
    TEST_BELLEK(b, yanit, 9);
    TEST_KONTROL(crc_dogru(yanit, n));
}

static void oku_son_registerler(void)
{
    uint8_t f[16] = {0x11, 0x03, 0x00, 0x12, 0x00, 0x02};
    hazirla();
    size_t n = modbus_isle(&kole, f, cerceve(f, 6), yanit, sizeof yanit);
    TEST_ESIT(9, n);
    TEST_ESIT_HEX(0x22u, yanit[3]);
    TEST_ESIT_HEX(0x13u, yanit[6]);
}

static void oku_adres_disi(void)
{
    uint8_t f[16] = {0x11, 0x03, 0x00, 0x13, 0x00, 0x02};
    hazirla();
    size_t n = modbus_isle(&kole, f, cerceve(f, 6), yanit, sizeof yanit);
    TEST_ESIT(5, n);
    TEST_ESIT_HEX(0x83u, yanit[1]);
    TEST_ESIT_HEX(0x02u, yanit[2]);
    TEST_KONTROL(crc_dogru(yanit, n));
    /* bas + adet 16 biti aşarsa da adres hatası */
    uint8_t g[16] = {0x11, 0x03, 0xFF, 0xFF, 0x00, 0x02};
    n = modbus_isle(&kole, g, cerceve(g, 6), yanit, sizeof yanit);
    TEST_ESIT(5, n);
    TEST_ESIT_HEX(0x02u, yanit[2]);
}

static void oku_adet_gecersiz(void)
{
    uint8_t f[16] = {0x11, 0x03, 0x00, 0x00, 0x00, 0x00};
    hazirla();
    size_t n = modbus_isle(&kole, f, cerceve(f, 6), yanit, sizeof yanit);
    TEST_ESIT(5, n);
    TEST_ESIT_HEX(0x03u, yanit[2]);
    /* 126 > 125: adres aralığı da aşılsa önce değer hatası */
    uint8_t g[16] = {0x11, 0x03, 0x00, 0x00, 0x00, 0x7E};
    n = modbus_isle(&kole, g, cerceve(g, 6), yanit, sizeof yanit);
    TEST_ESIT(5, n);
    TEST_ESIT_HEX(0x03u, yanit[2]);
}

static void crc_hatasi_yanitsiz(void)
{
    uint8_t f[16] = {0x11, 0x03, 0x00, 0x00, 0x00, 0x01};
    hazirla();
    size_t n = cerceve(f, 6);
    f[n - 1] ^= 0x01u;
    TEST_ESIT(0, modbus_isle(&kole, f, n, yanit, sizeof yanit));
    TEST_ESIT(0, modbus_isle(&kole, f, 3, yanit, sizeof yanit));
}

static void baska_adres_yanitsiz(void)
{
    uint8_t f[16] = {0x12, 0x06, 0x00, 0x00, 0x12, 0x34};
    hazirla();
    TEST_ESIT(0, modbus_isle(&kole, f, cerceve(f, 6), yanit, sizeof yanit));
    TEST_ESIT_HEX(0x1000u, regler[0]);
}

static void yaz_06(void)
{
    uint8_t f[16] = {0x11, 0x06, 0x00, 0x05, 0xAB, 0xCD};
    hazirla();
    size_t m = cerceve(f, 6);
    size_t n = modbus_isle(&kole, f, m, yanit, sizeof yanit);
    TEST_ESIT(8, n);
    TEST_BELLEK(f, yanit, 8);
    TEST_ESIT_HEX(0xABCDu, regler[5]);
    uint8_t g[16] = {0x11, 0x06, 0x00, 0x14, 0x00, 0x01};
    n = modbus_isle(&kole, g, cerceve(g, 6), yanit, sizeof yanit);
    TEST_ESIT(5, n);
    TEST_ESIT_HEX(0x86u, yanit[1]);
    TEST_ESIT_HEX(0x02u, yanit[2]);
}

static void yaz_10(void)
{
    uint8_t f[32] = {0x11, 0x10, 0x00, 0x03, 0x00, 0x02, 0x04, 0x0A, 0x0B, 0x0C, 0x0D};
    hazirla();
    size_t n = modbus_isle(&kole, f, cerceve(f, 11), yanit, sizeof yanit);
    TEST_ESIT(8, n);
    TEST_BELLEK(f, yanit, 6);
    TEST_KONTROL(crc_dogru(yanit, n));
    TEST_ESIT_HEX(0x0A0Bu, regler[3]);
    TEST_ESIT_HEX(0x0C0Du, regler[4]);
    TEST_ESIT_HEX(0x1505u, regler[5]);
}

static void yaz_10_tutarsiz(void)
{
    /* bayt sayısı 2*adet değil */
    uint8_t f[32] = {0x11, 0x10, 0x00, 0x03, 0x00, 0x02, 0x03, 0x0A, 0x0B, 0x0C};
    hazirla();
    size_t n = modbus_isle(&kole, f, cerceve(f, 10), yanit, sizeof yanit);
    TEST_ESIT(5, n);
    TEST_ESIT_HEX(0x90u, yanit[1]);
    TEST_ESIT_HEX(0x03u, yanit[2]);
    TEST_ESIT_HEX(0x1303u, regler[3]);
    /* aralık dışı: hiçbir register yazılmaz */
    uint8_t g[32] = {0x11, 0x10, 0x00, 0x13, 0x00, 0x02, 0x04, 0x01, 0x02, 0x03, 0x04};
    n = modbus_isle(&kole, g, cerceve(g, 11), yanit, sizeof yanit);
    TEST_ESIT(5, n);
    TEST_ESIT_HEX(0x02u, yanit[2]);
    TEST_ESIT_HEX(0x2313u, regler[19]);
}

static void bilinmeyen_fonksiyon(void)
{
    uint8_t f[16] = {0x11, 0x2B, 0x0E, 0x01, 0x00};
    hazirla();
    size_t n = modbus_isle(&kole, f, cerceve(f, 5), yanit, sizeof yanit);
    TEST_ESIT(5, n);
    TEST_ESIT_HEX(0xABu, yanit[1]);
    TEST_ESIT_HEX(0x01u, yanit[2]);
    TEST_KONTROL(crc_dogru(yanit, n));
}

static void yayin(void)
{
    uint8_t f[16] = {0x00, 0x06, 0x00, 0x01, 0x55, 0xAA};
    hazirla();
    TEST_ESIT(0, modbus_isle(&kole, f, cerceve(f, 6), yanit, sizeof yanit));
    TEST_ESIT_HEX(0x55AAu, regler[1]);
    uint8_t g[16] = {0x00, 0x03, 0x00, 0x00, 0x00, 0x01};
    TEST_ESIT(0, modbus_isle(&kole, g, cerceve(g, 6), yanit, sizeof yanit));
    uint8_t h[16] = {0x00, 0x06, 0x00, 0x30, 0x00, 0x01};
    TEST_ESIT(0, modbus_isle(&kole, h, cerceve(h, 6), yanit, sizeof yanit));
    TEST_ESIT_HEX(0xEEu, yanit[0]);
}

static void uzunluk_hatali_03(void)
{
    uint8_t f[16] = {0x11, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00};
    hazirla();
    size_t n = modbus_isle(&kole, f, cerceve(f, 7), yanit, sizeof yanit);
    TEST_ESIT(5, n);
    TEST_ESIT_HEX(0x03u, yanit[2]);
}

static void yanit_kapasitesi(void)
{
    uint8_t f[16] = {0x11, 0x03, 0x00, 0x00, 0x00, 0x05};
    hazirla();
    TEST_ESIT(0, modbus_isle(&kole, f, cerceve(f, 6), yanit, 14));
    TEST_ESIT_HEX(0xEEu, yanit[0]);
    TEST_ESIT(15, modbus_isle(&kole, f, cerceve(f, 6), yanit, 15));
    uint8_t g[16] = {0x11, 0x06, 0x00, 0x00, 0x77, 0x77};
    memset(yanit, 0xEE, sizeof yanit);
    TEST_ESIT(0, modbus_isle(&kole, g, cerceve(g, 6), yanit, 7));
    TEST_ESIT_HEX(0x1000u, regler[0]);
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(crc_vektorleri),
    TEST_AYRI(oku_03),
    TEST_AYRI(oku_son_registerler),
    TEST_AYRI(oku_adres_disi),
    TEST_AYRI(oku_adet_gecersiz),
    TEST_AYRI(crc_hatasi_yanitsiz),
    TEST_AYRI(baska_adres_yanitsiz),
    TEST_AYRI(yaz_06),
    TEST_AYRI(yaz_10),
    TEST_AYRI(yaz_10_tutarsiz),
    TEST_AYRI(bilinmeyen_fonksiyon),
    TEST_AYRI(yayin),
    TEST_AYRI(uzunluk_hatali_03),
    TEST_AYRI(yanit_kapasitesi),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
