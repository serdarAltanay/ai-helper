#ifndef USART_H
#define USART_H

/*
 * STM32F405 USART sürücüsü (yoklamalı gönderim).
 *
 * Yazmaçlar (başvuru kılavuzu, USART bölümü):
 *   SR   +0x00  TXE (bit 7): veri yazmacı boş; TC (bit 6): gönderim tamamlandı; RXNE (bit 5)
 *   DR   +0x04  veri
 *   BRR  +0x08  DIV_Mantissa [15:4], DIV_Fraction [3:0]
 *   CR1  +0x0C  UE (13) çevre birimi açık, M (12) 9 bit kelime, PCE (10) parite açık,
 *               PS (9) parite seçimi (1 = tek), TE (3) verici, RE (2) alıcı
 *   CR2  +0x10  STOP [13:12]: 00 = 1 durdurma biti, 10 = 2 durdurma biti
 *   CR3  +0x14
 * 16x aşırı örneklemede USARTDIV = pclk / (16 * baud). DIV_Fraction, USARTDIV'nin kesir kısmının
 * 16 katının en yakın tamsayıya yuvarlanmışıdır (tam yarım yukarı); 16'ya yuvarlanırsa mantise 1
 * eklenir ve kesir 0 olur. Geçerli mantis aralığı 1..4095.
 *
 * Saatler (RCC, 0x40023800): APB1ENR (+0x40) bit 17 = USART2EN; APB2ENR (+0x44) bit 4 = USART1EN.
 */

#include <stdint.h>

typedef struct {
    volatile uint32_t SR;
    volatile uint32_t DR;
    volatile uint32_t BRR;
    volatile uint32_t CR1;
    volatile uint32_t CR2;
    volatile uint32_t CR3;
    volatile uint32_t GTPR;
} usart_t;

#define USART1 ((usart_t *)0x40011000u)
#define USART2 ((usart_t *)0x40004400u)
#define RCC_APB1ENR (*(volatile uint32_t *)0x40023840u)
#define RCC_APB2ENR (*(volatile uint32_t *)0x40023844u)

typedef enum { PARITE_YOK = 0, PARITE_CIFT, PARITE_TEK } parite_t;

typedef struct {
    uint32_t pclk;     /* çevre birimi saat frekansı, Hz */
    uint32_t baud;
    parite_t parite;   /* parite varsa kelime 9 bit olur (8 veri + parite) */
    uint8_t durdurma;  /* 1 ya da 2 */
} usart_ayar_t;

/*
 * Yalnız USART1 ve USART2 desteklenir. Saatini açar (RCC'deki diğer bitlere dokunmaz), çevre birimini
 * kapatır, BRR/CR2/CR3'ü ayarlar, sonra CR1'i yazar: UE, TE, RE ve paritedeyse M, PCE (tek paritede PS).
 * CR3 sıfırlanır. Geçersiz ayarda (bilinmeyen birim, baud 0, mantis 1..4095 dışında, durdurma 1/2
 * dışında, bilinmeyen parite) hiçbir yazmaca dokunmadan -1, başarıda 0 döner.
 */
int usart_baslat(usart_t *u, const usart_ayar_t *ayar);

/* TXE'yi bekleyip bir bayt gönderir. */
void usart_bayt_yaz(usart_t *u, uint8_t b);

/* NUL ile biten metni gönderir; her '\n' önüne '\r' ekler ("\r\n" gönderir). */
void usart_yaz(usart_t *u, const char *s);

/* İşaretli onluk sayı gönderir (INT32_MIN dahil). */
void usart_sayi_yaz(usart_t *u, int32_t n);

/* TC kalkana kadar bekler (son bayt hattan çıktı). */
void usart_bosalt(usart_t *u);

#endif
