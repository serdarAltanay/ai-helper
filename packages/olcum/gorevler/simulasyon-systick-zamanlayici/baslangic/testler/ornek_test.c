#include <stdint.h>

#include "sim_test.h"
#include "zaman.h"

static volatile uint32_t cagri;
static volatile uint32_t cagri_ani;

static void geri(void *baglam)
{
    (void)baglam;
    cagri_ani = zaman_simdi();
    cagri = cagri + 1u;
}

static void ornek(void)
{
    static zamanlayici_t z;
    zaman_baslat(0u);
    __asm volatile("cpsid i" : : : "memory");
    const uint32_t t0 = zaman_simdi();
    SIM_ESIT(0, zaman_kur(&z, 5u, 0u, geri, 0));
    __asm volatile("cpsie i" : : : "memory");
    zaman_bekle(20u);
    SIM_ESIT(1u, cagri);
    SIM_ESIT(t0 + 5u, cagri_ani);
    SIM_KONTROL(!zaman_kurulu(&z));
}

int main(void)
{
    SIM_CALISTIR(ornek);
    sim_test_bitir();
    return 0;
}
