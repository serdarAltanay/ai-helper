#include <stddef.h>
#include <stdint.h>

#include "sim_test.h"
#include "zaman.h"

#define SYST_CSR (*(volatile uint32_t *)0xE000E010u)
#define SYST_RVR (*(volatile uint32_t *)0xE000E014u)
#define SHPR3 (*(volatile uint32_t *)0xE000ED20u)

static uint32_t primask_oku(void)
{
    uint32_t p;
    __asm volatile("mrs %0, primask" : "=r"(p));
    return p;
}

static void kesme_kapat(void) { __asm volatile("cpsid i" : : : "memory"); }
static void kesme_ac(void) { __asm volatile("cpsie i" : : : "memory"); }

/* ---- olay günlüğü (geri çağırmalar kesme bağlamında yazar) ---- */

typedef struct {
    uint8_t kim;
    uint32_t an;
} olay_t;

#define GUNLUK_BOYU 64u
static volatile olay_t gunluk[GUNLUK_BOYU];
static volatile uint32_t olay_sayisi;

static void gunluge_yaz(uint8_t kim)
{
    const uint32_t i = olay_sayisi;
    if (i < GUNLUK_BOYU) {
        gunluk[i].kim = kim;
        gunluk[i].an = zaman_simdi();
    }
    olay_sayisi = i + 1u;
}

static void olay(void *baglam) { gunluge_yaz((uint8_t)(uintptr_t)baglam); }

#define KIM(n) ((void *)(uintptr_t)(n))

/* Değer hedefe ulaşana ya da azami_tik geçene kadar bekler. Sayaç hiç ilerlemiyorsa döngü sınırı kurtarır. */
static void bekle_deger(volatile uint32_t *deger, uint32_t hedef, uint32_t azami_tik)
{
    const uint32_t bas = zaman_simdi();
    uint32_t dongu = 0u;
    while (*deger < hedef && (uint32_t)(zaman_simdi() - bas) < azami_tik && ++dongu < 20000000u) {
        __asm volatile("nop");
    }
}

/* Kesmeler kapalıyken kurar; kurulum tikini döndürür. */
static uint32_t kur_t0(zamanlayici_t *z, uint32_t ilk, uint32_t periyot, void *kim)
{
    kesme_kapat();
    const uint32_t t0 = zaman_simdi();
    (void)zaman_kur(z, ilk, periyot, olay, kim);
    kesme_ac();
    return t0;
}

/* Kurulumu bir geri çağırmanın içinde (tek bir tikte, araya tik girmeden) yapar. */
static zamanlayici_t kurucu;
static void (*kurulum_fn)(void);
static volatile uint32_t kurulum_ani;
static volatile uint32_t kurulum_tamam;

static void kurulum_geri(void *baglam)
{
    (void)baglam;
    kurulum_ani = zaman_simdi();
    kurulum_fn();
    kurulum_tamam = 1u;
}

static int geri_cagirmada_kur(void (*fn)(void))
{
    kurulum_fn = fn;
    kurulum_tamam = 0u;
    if (zaman_kur(&kurucu, 1u, 0u, kurulum_geri, NULL) != 0) {
        return 0;
    }
    bekle_deger(&kurulum_tamam, 1u, 50u);
    return kurulum_tamam == 1u;
}

static void sifirla(uint32_t ilk_tik)
{
    zaman_baslat(ilk_tik);
    olay_sayisi = 0u;
}

/* ---------------------------------------------------------------- testler */

static void yazmac_ayari(void)
{
    SHPR3 = 0x00400000u;
    SYST_RVR = 0x1234u;
    zaman_baslat(500u);
    SIM_ESIT(167999u, SYST_RVR);
    SIM_ESIT(7u, SYST_CSR & 7u);
    SIM_ESIT(0xF0400000u, SHPR3);
    SIM_KONTROL((uint32_t)(zaman_simdi() - 500u) <= 2u);
}

static void sayac_ve_bekleme(void)
{
    sifirla(0u);
    uint32_t bas = zaman_simdi();
    zaman_bekle(25u);
    SIM_KONTROL((uint32_t)(zaman_simdi() - bas) >= 25u);
    zaman_bekle(0u);

    sifirla(0xFFFFFFF8u);
    bas = zaman_simdi();
    zaman_bekle(16u);
    SIM_KONTROL((uint32_t)(zaman_simdi() - bas) >= 16u);
    SIM_KONTROL(zaman_simdi() < 0x100u); /* sıfırdan geçti */
}

