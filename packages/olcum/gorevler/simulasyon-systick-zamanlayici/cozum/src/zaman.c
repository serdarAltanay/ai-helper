#include "zaman.h"

#include <stddef.h>

#define SYST_CSR (*(volatile uint32_t *)0xE000E010u)
#define SYST_RVR (*(volatile uint32_t *)0xE000E014u)
#define SYST_CVR (*(volatile uint32_t *)0xE000E018u)
#define SHPR3 (*(volatile uint32_t *)0xE000ED20u)

#define CSR_ENABLE (1u << 0)
#define CSR_TICKINT (1u << 1)
#define CSR_CLKSOURCE (1u << 2)

/* zamanlayici_t.kurulu değerleri */
#define BOS 0u
#define BEKLIYOR 1u
#define TETIKLENECEK 2u /* bu tikte süresi doldu, henüz çağrılmadı */

static volatile uint32_t tik;
/* Kurulu zamanlayıcılar, zaman_kur sırasıyla. */
static zamanlayici_t *bas;
static zamanlayici_t *son;

static uint32_t kilitle(void)
{
    uint32_t primask;
    __asm volatile("mrs %0, primask\n\tcpsid i" : "=r"(primask) : : "memory");
    return primask;
}

static void birak(uint32_t primask)
{
    __asm volatile("msr primask, %0" : : "r"(primask) : "memory");
}

static void listeden_cikar(const zamanlayici_t *z)
{
    zamanlayici_t *onceki = NULL;
    for (zamanlayici_t *p = bas; p != NULL; p = p->sonraki) {
        if (p == z) {
            if (onceki != NULL) {
                onceki->sonraki = p->sonraki;
            } else {
                bas = p->sonraki;
            }
            if (son == p) {
                son = onceki;
            }
            p->sonraki = NULL;
            return;
        }
        onceki = p;
    }
}

static void sona_ekle(zamanlayici_t *z)
{
    z->sonraki = NULL;
    if (son != NULL) {
        son->sonraki = z;
    } else {
        bas = z;
    }
    son = z;
}

void zaman_baslat(uint32_t ilk_tik)
{
    SYST_CSR = 0u;
    const uint32_t pm = kilitle();
    zamanlayici_t *p = bas;
    while (p != NULL) {
        zamanlayici_t *const sonraki = p->sonraki;
        p->sonraki = NULL;
        p->kurulu = BOS;
        p = sonraki;
    }
    bas = NULL;
    son = NULL;
    tik = ilk_tik;
    birak(pm);
    SYST_RVR = ZAMAN_HCLK_HZ / ZAMAN_TIK_HZ - 1u;
    SYST_CVR = 0u;
    SHPR3 = (SHPR3 & 0x00FFFFFFu) | 0xF0000000u;
    SYST_CSR = CSR_CLKSOURCE | CSR_TICKINT | CSR_ENABLE;
}

uint32_t zaman_simdi(void)
{
    return tik;
}

void zaman_bekle(uint32_t ms)
{
    const uint32_t baslangic = tik;
    while ((uint32_t)(zaman_simdi() - baslangic) < ms) {
        __asm volatile("wfi" : : : "memory");
    }
}

int zaman_kur(zamanlayici_t *z, uint32_t ilk_ms, uint32_t periyot_ms, zaman_geri_t fn, void *baglam)
{
    if (z == NULL || fn == NULL || ilk_ms == 0u) {
        return -1;
    }
    const uint32_t pm = kilitle();
    if (z->kurulu != BOS) {
        listeden_cikar(z);
    }
    z->bitis = tik + ilk_ms;
    z->periyot = periyot_ms;
    z->fn = fn;
    z->baglam = baglam;
    z->kurulu = BEKLIYOR;
    sona_ekle(z);
    birak(pm);
    return 0;
}

void zaman_iptal(zamanlayici_t *z)
{
    if (z == NULL) {
        return;
    }
    const uint32_t pm = kilitle();
    if (z->kurulu != BOS) {
        listeden_cikar(z);
        z->kurulu = BOS;
    }
    birak(pm);
}

bool zaman_kurulu(const zamanlayici_t *z)
{
    return z != NULL && z->kurulu != BOS;
}

void SysTick_Handler(void)
{
    const uint32_t simdi = tik + 1u;
    tik = simdi;
    /* Önce bu tikte süresi dolanları işaretle: geri çağırmalar listeyi değiştirebilir. */
    for (zamanlayici_t *p = bas; p != NULL; p = p->sonraki) {
        if (p->kurulu == BEKLIYOR && (int32_t)(simdi - p->bitis) >= 0) {
            p->kurulu = TETIKLENECEK;
        }
    }
    for (;;) {
        zamanlayici_t *p = bas;
        while (p != NULL && p->kurulu != TETIKLENECEK) {
            p = p->sonraki;
        }
        if (p == NULL) {
            break;
        }
        const zaman_geri_t fn = p->fn;
        void *const baglam = p->baglam;
        if (p->periyot != 0u) {
            p->bitis += p->periyot;
            p->kurulu = BEKLIYOR;
        } else {
            listeden_cikar(p);
            p->kurulu = BOS;
        }
        fn(baglam);
    }
}
