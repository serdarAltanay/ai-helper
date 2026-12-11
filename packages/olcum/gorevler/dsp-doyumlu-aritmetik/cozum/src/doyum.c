#include "doyum.h"

static int16_t doy16(int64_t v)
{
    if (v > INT16_MAX) {
        return INT16_MAX;
    }
    if (v < INT16_MIN) {
        return INT16_MIN;
    }
    return (int16_t)v;
}

static int32_t doy32(int64_t v)
{
    if (v > INT32_MAX) {
        return INT32_MAX;
    }
    if (v < INT32_MIN) {
        return INT32_MIN;
    }
    return (int32_t)v;
}

int16_t q15_topla(int16_t a, int16_t b) { return doy16((int32_t)a + b); }
int16_t q15_cikar(int16_t a, int16_t b) { return doy16((int32_t)a - b); }

int16_t q15_carp(int16_t a, int16_t b)
{
    const int32_t p = (int32_t)a * b;
    return doy16(((int64_t)p + 0x4000) >> 15);
}

int16_t q15_negatif(int16_t a) { return doy16(-(int32_t)a); }
int16_t q15_mutlak(int16_t a) { return doy16(a < 0 ? -(int32_t)a : a); }

int16_t q15_bol(int16_t a, int16_t b)
{
    if (b == 0) {
        return (a > 0) ? INT16_MAX : ((a < 0) ? INT16_MIN : 0);
    }
    return doy16(((int64_t)a * 32768) / b);
}

int16_t q31_q15(int32_t a) { return doy16(((int64_t)a + 0x8000) >> 16); }

int32_t doyumlu_topla32(int32_t a, int32_t b) { return doy32((int64_t)a + b); }
int32_t doyumlu_cikar32(int32_t a, int32_t b) { return doy32((int64_t)a - b); }
int32_t doyumlu_carp32(int32_t a, int32_t b) { return doy32((int64_t)a * b); }
