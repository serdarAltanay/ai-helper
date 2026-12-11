#include <string.h>

#include "gpio.h"
#include "test.h"

static gpio_regs_t port;

static void cikis_ayari(void)
{
    gpio_ayar_t a = {GPIO_CIKIS, GPIO_ITME_CEKME, 2, GPIO_CEKME_YOK, 0};
    memset((void *)&port, 0, sizeof port);
    TEST_ESIT(0, gpio_ayarla(&port, 5, &a));
    TEST_ESIT_HEX(0x1u << 10, port.MODER);
    TEST_ESIT_HEX(0x2u << 10, port.OSPEEDR);
}

static void pin_bir_yap(void)
{
    memset((void *)&port, 0, sizeof port);
    gpio_yaz(&port, 3, 1);
    TEST_ESIT_HEX(1u << 3, port.BSRR);
}

int main(void)
{
    TEST_CALISTIR(cikis_ayari);
    TEST_CALISTIR(pin_bir_yap);
    return TEST_SONUC();
}
