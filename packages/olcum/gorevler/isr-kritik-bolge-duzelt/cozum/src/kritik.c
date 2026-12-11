#include "kritik.h"

#include "donanim.h"

static volatile uint32_t derinlik;
static uint32_t onceki_maske;

void kritik_gir(void)
{
    const uint32_t m = irq_maske_oku();
    irq_kapat();
    if (derinlik == 0u) {
        onceki_maske = m;
    }
    derinlik++;
}

void kritik_cik(void)
{
    if (derinlik == 0u) {
        return;
    }
    derinlik--;
    if (derinlik == 0u) {
        irq_maske_yaz(onceki_maske);
    }
}