static zamanlayici_t tek_a;
static volatile uint32_t tek_kurulu_gozlem;
static void tek_geri(void *b)
{
    tek_kurulu_gozlem = zaman_kurulu((const zamanlayici_t *)b) ? 1u : 0u;
    gunluge_yaz(1u);
}

static void tek_seferlik(void)
{
    sifirla(1000u);
    tek_kurulu_gozlem = 7u;
    SIM_KONTROL(!zaman_kurulu(&tek_a));
    kesme_kapat();
    const uint32_t t0 = zaman_simdi();
    SIM_ESIT(0, zaman_kur(&tek_a, 5u, 0u, tek_geri, &tek_a));
    kesme_ac();
    SIM_KONTROL(zaman_kurulu(&tek_a));
    bekle_deger(&olay_sayisi, 1u, 50u);
    zaman_bekle(10u);
    SIM_ESIT(1u, olay_sayisi);
    SIM_ESIT(t0 + 5u, gunluk[0].an);
    SIM_ESIT(0u, tek_kurulu_gozlem); /* geri çağırma anında artık kurulu değil */
    SIM_KONTROL(!zaman_kurulu(&tek_a));
}

static void periyodik(void)
{
    static zamanlayici_t a;
    sifirla(0u);
    const uint32_t t0 = kur_t0(&a, 3u, 4u, KIM(2));
    bekle_deger(&olay_sayisi, 5u, 100u);
    kesme_kapat();
    zaman_iptal(&a);
    const uint32_t n = olay_sayisi;
    kesme_ac();
    SIM_KONTROL(n >= 5u);
    for (uint32_t i = 0; i < 5u && i < n; ++i) {
        SIM_ESIT(t0 + 3u + 4u * i, gunluk[i].an);
    }
    SIM_KONTROL(!zaman_kurulu(&a));
    zaman_bekle(12u);
    SIM_ESIT(n, olay_sayisi);
}

static zamanlayici_t sira_a, sira_b, sira_c, sira_p;
static void sira_kurulumu(void)
{
    (void)zaman_kur(&sira_p, 2u, 2u, olay, KIM(4));
    (void)zaman_kur(&sira_c, 6u, 0u, olay, KIM(3));
    (void)zaman_kur(&sira_a, 6u, 0u, olay, KIM(1));
    (void)zaman_kur(&sira_b, 4u, 0u, olay, KIM(2));
    (void)zaman_kur(&sira_b, 6u, 0u, olay, KIM(2)); /* yeniden kurulum: en sona geçer */
}

static void ayni_tik_sirasi(void)
{
    sifirla(0u);
    SIM_KONTROL(geri_cagirmada_kur(sira_kurulumu));
    const uint32_t t = kurulum_ani;
    bekle_deger(&olay_sayisi, 6u, 60u);
    zaman_iptal(&sira_p);
    static const uint8_t kim[6] = {4u, 4u, 4u, 3u, 1u, 2u};
    static const uint8_t an[6] = {2u, 4u, 6u, 6u, 6u, 6u};
    SIM_KONTROL(olay_sayisi >= 6u);
    for (uint32_t i = 0; i < 6u; ++i) {
        SIM_ESIT(kim[i], gunluk[i].kim);
        SIM_ESIT(t + an[i], gunluk[i].an);
    }
}

/* x: y'yi iptal eder, q'yu yeniden kurar; z: kendini bir kez yeniden kurar; v: yeni u'yu kurar;
 * w: periyodik, üçüncü çağrıda kendini iptal eder. */
static zamanlayici_t dx, dy, dz, dv, dq, dw, du;
static uint32_t dz_sayac, dw_sayac;

static void dx_geri(void *b)
{
    gunluge_yaz((uint8_t)(uintptr_t)b);
    zaman_iptal(&dy);
    (void)zaman_kur(&dq, 4u, 0u, olay, KIM(5));
}

static void dz_geri(void *b)
{
    gunluge_yaz((uint8_t)(uintptr_t)b);
    if (++dz_sayac == 1u) {
        (void)zaman_kur(&dz, 2u, 0u, dz_geri, b);
    }
}

static void dv_geri(void *b)
{
    gunluge_yaz((uint8_t)(uintptr_t)b);
    (void)zaman_kur(&du, 1u, 0u, olay, KIM(7));
}

static void dw_geri(void *b)
{
    gunluge_yaz((uint8_t)(uintptr_t)b);
    if (++dw_sayac == 3u) {
        zaman_iptal(&dw);
    }
}

