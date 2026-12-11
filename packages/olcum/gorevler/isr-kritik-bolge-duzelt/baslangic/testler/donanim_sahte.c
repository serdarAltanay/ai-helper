/* donanim_sahte.c - host testleri için PRIMASK ve bekleyen kesme modeli.
 * sahte_kesme_kritikte(isr): kesme, bir sonraki irq_kapat() anında (yani kritik bölge içindeyken) gelir
 * ve bekler; kesmeler yeniden açıldığı ilk anda bir kez çalışır. */
#include "donanim_sahte.h"

#include <stddef.h>

#include "donanim.h"

static uint32_t primask;
static void (*silahli)(void);
static void (*bekleyen)(void);
static int kesmede;
static int kesme_sayisi;

static void bekleyeni_calistir(void)
{
    if (primask == 0u && bekleyen != NULL && !kesmede) {
        void (*f)(void) = bekleyen;
        bekleyen = NULL;
        kesmede = 1;
        kesme_sayisi++;
        f();
        kesmede = 0;
    }
}

void irq_kapat(void)
{
    primask = 1u;
    if (silahli != NULL) {
        bekleyen = silahli;
        silahli = NULL;
    }
}

void irq_ac(void)
{
    primask = 0u;
    bekleyeni_calistir();
}

uint32_t irq_maske_oku(void) { return primask; }

void irq_maske_yaz(uint32_t m)
{
    primask = m & 1u;
    bekleyeni_calistir();
}

void sahte_sifirla(void)
{
    primask = 0u;
    silahli = NULL;
    bekleyen = NULL;
    kesmede = 0;
    kesme_sayisi = 0;
}

void sahte_kesme_kritikte(void (*isr)(void)) { silahli = isr; }

int sahte_kesme_sayisi(void) { return kesme_sayisi; }

int sahte_kesme_bekliyor(void) { return silahli != NULL || bekleyen != NULL; }
