#include "kritik.h"

#include "donanim.h"

static volatile uint32_t derinlik;

void kritik_gir(void)
{
    irq_kapat();
    derinlik++;
}

void kritik_cik(void)
{
    if (derinlik == 0u) {
        return;
    }
    derinlik--;
    if (derinlik == 0u) {
        irq_ac();
    }
}
