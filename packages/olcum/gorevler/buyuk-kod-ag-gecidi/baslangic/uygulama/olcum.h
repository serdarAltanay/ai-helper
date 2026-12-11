#ifndef OLCUM_H
#define OLCUM_H

/* Bir telemetri dönemindeki örneklerin toplanması. */

#include <stdbool.h>
#include <stdint.h>

typedef struct {
    int32_t sicaklik_toplam;
    uint32_t nem_toplam;
    uint32_t pil_toplam;
    uint32_t adet;
    int16_t sicaklik_min;
    int16_t sicaklik_max;
} olcum_toplayici_t;

typedef struct {
    int16_t sicaklik_ort; /* 0,01 °C */
    int16_t sicaklik_min;
    int16_t sicaklik_max;
    uint16_t nem_ort; /* 0,01 %RH */
    uint16_t pil_ort; /* mV */
    uint32_t adet;
} olcum_ozet_t;

void olcum_sifirla(olcum_toplayici_t *t);
void olcum_ekle(olcum_toplayici_t *t, int16_t sicaklik_c, uint16_t nem_c, uint16_t pil_mv);

/*
 * Ortalamalar en yakın tamsayıya yuvarlanır, tam yarımlar sıfırdan uzağa (bkz. util/sabit_nokta.h).
 * Hiç örnek yoksa *o sıfırlanır ve false döner.
 */
bool olcum_ozet(const olcum_toplayici_t *t, olcum_ozet_t *o);

#endif
