#ifndef GUNLUK_H
#define GUNLUK_H

/* Olay günlüğü: son GECIT_GUNLUK_KAYIT olay RAM'de tutulur (eskiler üzerine yazılır). */

#include <stddef.h>
#include <stdint.h>

typedef enum {
    GUNLUK_BASLADI = 1,
    GUNLUK_SENSOR_HATASI,
    GUNLUK_CRC_HATASI,
    GUNLUK_KOMUT,
    GUNLUK_KUYRUK_DOLU,
    GUNLUK_AYAR_VARSAYILAN
} gunluk_olay_t;

typedef struct {
    uint32_t zaman_ms;
    gunluk_olay_t olay;
    uint32_t deger;
} gunluk_kayit_t;

void gunluk_temizle(void);
void gunluk_yaz(gunluk_olay_t olay, uint32_t deger);
/* En eskiden en yeniye en çok azami kayıt kopyalar; kopyalanan sayıyı döndürür. */
size_t gunluk_oku(gunluk_kayit_t *kayitlar, size_t azami);

#endif
