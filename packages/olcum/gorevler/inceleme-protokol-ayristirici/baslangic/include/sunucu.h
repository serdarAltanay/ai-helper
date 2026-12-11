#ifndef SUNUCU_H
#define SUNUCU_H

#include "protokol.h"

typedef void (*gonder_fn)(const uint8_t *veri, size_t n);

typedef struct {
    alici_t alici;
    cihaz_durum_t durum;
    gonder_fn gonder;
} sunucu_t;

void sunucu_baslat(sunucu_t *s, gonder_fn gonder);
/* Hattan gelen her bayt için çağrılır; tamamlanan geçerli çerçeveye yanıt gönderir
 * (yanıt komutu = istek komutu | 0x80). */
void sunucu_bayt(sunucu_t *s, uint8_t bayt);

#endif
