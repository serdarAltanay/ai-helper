#ifndef SABIT_NOKTA_H
#define SABIT_NOKTA_H

#include <stdint.h>

/* pay / payda'yı en yakın tamsayıya yuvarlar; tam yarımlar sıfırdan uzağa (2,5 → 3; -2,5 → -3).
 * payda > 0 olmalıdır. */
int32_t bol_yuvarla(int32_t pay, int32_t payda);

/* int16 aralığına doyurur. */
int16_t doyur_i16(int32_t deger);

#endif