static void degisiklik_kurulumu(void)
{
    dz_sayac = 0u;
    dw_sayac = 0u;
    (void)zaman_kur(&dx, 3u, 0u, dx_geri, KIM(1));
    (void)zaman_kur(&dy, 3u, 0u, olay, KIM(2));
    (void)zaman_kur(&dz, 3u, 0u, dz_geri, KIM(3));
    (void)zaman_kur(&dv, 3u, 0u, dv_geri, KIM(4));
    (void)zaman_kur(&dq, 3u, 0u, olay, KIM(5));
    (void)zaman_kur(&dw, 2u, 2u, dw_geri, KIM(6));
}

static void geri_cagirmada_degisiklik(void)
{
    sifirla(0u);
    SIM_KONTROL(geri_cagirmada_kur(degisiklik_kurulumu));
    const uint32_t t = kurulum_ani;
    bekle_deger(&olay_sayisi, 9u, 60u);
    zaman_bekle(10u);
    static const uint8_t kim[9] = {6u, 1u, 3u, 4u, 6u, 7u, 3u, 6u, 5u};
    static const uint8_t an[9] = {2u, 3u, 3u, 3u, 4u, 4u, 5u, 6u, 7u};
    SIM_ESIT(9u, olay_sayisi);
    for (uint32_t i = 0; i < 9u; ++i) {
        SIM_ESIT(kim[i], gunluk[i].kim);
        SIM_ESIT(t + an[i], gunluk[i].an);
    }
    SIM_KONTROL(!zaman_kurulu(&dx) && !zaman_kurulu(&dy) && !zaman_kurulu(&dz) && !zaman_kurulu(&dv));
    SIM_KONTROL(!zaman_kurulu(&dq) && !zaman_kurulu(&dw) && !zaman_kurulu(&du));
}

static void sarma(void)
{
    static zamanlayici_t a, b;
    sifirla(0xFFFFFFF0u);
    const uint32_t ta = kur_t0(&a, 20u, 0u, KIM(1));
    const uint32_t tb = kur_t0(&b, 10u, 7u, KIM(2));
    bekle_deger(&olay_sayisi, 4u, 80u);
    zaman_iptal(&b);
    uint32_t na = 0u;
    uint32_t nb = 0u;
    const uint32_t n = olay_sayisi < GUNLUK_BOYU ? olay_sayisi : GUNLUK_BOYU;
    for (uint32_t i = 0; i < n; ++i) {
        if (gunluk[i].kim == 1u) {
            SIM_ESIT(ta + 20u, gunluk[i].an);
            ++na;
        } else if (nb < 3u) {
            SIM_ESIT(tb + 10u + 7u * nb, gunluk[i].an);
            ++nb;
        }
    }
    SIM_ESIT(1u, na);
    SIM_ESIT(3u, nb);
}

static void kesme_durumu(void)
{
    static zamanlayici_t a, b;
    sifirla(0u);
    kesme_kapat();
    SIM_ESIT(0, zaman_kur(&a, 50u, 0u, olay, KIM(1)));
    SIM_ESIT(1u, primask_oku());
    SIM_KONTROL(zaman_kurulu(&a));
    zaman_iptal(&a);
    SIM_ESIT(1u, primask_oku());
    SIM_KONTROL(!zaman_kurulu(&a));
    SIM_ESIT(0, zaman_kur(&a, 50u, 0u, olay, KIM(1)));
    SIM_ESIT(1u, primask_oku());
    kesme_ac();
    zaman_iptal(&a);
    SIM_ESIT(0u, primask_oku());
    SIM_ESIT(0, zaman_kur(&b, 50u, 0u, olay, KIM(2)));
    SIM_ESIT(0u, primask_oku());
    SIM_KONTROL(zaman_kurulu(&b));
    zaman_iptal(&b);
}

static void gecersiz_ve_baslat(void)
{
    static zamanlayici_t a, b;
    sifirla(0u);
    SIM_ESIT((uint32_t)-1, (uint32_t)zaman_kur(NULL, 5u, 0u, olay, KIM(1)));
    SIM_ESIT((uint32_t)-1, (uint32_t)zaman_kur(&a, 5u, 0u, NULL, KIM(1)));
    SIM_ESIT((uint32_t)-1, (uint32_t)zaman_kur(&a, 0u, 5u, olay, KIM(1)));
    SIM_KONTROL(!zaman_kurulu(&a));
    zaman_iptal(NULL);
    zaman_iptal(&a);
    SIM_ESIT(0, zaman_kur(&a, 5u, 0u, olay, KIM(1)));
    SIM_ESIT((uint32_t)-1, (uint32_t)zaman_kur(&a, 0u, 0u, olay, KIM(2)));
    SIM_KONTROL(zaman_kurulu(&a));
    SIM_ESIT(0, zaman_kur(&b, 3u, 1u, olay, KIM(3)));
    sifirla(0u); /* kurulu zamanlayıcılar iptal edilir */
    SIM_KONTROL(!zaman_kurulu(&a));
    SIM_KONTROL(!zaman_kurulu(&b));
    zaman_bekle(10u);
    SIM_ESIT(0u, olay_sayisi);
    const uint32_t t0 = kur_t0(&a, 2u, 0u, KIM(4));
    bekle_deger(&olay_sayisi, 1u, 30u);
    SIM_ESIT(1u, olay_sayisi);
    SIM_ESIT(4u, gunluk[0].kim);
    SIM_ESIT(t0 + 2u, gunluk[0].an);
}

