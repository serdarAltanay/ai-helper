#include "gpio.h"

int gpio_ayarla(gpio_regs_t *port, uint8_t pin, const gpio_ayar_t *ayar)
{
    (void)port;
    (void)pin;
    (void)ayar;
    return -1; /* TODO */
}

void gpio_yaz(gpio_regs_t *port, uint8_t pin, int deger)
{
    (void)port;
    (void)pin;
    (void)deger;
    /* TODO */
}

void gpio_maske_yaz(gpio_regs_t *port, uint16_t maske, uint16_t degerler)
{
    (void)port;
    (void)maske;
    (void)degerler;
    /* TODO */
}

int gpio_oku(const gpio_regs_t *port, uint8_t pin)
{
    (void)port;
    (void)pin;
    return 0; /* TODO */
}

void gpio_degistir(gpio_regs_t *port, uint8_t pin)
{
    (void)port;
    (void)pin;
    /* TODO */
}
