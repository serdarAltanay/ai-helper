#include <cstring>
#include <string>

#include <ayar/ayar.hpp>
#include <ortak/sonuc.hpp>
#include <protokol/cerceve.h>

#include "test.h"

extern "C" std::size_t c_tarafi_cerceve_boyutu(void);
extern "C" std::size_t c_tarafi_azami_yuk(void);

static void cerceve_duzeni_tutarli()
{
    TEST_ESIT(64, PROTOKOL_AZAMI_YUK);
    TEST_ESIT(sizeof(cerceve_t), protokol_cerceve_boyutu());
    TEST_ESIT(sizeof(cerceve_t), c_tarafi_cerceve_boyutu());
    TEST_ESIT(64, c_tarafi_azami_yuk());
}

static void crc_bilinen_deger()
{
    const char* m = "123456789";
    TEST_ESIT_HEX(0x29B1u, protokol_crc16(reinterpret_cast<const std::uint8_t*>(m), 9));
}

static void elli_baytlik_cerceve()
{
    std::uint8_t yuk[50];
    for (int i = 0; i < 50; ++i) {
        yuk[i] = static_cast<std::uint8_t>(i * 7 + 1);
    }
    cerceve_t c{};
    TEST_ESIT(0, protokol_cerceve_kur(&c, 0x11, yuk, sizeof yuk));
    std::uint8_t kablo[4 + 64];
    const std::size_t n = protokol_kodla(&c, kablo, sizeof kablo);
    TEST_ESIT(54, n);
    cerceve_t d{};
    TEST_ESIT(0, protokol_coz(kablo, n, &d));
    TEST_ESIT(50, d.uz);
    TEST_BELLEK(yuk, d.yuk, 50);
    TEST_ESIT(-1, protokol_cerceve_kur(&c, 0x11, yuk, 65));
    kablo[10] ^= 0x01;
    TEST_ESIT(-1, protokol_coz(kablo, n, &d));
}

static void ayar_temel()
{
    ayar::Depo d;
    TEST_KONTROL(static_cast<bool>(d.ayarla("ornekleme_hz", 1000)));
    TEST_KONTROL(static_cast<bool>(d.ayarla("esik_ust", 1200)));
    TEST_KONTROL(static_cast<bool>(d.ayarla("ornekleme_hz", 500)));
    TEST_KONTROL(d.al("ornekleme_hz").value_or(0) == 500);
    TEST_KONTROL(!d.al("yok").has_value());
    TEST_KONTROL(d.ayarla("", 1).hata() == ortak::Hata::Gecersiz);
    TEST_KONTROL(d.ayarla("cok_uzun_bir_anahtar", 1).hata() == ortak::Hata::Gecersiz);
    TEST_ESIT(2, d.kayitlar().size());
    TEST_METIN("ornekleme_hz", d.kayitlar()[0].anahtar.c_str());
}

static void uzun_ayar_dokumu()
{
    ayar::Depo a;
    (void)a.ayarla("ornekleme_hz", 1000);
    (void)a.ayarla("esik_ust", 1200);
    (void)a.ayarla("esik_alt", -40);
    (void)a.ayarla("filtre", 8);
    const auto c = a.cerceveye_yaz();
    TEST_KONTROL(static_cast<bool>(c));
    if (c) {
        TEST_ESIT(std::strlen("ornekleme_hz=1000;esik_ust=1200;esik_alt=-40;filtre=8;"), c.deger().uz);
        ayar::Depo b;
        TEST_KONTROL(static_cast<bool>(b.cerceveden_oku(c.deger())));
        TEST_KONTROL(b.al("filtre").value_or(0) == 8);
        TEST_KONTROL(b.al("esik_alt").value_or(0) == -40);
        TEST_ESIT(4, b.kayitlar().size());
    }
    (void)a.ayarla("kanal_maske", 255);
    TEST_KONTROL(a.cerceveye_yaz().hata() == ortak::Hata::Tasma);
}

int main()
{
    TEST_CALISTIR(cerceve_duzeni_tutarli);
    TEST_CALISTIR(crc_bilinen_deger);
    TEST_CALISTIR(elli_baytlik_cerceve);
    TEST_CALISTIR(ayar_temel);
    TEST_CALISTIR(uzun_ayar_dokumu);
    return TEST_SONUC();
}
