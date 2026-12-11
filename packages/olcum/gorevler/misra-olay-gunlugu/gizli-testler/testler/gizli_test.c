#include <stdint.h>
#include <string.h>

#include "gunluk.h"
#include "test.h"

static float bitten(uint32_t u)
{
    float f;
    memcpy(&f, &u, sizeof f);
    return f;
}

static uint32_t bite(float f)
{
    uint32_t u;
    memcpy(&u, &f, sizeof u);
    return u;
}

static void bos_gunluk(void)
{
    olay_t o;
    uint8_t b[GUNLUK_KAYIT_BOYU];
    gunluk_sifirla();
    TEST_ESIT(0, gunluk_adet());
    memset(&o, 0x5A, sizeof o);
    TEST_KONTROL(!gunluk_al(0, &o));
    TEST_ESIT(0x5A5A5A5Au, o.zaman);
    memset(b, 0x77, sizeof b);
    TEST_KONTROL(!gunluk_seri(0, b));
    TEST_ESIT(0x77, b[0]);
    TEST_ESIT(0, gunluk_say(SEVIYE_BILGI));
}

static void ekle_ve_al(void)
{
    olay_t o;
    gunluk_sifirla();
    gunluk_ekle(100, SEVIYE_BILGI, 7, 2.5f, "baslatildi");
    gunluk_ekle(200, SEVIYE_HATA, 0xFFFF, -1.0f, NULL);
    gunluk_ekle(300, (seviye_t)7, 3, 0.0f, "0123456789abcdefghijklmnopqrstuvwxyz");
    TEST_ESIT(3, gunluk_adet());
    TEST_KONTROL(gunluk_al(0, &o));
    TEST_ESIT(100, o.zaman);
    TEST_ESIT(SEVIYE_BILGI, o.seviye);
    TEST_ESIT(7, o.kod);
    TEST_YAKIN(2.5, o.deger, 0.0);
    TEST_METIN("baslatildi", o.mesaj);
    TEST_KONTROL(gunluk_al(1, &o));
    TEST_ESIT(0xFFFF, o.kod);
    TEST_METIN("", o.mesaj);
    TEST_KONTROL(gunluk_al(2, &o));
    TEST_ESIT(SEVIYE_HATA, o.seviye);
    TEST_METIN("0123456789abcdefghijklm", o.mesaj);
    TEST_ESIT(0, o.mesaj[GUNLUK_MESAJ - 1]);
}

static void mesaj_sifir_dolgu(void)
{
    olay_t o;
    gunluk_sifirla();
    gunluk_ekle(1, SEVIYE_UYARI, 1, 1.0f, "uzun bir mesaj metni....");
    gunluk_ekle(2, SEVIYE_UYARI, 1, 1.0f, "ab");
    TEST_KONTROL(gunluk_al(1, &o));
    for (unsigned i = 2; i < GUNLUK_MESAJ; ++i) {
        if (o.mesaj[i] != 0) {
            TEST_ESIT(0, o.mesaj[i]);
            break;
        }
    }
}

static void halka_tasma(void)
{
    olay_t o;
    gunluk_sifirla();
    for (uint32_t i = 0; i < 40; ++i) {
        gunluk_ekle(i, (seviye_t)(i % 3), (uint16_t)i, (float)i, "x");
    }
    TEST_ESIT(GUNLUK_KAPASITE, gunluk_adet());
    TEST_KONTROL(gunluk_al(0, &o));
    TEST_ESIT(8, o.zaman);
    TEST_KONTROL(gunluk_al(31, &o));
    TEST_ESIT(39, o.zaman);
    TEST_ESIT(39, o.kod);
    memset(&o, 0, sizeof o);
    TEST_KONTROL(!gunluk_al(32, &o));
    TEST_ESIT(0, o.zaman);
    for (uint32_t i = 40; i < 100; ++i) {
        gunluk_ekle(i, SEVIYE_BILGI, 0, 0.0f, "");
    }
    TEST_KONTROL(gunluk_al(0, &o));
    TEST_ESIT(68, o.zaman);
}

static void seviye_sayimi(void)
{
    gunluk_sifirla();
    for (uint32_t i = 0; i < 40; ++i) {
        gunluk_ekle(i, (seviye_t)(i % 3), 0, 0.0f, "");
    }
    /* kalan zamanlar 8..39: seviye = zaman % 3 */
    TEST_ESIT(32, gunluk_say(SEVIYE_BILGI));
    TEST_ESIT(21, gunluk_say(SEVIYE_UYARI));
    TEST_ESIT(11, gunluk_say(SEVIYE_HATA));
}

static void seri_bayt_duzeni(void)
{
    static const uint8_t beklenen[GUNLUK_KAYIT_BOYU] = {
        0x44, 0x33, 0x22, 0x11, 0x01, 0x00, 0xEF, 0xBE, 0x00, 0x00, 0xC0, 0x3F, 'a', 'b', 'c', 0, 0, 0,
        0,    0,    0,    0,    0,    0,    0,    0,    0,    0,    0,    0,    0,    0,    0,   0, 0, 0,
    };
    uint8_t b[GUNLUK_KAYIT_BOYU];
    gunluk_sifirla();
    gunluk_ekle(0x11223344u, SEVIYE_UYARI, 0xBEEF, 1.5f, "abc");
    memset(b, 0xEE, sizeof b);
    TEST_KONTROL(gunluk_seri(0, b));
    TEST_BELLEK(beklenen, b, GUNLUK_KAYIT_BOYU);
}