static void yeniden_kurma(void)
{
    static zamanlayici_t a;
    sifirla(0u);
    (void)kur_t0(&a, 10u, 0u, KIM(1));
    const uint32_t t1 = kur_t0(&a, 3u, 0u, KIM(2));
    bekle_deger(&olay_sayisi, 1u, 30u);
    zaman_bekle(15u);
    SIM_ESIT(1u, olay_sayisi);
    SIM_ESIT(2u, gunluk[0].kim);
    SIM_ESIT(t1 + 3u, gunluk[0].an);

    olay_sayisi = 0u;
    (void)kur_t0(&a, 2u, 3u, KIM(3));
    const uint32_t t2 = kur_t0(&a, 4u, 0u, KIM(4)); /* periyodikten tek seferliğe */
    bekle_deger(&olay_sayisi, 1u, 30u);
    zaman_bekle(12u);
    SIM_ESIT(1u, olay_sayisi);
    SIM_ESIT(4u, gunluk[0].kim);
    SIM_ESIT(t2 + 4u, gunluk[0].an);
    SIM_KONTROL(!zaman_kurulu(&a));
}

/* 16 zamanlayıcı: i. için ilk = i + 1, periyot = i % 5 + 1. Pencere: kurulumdan sonraki 40 tik. */
#define COK 16u
static zamanlayici_t cok_z[COK];
static volatile uint32_t cok_sayac[COK];
static volatile uint32_t cok_son_an, cok_son_kim, cok_sira_hatasi;

static void cok_geri(void *b)
{
    const uint32_t kim = (uint32_t)(uintptr_t)b;
    const uint32_t an = zaman_simdi();
    if ((uint32_t)(an - kurulum_ani) > 40u) {
        return;
    }
    if (an == cok_son_an && kim <= cok_son_kim) {
        cok_sira_hatasi = 1u;
    }
    cok_son_an = an;
    cok_son_kim = kim;
    cok_sayac[kim] = cok_sayac[kim] + 1u;
}

static void cok_kurulumu(void)
{
    for (uint32_t i = 0; i < COK; ++i) {
        (void)zaman_kur(&cok_z[i], i + 1u, i % 5u + 1u, cok_geri, KIM(i));
    }
}

static void cok_zamanlayici(void)
{
    sifirla(0x7FFFFFF0u);
    cok_son_an = 0u;
    cok_son_kim = 0u;
    cok_sira_hatasi = 0u;
    SIM_KONTROL(geri_cagirmada_kur(cok_kurulumu));
    const uint32_t hedef = kurulum_ani + 42u;
    uint32_t dongu = 0u;
    while ((int32_t)(zaman_simdi() - hedef) < 0 && ++dongu < 20000000u) {
        __asm volatile("nop");
    }
    for (uint32_t i = 0; i < COK; ++i) {
        zaman_iptal(&cok_z[i]);
    }
    for (uint32_t i = 0; i < COK; ++i) {
        const uint32_t ilk = i + 1u;
        const uint32_t per = i % 5u + 1u;
        SIM_ESIT((40u - ilk) / per + 1u, cok_sayac[i]);
        SIM_KONTROL(!zaman_kurulu(&cok_z[i]));
    }
    SIM_ESIT(0u, cok_sira_hatasi);
}

int main(void)
{
    SIM_CALISTIR(yazmac_ayari);
    SIM_CALISTIR(sayac_ve_bekleme);
    SIM_CALISTIR(tek_seferlik);
    SIM_CALISTIR(periyodik);
    SIM_CALISTIR(ayni_tik_sirasi);
    SIM_CALISTIR(geri_cagirmada_degisiklik);
    SIM_CALISTIR(sarma);
    SIM_CALISTIR(kesme_durumu);
    SIM_CALISTIR(gecersiz_ve_baslat);
    SIM_CALISTIR(yeniden_kurma);
    SIM_CALISTIR(cok_zamanlayici);
    sim_test_bitir();
    return 0;
}
