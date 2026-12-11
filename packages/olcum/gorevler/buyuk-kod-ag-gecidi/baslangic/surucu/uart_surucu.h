#ifndef UART_SURUCU_H
#define UART_SURUCU_H

/* Yoklamalı UART sürücüsü: gönderim kuyruğu (GECIT_UART_KUYRUK_BAYT bayt) ve alım. */

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

void uart_baslat(void);

/*
 * n baytı gönderim kuyruğuna ekler. Veri kopyalanır: dönüşten sonra çağıran tamponunu değiştirebilir ya
 * da yeniden kullanabilir. Kuyrukta n bayt yer yoksa (ya da n = 0 ise) hiçbir şey eklemeden false döner.
 * Baytlar kuyruğa giriş sırasıyla gönderilir.
 */
bool uart_gonder(const uint8_t *veri, size_t n);

/* Kuyruktaki boş yer (bayt). */
size_t uart_kuyruk_bos_yer(void);

/* Verici hazır oldukça kuyruktaki baytları donanıma verir. */
void uart_isle(void);

/* Alınmış bayt varsa *bayt'a yazar ve true döner. */
bool uart_al(uint8_t *bayt);

#endif
