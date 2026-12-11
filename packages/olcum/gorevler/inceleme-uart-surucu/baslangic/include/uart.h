#ifndef UART_H
#define UART_H

/*
 * Kesme tabanlı UART sürücüsü (tek çekirdekli Cortex-M).
 *
 * Alım: uart_kesme() alınan baytı rx kuyruğuna koyar; kuyruk doluysa bayt atılır ve rx_kayip
 * bir artırılır. Çerçeve hatalı baytlar da kuyruğa alınır (üst katman CRC ile eler). Alıcı taşması
 * (ORE) olursa sürücü bayrağı temizler ve alıma devam eder.
 * Gönderim: uart_yaz() baytları tx kuyruğuna koyup TXE kesmesini açar; kesme kuyruk boşalınca
 * TXE kesmesini kapatır.
 *
 * Kuyruk indisleri serbest sayan uint16_t sayaçlardır (dolu = bas - kuyruk == BOYUT). Her indisi
 * yalnızca bir taraf yazar; 16 bitlik okuma/yazma hedefte bölünmezdir.
 */

#include <stddef.h>
#include <stdint.h>

#include "uart_reg.h"

#define UART_RX_BOYUT 64u /* 2'nin kuvveti */
#define UART_TX_BOYUT 64u /* 2'nin kuvveti */

typedef struct {
    uart_reg_t *reg;
    volatile uint8_t rx[UART_RX_BOYUT];
    volatile uint8_t tx[UART_TX_BOYUT];
    uint16_t rx_bas;             /* kesme yazar */
    volatile uint16_t rx_kuyruk; /* ana döngü yazar */
    volatile uint16_t tx_bas;    /* ana döngü yazar */
    volatile uint16_t tx_kuyruk; /* kesme yazar */
    volatile uint32_t rx_kayip;  /* kuyruk doluyken atılan bayt sayısı */
} uart_t;

/* Yapıyı sıfırlar, BRR = fck / baud ayarlar, alıcı/verici ve alım kesmesini açar.
 * baud == 0 ya da bölücü 16'dan küçükse donanıma dokunmadan -1, başarıda 0 döner. */
int uart_baslat(uart_t *u, uart_reg_t *reg, uint32_t fck, uint32_t baud);

/* Sıradaki baytı (0..255) döner; kuyruk boşsa -1. */
int uart_getc(uart_t *u);

/* En fazla azami bayt kopyalar; kopyalanan sayıyı döner. */
size_t uart_oku(uart_t *u, uint8_t *hedef, size_t azami);

/* Kuyruğa sığan kadar baytı ekler (bloklamaz); eklenen sayıyı döner. */
size_t uart_yaz(uart_t *u, const uint8_t *veri, size_t n);

/* USART IRQ işleyicisinden çağrılır. */
void uart_kesme(uart_t *u);

#endif
