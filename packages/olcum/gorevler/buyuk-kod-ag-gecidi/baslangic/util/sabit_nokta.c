#include "util/sabit_nokta.h"

int32_t bol_yuvarla(int32_t pay, int32_t payda)
{
    const int32_t yari = payda / 2;
    if (pay >= 0) {
        return (pay + yari) / payda;
    }
    return (pay - yari) / payda;
}

int16_t doyur_i16(int32_t deger)
{
    if (deger > INT16_MAX) {
        return INT16_MAX;
    }
    if (deger < INT16_MIN) {
        return INT16_MIN;
    }
    return (int16_t)deger;
}
