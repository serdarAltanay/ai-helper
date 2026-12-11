#include <stdint.h>

#include "sim_test.h"
#include "usart.h"

static void ornek(void)
{
    const usart_ayar_t a = {42000000u, 115200u, PARITE_YOK, 1u};
    SIM_ESIT(0, usart_baslat(USART2, &a));
    SIM_ESIT(0x16Du, USART2->BRR); /* 42 MHz / (16 * 115200) = 22,786 → 22 + 13/16 */
    SIM_ESIT(0x200Cu, USART2->CR1);
    usart_yaz(USART2, "merhaba\n");
    usart_bosalt(USART2);
}

int main(void)
{
    SIM_CALISTIR(ornek);
    sim_test_bitir();
    return 0;
}
