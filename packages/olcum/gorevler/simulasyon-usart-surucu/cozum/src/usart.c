#include "usart.h"

#include <stdbool.h>

#define SR_TXE (1u << 7)
#define SR_TC (1u << 6)
#define CR1_UE (1u << 13)
#define CR1_M (1u << 12)
#define CR1_PCE (1u << 10)
#define CR1_PS (1u << 9)
#define CR1_TE (1u << 3)
#define CR1_RE (1u << 2)
#define CR2_STOP_2 (2u << 12)
#define APB1_USART2EN (1u << 17)
#define APB2_USART1EN (1u << 4)

/* BRR = mantis << 4 | kesir; 0: geçersiz */
static uint32_t brr_hesapla(uint32_t pclk, uint32_t baud)
{
    /* USARTDIV * 16 = pclk / baud, en yakına yuvarlanmış (yalnız 32 bit bölme) */
    if (baud == 0u) {
        return 0u;
    }
    uint32_t on_alti_kat = pclk / baud;
    const uint32_t kalan = pclk % baud;
    if (kalan >= baud - kalan) {
        on_alti_kat++;
    }
    const uint32_t mantis = on_alti_kat >> 4;
    const uint32_t kesir = on_alti_kat & 0xFu;
    if (mantis < 1u || mantis > 4095u) {
        return 0u;
    }
    return (mantis << 4) | kesir;
}

int usart_baslat(usart_t *u, const usart_ayar_t *ayar)
{
    const bool bir = (u == USART1);
    const bool iki = (u == USART2);
    if ((!bir && !iki) || ayar == 0) {
        return -1;
    }
    if (ayar->durdurma != 1u && ayar->durdurma != 2u) {
        return -1;
    }
    if (ayar->parite != PARITE_YOK && ayar->parite != PARITE_CIFT && ayar->parite != PARITE_TEK) {
        return -1;
    }
    const uint32_t brr = brr_hesapla(ayar->pclk, ayar->baud);
    if (brr == 0u) {
        return -1;
    }

    if (bir) {
        RCC_APB2ENR |= APB2_USART1EN;
    } else {
        RCC_APB1ENR |= APB1_USART2EN;
    }
    (void)RCC_APB1ENR; /* saat açıldıktan sonra kısa gecikme */

    u->CR1 = 0u;
    u->BRR = brr;
    u->CR2 = (ayar->durdurma == 2u) ? CR2_STOP_2 : 0u;
    u->CR3 = 0u;

    uint32_t cr1 = CR1_UE | CR1_TE | CR1_RE;
    if (ayar->parite != PARITE_YOK) {
        cr1 |= CR1_M | CR1_PCE;
        if (ayar->parite == PARITE_TEK) {
            cr1 |= CR1_PS;
        }
    }
    u->CR1 = cr1;
    return 0;
}

void usart_bayt_yaz(usart_t *u, uint8_t b)
{
    while ((u->SR & SR_TXE) == 0u) {
    }
    u->DR = b;
}

void usart_yaz(usart_t *u, const char *s)
{
    while (*s != '\0') {
        if (*s == '\n') {
            usart_bayt_yaz(u, '\r');
        }
        usart_bayt_yaz(u, (uint8_t)*s);
        ++s;
    }
}

void usart_sayi_yaz(usart_t *u, int32_t n)
{
    char ters[11];
    int k = 0;
    uint32_t m = (n < 0) ? 0u - (uint32_t)n : (uint32_t)n;
    do {
        ters[k++] = (char)('0' + (m % 10u));
        m /= 10u;
    } while (m != 0u);
    if (n < 0) {
        usart_bayt_yaz(u, '-');
    }
    while (k > 0) {
        usart_bayt_yaz(u, (uint8_t)ters[--k]);
    }
}

void usart_bosalt(usart_t *u)
{
    while ((u->SR & SR_TC) == 0u) {
    }
}
