#include "bicim.h"
#include "sim_test.h"

static void ornek(void)
{
    char b[32];
    SIM_ESIT(13, bicimle(b, sizeof b, "adc[%d]=%04x", 3, 0x1Fu));
    SIM_METIN("adc[3]=001f", b);
}

int main(void)
{
    SIM_CALISTIR(ornek);
    sim_test_bitir();
    return 0;
}
