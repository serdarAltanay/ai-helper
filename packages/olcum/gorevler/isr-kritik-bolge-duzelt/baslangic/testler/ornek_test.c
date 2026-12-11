#include "donanim.h"
#include "donanim_sahte.h"
#include "kritik.h"
#include "olay.h"
#include "test.h"

static void basit_kuyruk(void)
{
    uint8_t e = 0;
    sahte_sifirla();
    olay_sifirla();
    TEST_ESIT(0, olay_gonder(5));
    TEST_ESIT(1, olay_sayisi());
    TEST_ESIT(1, olay_al(&e));
    TEST_ESIT(5, e);
    TEST_ESIT(0, olay_al(&e));
}

static void kritik_bolge_kesmeleri_kapatir(void)
{
    sahte_sifirla();
    kritik_gir();
    TEST_ESIT(1, irq_maske_oku());
    kritik_cik();
    TEST_ESIT(0, irq_maske_oku());
}

int main(void)
{
    TEST_CALISTIR(basit_kuyruk);
    TEST_CALISTIR(kritik_bolge_kesmeleri_kapatir);
    return TEST_SONUC();
}
