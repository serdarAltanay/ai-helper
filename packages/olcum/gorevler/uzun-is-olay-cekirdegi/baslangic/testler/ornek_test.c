#include "olaycu.h"
#include "port_sahte.h"
#include "test.h"

static int sira[8];
static int adet;

static void isleyici(gorev_no_t g, const olay_t *o, void *baglam)
{
    (void)o;
    (void)baglam;
    if (adet < 8) {
        sira[adet] = g;
    }
    adet++;
}

static void ornek(void)
{
    static olay_t k0[4], k1[4];
    port_sifirla();
    olaycu_baslat();
    const gorev_no_t dusuk = gorev_olustur(1, isleyici, 0, k0, 4);
    const gorev_no_t yuksek = gorev_olustur(5, isleyici, 0, k1, 4);
    TEST_ESIT(0, dusuk);
    TEST_ESIT(1, yuksek);
    TEST_ESIT(0, olay_gonder(dusuk, 10, 0));
    TEST_ESIT(3u, olaycu_calistir(100, 0)); /* iki BASLA + bir olay */
    TEST_ESIT(1, sira[0]);                  /* önce yüksek öncelik */
    TEST_ESIT(0, sira[1]);
    TEST_ESIT(0, port_ic_ice);
}

int main(void)
{
    TEST_CALISTIR(ornek);
    return TEST_SONUC();
}
