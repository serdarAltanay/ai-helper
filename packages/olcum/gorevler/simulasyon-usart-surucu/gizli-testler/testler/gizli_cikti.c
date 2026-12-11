/* USART2 çıktısı (QEMU serial1 → standart çıktı) denetimi. Semihosting ile yalnız çıkış yapılır. */
#include <stdint.h>

#include "usart.h"

static int semihost(int islem, const void *arg)
{
    register int r0 __asm("r0") = islem;
    register const void *r1 __asm("r1") = arg;
    __asm volatile("bkpt 0xAB" : "+r"(r0) : "r"(r1) : "memory");
    return r0;
}

int main(void)
{
    const usart_ayar_t a = {42000000u, 115200u, PARITE_YOK, 1u};
    if (usart_baslat(USART2, &a) != 0) {
        const uint32_t blok[2] = {0x20026u, 1u};
        (void)semihost(0x20, blok);
    }
    usart_yaz(USART2, "<<U2 satir-1\n");
    usart_yaz(USART2, "sayilar: ");
    usart_sayi_yaz(USART2, 0);
    usart_bayt_yaz(USART2, ' ');
    usart_sayi_yaz(USART2, -2147483647 - 1);
    usart_bayt_yaz(USART2, ' ');
    usart_sayi_yaz(USART2, 2147483647);
    usart_yaz(USART2, " U2>>\n");
    usart_bosalt(USART2);
    const uint32_t blok[2] = {0x20026u, 0u};
    (void)semihost(0x20, blok);
    return 0;
}
