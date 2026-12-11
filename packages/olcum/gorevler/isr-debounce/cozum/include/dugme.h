/* dugme.h - 1 ms tik kesmesinden çağrılan düğme sıçrama önleyici (debounce). */
#ifndef DUGME_H
#define DUGME_H

#include <stdint.h>

typedef enum {
    DUGME_OLAY_YOK = 0,
    DUGME_BASILDI,
    DUGME_BIRAKILDI,
    DUGME_UZUN_BASMA
} dugme_olay_t;

typedef struct {
    uint16_t kararlilik;
    uint16_t uzun;
    uint16_t sayac;      /* kararlı durumdan farklı ardışık örnek sayısı */
    uint16_t basili_sure;
    uint8_t kararli;     /* 1: basılı */
    uint8_t uzun_verildi;
} dugme_t;

void dugme_baslat(dugme_t *d, uint16_t kararlilik_ms, uint16_t uzun_basma_ms);
dugme_olay_t dugme_tik(dugme_t *d, int ham);
int dugme_basili(const dugme_t *d);

#endif
