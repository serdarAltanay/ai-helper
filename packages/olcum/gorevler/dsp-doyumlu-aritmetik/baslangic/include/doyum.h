/* doyum.h - Q15/Q31 sabit nokta ve doyumlu (saturating) tamsayı aritmetiği.
 * Q15: int16_t, değer = ham / 32768, aralık [-1, 1 - 2^-15].
 * Doyumlu işlem: sonuç türün aralığını aşarsa en yakın uca (en büyük ya da en küçük değere) sabitlenir. */
#ifndef DOYUM_H
#define DOYUM_H

#include <stdint.h>

int16_t q15_topla(int16_t a, int16_t b);
int16_t q15_cikar(int16_t a, int16_t b);
int16_t q15_carp(int16_t a, int16_t b);    /* (a*b) / 2^15, en yakına yuvarlanır (yarıda yukarı) */
int16_t q15_negatif(int16_t a);
int16_t q15_mutlak(int16_t a);
int16_t q15_bol(int16_t a, int16_t b);     /* (a * 2^15) / b, sıfıra doğru kesilir */
int16_t q31_q15(int32_t a);                /* a / 2^16, en yakına yuvarlanır (yarıda yukarı) */
int32_t doyumlu_topla32(int32_t a, int32_t b);
int32_t doyumlu_cikar32(int32_t a, int32_t b);
int32_t doyumlu_carp32(int32_t a, int32_t b);

#endif
