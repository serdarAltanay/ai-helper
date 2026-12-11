#include "uygulama/olcum.h"

#include "util/sabit_nokta.h"

void olcum_sifirla(olcum_toplayici_t *t)
{
    t->sicaklik_toplam = 0;
    t->nem_toplam = 0;
    t->pil_toplam = 0;
    t->adet = 0;
    t->sicaklik_min = INT16_MAX;
    t->sicaklik_max = INT16_MIN;
}

void olcum_ekle(olcum_toplayici_t *t, int16_t sicaklik_c, uint16_t nem_c, uint16_t pil_mv)
{
    t->sicaklik_toplam += sicaklik_c;
    t->nem_toplam += nem_c;
    t->pil_toplam += pil_mv;
    t->adet++;
    if (sicaklik_c < t->sicaklik_min) {
        t->sicaklik_min = sicaklik_c;
    }
    if (sicaklik_c > t->sicaklik_max) {
        t->sicaklik_max = sicaklik_c;
    }
}

bool olcum_ozet(const olcum_toplayici_t *t, olcum_ozet_t *o)
{
    if (t->adet == 0u) {
        o->sicaklik_ort = 0;
        o->sicaklik_min = 0;
        o->sicaklik_max = 0;
        o->nem_ort = 0;
        o->pil_ort = 0;
        o->adet = 0;
        return false;
    }
    const uint32_t yari = t->adet / 2u;
    /* İşaretli toplam işaretsiz adede bölünürse eksi değerler bozulur; yuvarlama da sıfırdan uzağa olmalı. */
    o->sicaklik_ort = doyur_i16(bol_yuvarla(t->sicaklik_toplam, (int32_t)t->adet));
    o->sicaklik_min = t->sicaklik_min;
    o->sicaklik_max = t->sicaklik_max;
    o->nem_ort = (uint16_t)((t->nem_toplam + yari) / t->adet);
    o->pil_ort = (uint16_t)((t->pil_toplam + yari) / t->adet);
    o->adet = t->adet;
    return true;
}
