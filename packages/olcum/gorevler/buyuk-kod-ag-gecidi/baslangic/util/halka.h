#ifndef HALKA_H
#define HALKA_H

/* Bayt halka tamponu (tek üretici, tek tüketici; kesme güvenliği çağırana aittir). */

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct {
    uint8_t *tampon;
    size_t kapasite;
    size_t bas;  /* okunacak ilk bayt */
    size_t adet; /* içerideki bayt sayısı */
} halka_t;

void halka_baslat(halka_t *h, uint8_t *tampon, size_t kapasite);
size_t halka_adet(const halka_t *h);
size_t halka_bos_yer(const halka_t *h);
/* n baytın hepsini yazar ve true döner; yer yetmezse hiçbirini yazmaz ve false döner. */
bool halka_yaz(halka_t *h, const uint8_t *veri, size_t n);
/* Bir bayt okur; boşsa false. */
bool halka_oku(halka_t *h, uint8_t *bayt);
void halka_bosalt(halka_t *h);

#endif
