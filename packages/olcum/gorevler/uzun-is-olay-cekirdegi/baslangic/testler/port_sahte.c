#include "port_sahte.h"

#include "olaycu.h"

int port_derinlik;
unsigned long port_giris;
unsigned long port_ic_ice;
unsigned long port_dengesiz;

void port_sifirla(void)
{
    port_derinlik = 0;
    port_giris = 0;
    port_ic_ice = 0;
    port_dengesiz = 0;
}

void olaycu_port_kritik_gir(void)
{
    if (port_derinlik != 0) {
        port_ic_ice++;
    }
    port_derinlik++;
    port_giris++;
}

void olaycu_port_kritik_cik(void)
{
    if (port_derinlik == 0) {
        port_dengesiz++;
        return;
    }
    port_derinlik--;
}
