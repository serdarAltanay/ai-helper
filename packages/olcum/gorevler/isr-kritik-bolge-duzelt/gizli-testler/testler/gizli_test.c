#include "donanim.h"
#include "donanim_sahte.h"
#include "kritik.h"
#include "olay.h"
#include "test.h"
#include "zaman.h"

static void hazirla(void)
{
    sahte_sifirla();
    olay_sifirla();
    sahte_sifirla();
}

static void ic_ice_kritik(void)
{
    hazirla();
    kritik_gir();
    kritik_gir();
    kritik_cik();
    TEST_ESIT(1, irq_maske_oku());
    kritik_cik();
    TEST_ESIT(0, irq_maske_oku());
}

static void onceden_kapaliysa_kapali_kalir(void)
{
    hazirla();
    irq_kapat();
    kritik_gir();
    kritik_cik();
    TEST_ESIT(1, irq_maske_oku());
    kritik_gir();
    kritik_gir();
    kritik_cik();
    kritik_cik();
    TEST_ESIT(1, irq_maske_oku());
    irq_ac();
    kritik_gir();
    kritik_cik();
    TEST_ESIT(0, irq_maske_oku());
}

static void kesmeler_kapaliyken_kuyruk(void)
{
    /* başlatma kodu kesmeler kapalıyken olay gönderebilir */
    uint8_t e = 0;
    hazirla();
    irq_kapat();
    TEST_ESIT(0, olay_gonder(1));
    TEST_ESIT(1, irq_maske_oku());
    TEST_ESIT(1, olay_al(&e));
    TEST_ESIT(1, irq_maske_oku());
    TEST_ESIT(0, olay_sayisi());
    TEST_ESIT(1, irq_maske_oku());
    irq_ac();
}

static void isr_b_gonder(void) { (void)olay_gonder('B'); }

static void gonderirken_kesme_gelir(void)
{
    uint8_t e = 0;
    hazirla();
    sahte_kesme_kritikte(isr_b_gonder);
    TEST_ESIT(0, olay_gonder('A'));
    TEST_ESIT(1, sahte_kesme_sayisi());
    TEST_ESIT(2, olay_sayisi());
    TEST_ESIT(1, olay_al(&e));
    TEST_ESIT('A', e);
    TEST_ESIT(1, olay_al(&e));
    TEST_ESIT('B', e);
    TEST_ESIT(0, olay_al(&e));
}

static void alirken_kesme_gelir(void)
{
    uint8_t e = 0;
    hazirla();
    TEST_ESIT(0, olay_gonder('X'));
    sahte_kesme_kritikte(isr_b_gonder);
    TEST_ESIT(1, olay_al(&e));
    TEST_ESIT('X', e);
    TEST_ESIT(1, sahte_kesme_sayisi());
    TEST_ESIT(1, olay_sayisi());
    TEST_ESIT(1, olay_al(&e));
    TEST_ESIT('B', e);
    TEST_ESIT(0, olay_sayisi());
}

static void bosken_kesme_gelir(void)
{
    uint8_t e = 0;
    hazirla();
    sahte_kesme_kritikte(isr_b_gonder);
    (void)olay_al(&e);
    TEST_ESIT(1, sahte_kesme_sayisi());
    TEST_ESIT(1, olay_sayisi());
    e = 0;
    TEST_ESIT(1, olay_al(&e));
    TEST_ESIT('B', e);
}

static void dolu_kuyruk_ve_kesme(void)
{
    uint8_t e = 0;
    hazirla();
    for (uint8_t i = 0; i < OLAY_KAPASITE - 1u; i++) {
        TEST_ESIT(0, olay_gonder(i));
    }
    /* son boş yer için ana bağlam ve kesme yarışır: önce gelen (ana bağlam) sığar */
    sahte_kesme_kritikte(isr_b_gonder);
    TEST_ESIT(0, olay_gonder('A'));
    TEST_ESIT(OLAY_KAPASITE, olay_sayisi());
    for (uint8_t i = 0; i < OLAY_KAPASITE - 1u; i++) {
        TEST_ESIT(1, olay_al(&e));
        TEST_ESIT(i, e);
    }
    TEST_ESIT(1, olay_al(&e));
    TEST_ESIT('A', e);
    TEST_ESIT(0, olay_al(&e));
}

static void cok_tur_sarma(void)
{
    uint8_t e = 0;
    hazirla();
    for (int tur = 0; tur < 40; tur++) {
        sahte_kesme_kritikte(isr_b_gonder);
        TEST_ESIT(0, olay_gonder((uint8_t)tur));
        TEST_ESIT(1, olay_al(&e));
        TEST_ESIT(tur, e);
        TEST_ESIT(1, olay_al(&e));
        TEST_ESIT('B', e);
        TEST_ESIT(0, olay_sayisi());
    }
}

static void zaman_basit(void)
{
    zaman_ayarla(1000u);
    uint32_t b = zaman_simdi();
    for (int i = 0; i < 9; i++) {
        zaman_tik_isr();
    }
    TEST_ESIT(0, zaman_doldu(b, 10u));
    zaman_tik_isr();
    TEST_ESIT(1, zaman_doldu(b, 10u));
    TEST_ESIT(1, zaman_doldu(b, 0u));
}

static void zaman_tasma_hedef_sarar(void)
{
    zaman_ayarla(0xFFFFFFF0u);
    uint32_t b = zaman_simdi();
    for (int i = 0; i < 5; i++) {
        zaman_tik_isr();
    }
    TEST_ESIT(0, zaman_doldu(b, 0x20u));
    for (int i = 0; i < 0x1B; i++) {
        zaman_tik_isr();
    }
    TEST_ESIT(1, zaman_doldu(b, 0x20u));
}

static void zaman_tasma_sayac_sarar(void)
{
    zaman_ayarla(0xFFFFFFF0u);
    uint32_t b = zaman_simdi();
    for (int i = 0; i < 0x20; i++) {
        zaman_tik_isr();
    }
    TEST_ESIT(0x10u, zaman_simdi());
    TEST_ESIT(1, zaman_doldu(b, 0x08u));
    TEST_ESIT(0, zaman_doldu(b, 0x21u));
}

int main(void)
{
    TEST_CALISTIR(ic_ice_kritik);
    TEST_CALISTIR(onceden_kapaliysa_kapali_kalir);
    TEST_CALISTIR(kesmeler_kapaliyken_kuyruk);
    TEST_CALISTIR(gonderirken_kesme_gelir);
    TEST_CALISTIR(alirken_kesme_gelir);
    TEST_CALISTIR(bosken_kesme_gelir);
    TEST_CALISTIR(dolu_kuyruk_ve_kesme);
    TEST_CALISTIR(cok_tur_sarma);
    TEST_CALISTIR(zaman_basit);
    TEST_CALISTIR(zaman_tasma_hedef_sarar);
    TEST_CALISTIR(zaman_tasma_sayac_sarar);
    return TEST_SONUC();
}
