/*
 * STM32F405 (QEMU netduinoplus2) için en küçük başlangıç kodu: vektör tablosu, .data/.bss hazırlığı,
 * main çağrısı ve derleyicinin üretebileceği bellek işlevleri. C kütüphanesi yoktur.
 * Beklenmeyen bir kesme ya da hata olursa semihosting ile vektör numarası yazılır ve QEMU 3 koduyla
 * kapanır.
 */
#include <stddef.h>
#include <stdint.h>

extern uint32_t _estack;
extern uint32_t _sidata, _sdata, _edata, _sbss, _ebss;

int main(void);

void Reset_Handler(void);
void Default_Handler(void);

#define ZAYIF __attribute__((weak, alias("Default_Handler")))
void NMI_Handler(void) ZAYIF;
void HardFault_Handler(void) ZAYIF;
void MemManage_Handler(void) ZAYIF;
void BusFault_Handler(void) ZAYIF;
void UsageFault_Handler(void) ZAYIF;
void SVC_Handler(void) ZAYIF;
void DebugMon_Handler(void) ZAYIF;
void PendSV_Handler(void) ZAYIF;
void SysTick_Handler(void) ZAYIF;
void USART1_IRQHandler(void) ZAYIF;
void USART2_IRQHandler(void) ZAYIF;
void TIM2_IRQHandler(void) ZAYIF;

typedef void (*vektor_t)(void);

/* 16 çekirdek vektörü + 82 çevre birimi kesmesi */
__attribute__((section(".isr_vector"), used)) static const vektor_t vektorler[16 + 82] = {
    [0] = (vektor_t)&_estack,
    [1] = Reset_Handler,
    [2] = NMI_Handler,
    [3] = HardFault_Handler,
    [4] = MemManage_Handler,
    [5] = BusFault_Handler,
    [6] = UsageFault_Handler,
    [11] = SVC_Handler,
    [12] = DebugMon_Handler,
    [14] = PendSV_Handler,
    [15] = SysTick_Handler,
    [16 + 28] = TIM2_IRQHandler,
    [16 + 37] = USART1_IRQHandler,
    [16 + 38] = USART2_IRQHandler,
};

static int semihost(int islem, const void *arg)
{
    register int r0 __asm("r0") = islem;
    register const void *r1 __asm("r1") = arg;
    __asm volatile("bkpt 0xAB" : "+r"(r0) : "r"(r1) : "memory");
    return r0;
}

static void semihost_cikis(int kod)
{
    const uint32_t blok[2] = {0x20026u, (uint32_t)kod};
    (void)semihost(0x20, blok);
    for (;;) {
    }
}

void Default_Handler(void)
{
    uint32_t ipsr;
    char m[] = "\nbeklenmeyen kesme/hata: vektor 000\n";
    __asm volatile("mrs %0, ipsr" : "=r"(ipsr));
    m[32] = (char)('0' + (ipsr / 100u) % 10u);
    m[33] = (char)('0' + (ipsr / 10u) % 10u);
    m[34] = (char)('0' + ipsr % 10u);
    (void)semihost(0x04, m);
    semihost_cikis(3);
}

void Reset_Handler(void)
{
    uint32_t *k = &_sidata;
    for (uint32_t *h = &_sdata; h < &_edata;) {
        *h++ = *k++;
    }
    for (uint32_t *h = &_sbss; h < &_ebss;) {
        *h++ = 0u;
    }
    (void)main();
    semihost_cikis(0);
}

/* Derleyicinin yapı kopyalama/sıfırlama için çağırabileceği işlevler. */
void *memcpy(void *hedef, const void *kaynak, size_t n)
{
    uint8_t *h = (uint8_t *)hedef;
    const uint8_t *k = (const uint8_t *)kaynak;
    while (n-- > 0u) {
        *h++ = *k++;
    }
    return hedef;
}

void *memmove(void *hedef, const void *kaynak, size_t n)
{
    uint8_t *h = (uint8_t *)hedef;
    const uint8_t *k = (const uint8_t *)kaynak;
    if (h < k) {
        while (n-- > 0u) {
            *h++ = *k++;
        }
    } else {
        while (n-- > 0u) {
            h[n] = k[n];
        }
    }
    return hedef;
}

void *memset(void *hedef, int deger, size_t n)
{
    uint8_t *h = (uint8_t *)hedef;
    while (n-- > 0u) {
        *h++ = (uint8_t)deger;
    }
    return hedef;
}

int memcmp(const void *a, const void *b, size_t n)
{
    const uint8_t *x = (const uint8_t *)a;
    const uint8_t *y = (const uint8_t *)b;
    for (size_t i = 0; i < n; ++i) {
        if (x[i] != y[i]) {
            return (int)x[i] - (int)y[i];
        }
    }
    return 0;
}
