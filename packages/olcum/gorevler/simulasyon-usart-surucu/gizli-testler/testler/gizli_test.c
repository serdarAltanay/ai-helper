#include <stdint.h>

#include "sim_test.h"
#include "usart.h"

static uint32_t brr_icin(uint32_t pclk, uint32_t baud)
{
    const usart_ayar_t a = {pclk, baud, PARITE_YOK, 1u};
    USART2->BRR = 0xA5A5u;
    if (usart_baslat(USART2, &a) != 0) {
        return 0xFFFFFFFFu;
    }
    return USART2->BRR;
}

static void brr_degerleri(void)
{
    SIM_ESIT(0x16D, brr_icin(42000000u, 115200u));
    SIM_ESIT(0x1117, brr_icin(42000000u, 9600u));
    SIM_ESIT(0x5B, brr_icin(84000000u, 921600u));
    SIM_ESIT(0x683, brr_icin(16000000u, 9600u));
    SIM_ESIT(0x15, brr_icin(42000000u, 2000000u));
    SIM_ESIT(0x45, brr_icin(8000000u, 115200u));
    SIM_ESIT(0x1560, brr_icin(16000000u, 2924u)); /* kesir 15,96 → 16: mantise aktarılır */
    SIM_ESIT(0xFFF3, brr_icin(84000000u, 1282u));  /* mantis 4095 (sınır) */
}

static void gecersiz_ayarlar(void)
{
    static const usart_ayar_t kotu[] = {
        {42000000u, 0u, PARITE_YOK, 1u},       /* baud 0 */
        {84000000u, 1200u, PARITE_YOK, 1u},    /* mantis 4375 */
        {42000000u, 3000000u, PARITE_YOK, 1u}, /* mantis 0 */
        {42000000u, 115200u, PARITE_YOK, 3u},  /* durdurma */
        {42000000u, 115200u, PARITE_YOK, 0u},
        {42000000u, 115200u, (parite_t)7, 1u}, /* parite */
    };
    for (unsigned i = 0; i < sizeof kotu / sizeof kotu[0]; ++i) {
        USART2->BRR = 0x1234u;
        USART2->CR1 = 0x2008u;
        SIM_ESIT((uint32_t)-1, (uint32_t)usart_baslat(USART2, &kotu[i]));
        SIM_ESIT(0x1234u, USART2->BRR);
        SIM_ESIT(0x2008u, USART2->CR1);
    }
    const usart_ayar_t iyi = {42000000u, 115200u, PARITE_YOK, 1u};
    SIM_ESIT((uint32_t)-1, (uint32_t)usart_baslat((usart_t *)0x40004800u, &iyi)); /* USART3 desteklenmez */
}

static void cerceve_bicimi(void)
{
    usart_ayar_t a = {42000000u, 115200u, PARITE_YOK, 1u};
    USART2->CR2 = 0xFFFFu;
    USART2->CR3 = 0x7u;
    SIM_ESIT(0, usart_baslat(USART2, &a));
    SIM_ESIT(0x200Cu, USART2->CR1);
    SIM_ESIT(0u, USART2->CR2 & 0x3000u);
    SIM_ESIT(0u, USART2->CR3);
    a.parite = PARITE_CIFT;
    a.durdurma = 2u;
    SIM_ESIT(0, usart_baslat(USART2, &a));
    SIM_ESIT(0x340Cu, USART2->CR1);
    SIM_ESIT(0x2000u, USART2->CR2 & 0x3000u);
    a.parite = PARITE_TEK;
    a.durdurma = 1u;
    SIM_ESIT(0, usart_baslat(USART2, &a));
    SIM_ESIT(0x360Cu, USART2->CR1);
    SIM_ESIT(0u, USART2->CR2 & 0x3000u);
}

static void saat_acma(void)
{
    const usart_ayar_t a = {84000000u, 115200u, PARITE_YOK, 1u};
    RCC_APB1ENR = 0x00000001u;
    RCC_APB2ENR = 0x00004000u;
    SIM_ESIT(0, usart_baslat(USART2, &a));
    SIM_ESIT(0x00020001u, RCC_APB1ENR);
    SIM_ESIT(0x00004000u, RCC_APB2ENR);
    SIM_ESIT(0, usart_baslat(USART1, &a));
    SIM_ESIT(0x00004010u, RCC_APB2ENR);
    SIM_ESIT(0x2D9u, USART1->BRR);
}

static void gonderim_bayraklari(void)
{
    const usart_ayar_t a = {42000000u, 115200u, PARITE_YOK, 1u};
    SIM_ESIT(0, usart_baslat(USART2, &a));
    usart_yaz(USART2, "[test] ");
    usart_bosalt(USART2);
    SIM_KONTROL((USART2->SR & (1u << 6)) != 0u);
    SIM_KONTROL((USART2->SR & (1u << 7)) != 0u);
}

int main(void)
{
    SIM_CALISTIR(brr_degerleri);
    SIM_CALISTIR(gecersiz_ayarlar);
    SIM_CALISTIR(cerceve_bicimi);
    SIM_CALISTIR(saat_acma);
    SIM_CALISTIR(gonderim_bayraklari);
    sim_test_bitir();
    return 0;
}
