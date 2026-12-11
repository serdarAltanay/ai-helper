/* zaman.h - 1 ms SysTick sayacı ve zaman aşımı kontrolü. Sayaç 32 bittir ve ~49,7 günde bir taşar. */
#ifndef ZAMAN_H
#define ZAMAN_H

#include <stdint.h>

void zaman_tik_isr(void);           /* SysTick kesmesi: sayacı bir artırır */
uint32_t zaman_simdi(void);         /* ms cinsinden sayaç */
void zaman_ayarla(uint32_t ms);     /* başlatma ve test için */

/* baslangic anından bu yana en az sure_ms geçtiyse 1, değilse 0 (sayaç taşmasında da doğru). */
int zaman_doldu(uint32_t baslangic, uint32_t sure_ms);

#endif
