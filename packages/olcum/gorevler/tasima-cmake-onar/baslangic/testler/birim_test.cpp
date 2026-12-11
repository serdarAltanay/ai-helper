#include <ayar/ayar.hpp>

#include "test.h"

static void ayarla_al()
{
    ayar::Depo d;
    TEST_KONTROL(static_cast<bool>(d.ayarla("hiz", 5)));
    TEST_KONTROL(d.al("hiz").value_or(0) == 5);
    TEST_KONTROL(!d.ayarla("Hiz", 1));
}

static void cerceve_gidis_donus()
{
    ayar::Depo a;
    (void)a.ayarla("x", -7);
    const auto c = a.cerceveye_yaz();
    TEST_KONTROL(static_cast<bool>(c));
    ayar::Depo b;
    TEST_KONTROL(static_cast<bool>(b.cerceveden_oku(c.deger())));
    TEST_KONTROL(b.al("x").value_or(0) == -7);
}

int main()
{
    TEST_CALISTIR(ayarla_al);
    TEST_CALISTIR(cerceve_gidis_donus);
    return TEST_SONUC();
}
