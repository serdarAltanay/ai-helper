#ifndef UART_REG_H
#define UART_REG_H

#include <stdint.h>

/* USART çevre birimi (basitleştirilmiş yazmaç modeli). */
typedef struct {
    volatile uint32_t SR;  /* durum, salt okunur */
    volatile uint32_t DR;  /* veri: okumak RXNE'yi, yazmak TXE'yi temizler */
    volatile uint32_t BRR; /* baud bölücü = fck / baud (tamsayı bölme); 16'dan küçük değer geçersizdir */
    volatile uint32_t CR1; /* denetim */
    volatile uint32_t ICR; /* hata bayrağı temizleme: ilgili bite 1 yazılır */
} uart_reg_t;

/* SR bitleri */
#define UART_SR_FE (1u << 1)   /* çerçeve hatası; ICR ile temizlenir, bayt yine DR'den okunur */
#define UART_SR_ORE (1u << 3)  /* alıcı taşması; ICR'nin aynı bitine 1 yazılarak temizlenir. Temizlenene
                                  kadar yeni bayt alınmaz ve RXNE bir daha kalkmaz. ORE de kesme üretir. */
#define UART_SR_RXNE (1u << 5) /* alıcıda okunmamış bayt var */
#define UART_SR_TXE (1u << 7)  /* verici veri yazmacı boş */

/* CR1 bitleri */
#define UART_CR1_RE (1u << 2)
#define UART_CR1_TE (1u << 3)
#define UART_CR1_RXNEIE (1u << 5) /* RXNE ya da ORE varken kesme üretir */
#define UART_CR1_TXEIE (1u << 7)  /* TXE = 1 olduğu sürece kesme üretir */
#define UART_CR1_UE (1u << 13)

#endif