static void seri_float_bitleri(void)
{
    static const uint32_t desenler[] = {0x80000000u, 0x7FC00123u, 0x00000001u, 0x7F800000u, 0xFF7FFFFFu, 0x3F800000u};
    uint8_t b[GUNLUK_KAYIT_BOYU];
    gunluk_sifirla();
    for (size_t i = 0; i < sizeof desenler / sizeof desenler[0]; ++i) {
        gunluk_ekle((uint32_t)i, SEVIYE_BILGI, 0, bitten(desenler[i]), "f");
    }
    for (size_t i = 0; i < sizeof desenler / sizeof desenler[0]; ++i) {
        TEST_KONTROL(gunluk_seri((uint32_t)i, b));
        const uint32_t u = (uint32_t)b[8] | ((uint32_t)b[9] << 8) | ((uint32_t)b[10] << 16) | ((uint32_t)b[11] << 24);
        TEST_ESIT_HEX(desenler[i], u);
    }
}

static void coz_gidis_donus(void)
{
    uint8_t b[GUNLUK_KAYIT_BOYU];
    olay_t a;
    olay_t c;
    gunluk_sifirla();
    gunluk_ekle(0xDEADBEEFu, SEVIYE_HATA, 0x1234, bitten(0x7FC00123u), "motor asiri akim");
    TEST_KONTROL(gunluk_seri(0, b));
    TEST_KONTROL(gunluk_al(0, &a));
    memset(&c, 0x33, sizeof c);
    TEST_KONTROL(gunluk_coz(b, &c));
    TEST_ESIT_HEX(a.zaman, c.zaman);
    TEST_ESIT(a.seviye, c.seviye);
    TEST_ESIT(a.kod, c.kod);
    TEST_ESIT_HEX(bite(a.deger), bite(c.deger));
    TEST_BELLEK(a.mesaj, c.mesaj, GUNLUK_MESAJ);
}

static void coz_gecersiz(void)
{
    uint8_t b[GUNLUK_KAYIT_BOYU];
    olay_t c;
    gunluk_sifirla();
    gunluk_ekle(5, SEVIYE_BILGI, 1, 1.0f, "tamam");
    TEST_KONTROL(gunluk_seri(0, b));
    TEST_KONTROL(gunluk_coz(b, &c));
    b[5] = 1;
    TEST_KONTROL(!gunluk_coz(b, &c));
    b[5] = 0;
    b[4] = 3;
    TEST_KONTROL(!gunluk_coz(b, &c));
    b[4] = 2;
    TEST_KONTROL(gunluk_coz(b, &c));
    TEST_ESIT(SEVIYE_HATA, c.seviye);
    memset(&b[12], 'z', GUNLUK_MESAJ);
    TEST_KONTROL(!gunluk_coz(b, &c));
    b[35] = 0;
    TEST_KONTROL(gunluk_coz(b, &c));
    TEST_METIN("zzzzzzzzzzzzzzzzzzzzzzz", c.mesaj);
}

static void coz_mesaj_sifirlama(void)
{
    uint8_t b[GUNLUK_KAYIT_BOYU];
    olay_t c;
    memset(b, 0, sizeof b);
    b[4] = 1;
    memcpy(&b[12], "hi\0gizli-veri-kalintisi", 24);
    memset(&c, 'q', sizeof c);
    TEST_KONTROL(gunluk_coz(b, &c));
    TEST_ESIT(SEVIYE_UYARI, c.seviye);
    TEST_METIN("hi", c.mesaj);
    for (unsigned i = 2; i < GUNLUK_MESAJ; ++i) {
        if (c.mesaj[i] != 0) {
            TEST_ESIT(0, c.mesaj[i]);
            break;
        }
    }
}

static void sifirla_sonra(void)
{
    olay_t o;
    gunluk_sifirla();
    for (uint32_t i = 0; i < 50; ++i) {
        gunluk_ekle(i, SEVIYE_UYARI, 0, 0.0f, "a");
    }
    gunluk_sifirla();
    TEST_ESIT(0, gunluk_adet());
    gunluk_ekle(999, SEVIYE_BILGI, 9, 9.0f, "yeni");
    TEST_ESIT(1, gunluk_adet());
    TEST_KONTROL(gunluk_al(0, &o));
    TEST_ESIT(999, o.zaman);
    TEST_METIN("yeni", o.mesaj);
}

int main(void)
{
    TEST_CALISTIR(bos_gunluk);
    TEST_CALISTIR(ekle_ve_al);
    TEST_CALISTIR(mesaj_sifir_dolgu);
    TEST_CALISTIR(halka_tasma);
    TEST_CALISTIR(seviye_sayimi);
    TEST_CALISTIR(seri_bayt_duzeni);
    TEST_CALISTIR(seri_float_bitleri);
    TEST_CALISTIR(coz_gidis_donus);
    TEST_CALISTIR(coz_gecersiz);
    TEST_CALISTIR(coz_mesaj_sifirlama);
    TEST_CALISTIR(sifirla_sonra);
    gunluk_sifirla();
    return TEST_SONUC();
}
