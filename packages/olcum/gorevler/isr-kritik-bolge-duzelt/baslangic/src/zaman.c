#include "zaman.h"

static volatile uint32_t tik;

void zaman_tik_isr(void) { tik++; }

uint32_t zaman_simdi(void) { return tik; }

void zaman_ayarla(uint32_t ms) { tik = ms; }

int zaman_doldu(uint32_t baslangic, uint32_t sure_ms)
{
    return zaman_simdi() >= baslangic + sure_ms;
}
