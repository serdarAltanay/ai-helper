#include "gpio.h"

#include <stddef.h>

static void alan_yaz(volatile uint32_t *reg, uint32_t konum, uint32_t genislik, uint32_t deger)
{
    const uint32_t maske = ((1u << genislik) - 1u) << konum;
    uint32_t v = *reg;
    v &= ~maske;
    v |= (deger << konum) & maske;
    *reg = v;
}

int gpio_ayarla(gpio_regs_t *port, uint8_t pin, const gpio_ayar_t *ayar)
{
    if (port == NULL || ayar == NULL || pin > 15u) {
        return -1;
    }
    if ((unsigned)ayar->mod > 3u || (unsigned)ayar->cikis > 1u || ayar->hiz > 3u ||
        (unsigned)ayar->cekme > 2u || ayar->af > 15u) {
        return -1;
    }
    const uint32_t p = pin;
    if (ayar->mod == GPIO_ALTERNATIF) {
        alan_yaz(&port->AFR[p >> 3], (p & 7u) * 4u, 4u, ayar->af);
    }
    alan_yaz(&port->OTYPER, p, 1u, (uint32_t)ayar->cikis);
    alan_yaz(&port->OSPEEDR, p * 2u, 2u, ayar->hiz);
    alan_yaz(&port->PUPDR, p * 2u, 2u, (uint32_t)ayar->cekme);
    alan_yaz(&port->MODER, p * 2u, 2u, (uint32_t)ayar->mod);
    return 0;
}

void gpio_yaz(gpio_regs_t *port, uint8_t pin, int deger)
{
    port->BSRR = deger ? (1u << pin) : (1u << (pin + 16u));
}

void gpio_maske_yaz(gpio_regs_t *port, uint16_t maske, uint16_t degerler)
{
    const uint32_t kur = (uint32_t)(maske & degerler);
    const uint32_t sifirla = (uint32_t)(maske & (uint16_t)~degerler);
    port->BSRR = kur | (sifirla << 16);
}

int gpio_oku(const gpio_regs_t *port, uint8_t pin)
{
    return (int)((port->IDR >> pin) & 1u);
}

void gpio_degistir(gpio_regs_t *port, uint8_t pin)
{
    const uint32_t bit = 1u << pin;
    port->BSRR = (port->ODR & bit) ? (bit << 16) : bit;
}
