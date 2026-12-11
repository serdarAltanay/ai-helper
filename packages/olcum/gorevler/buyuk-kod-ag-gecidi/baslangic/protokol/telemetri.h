#ifndef TELEMETRI_H
#define TELEMETRI_H

/*
 * Telemetri iletisi (çerçeve tipi TELEMETRI_TIP). Yük düzeni, hepsi büyük uçlu:
 *   kimlik (1) | sira (2) | zaman_ms (4) | sicaklik_ort (2) | sicaklik_min (2) | sicaklik_max (2) |
 *   nem_ort (2) | pil_mv (2) | ornek_sayisi (1) | bayraklar (1)                      = 19 bayt
 */

#include <stddef.h>
#include <stdint.h>

#define TELEMETRI_TIP 0x01u
#define TELEMETRI_YUK_BOYU 19u

#define TELEMETRI_BAYRAK_SENSOR_HATASI 0x01u /* dönem içinde en az bir okuma başarısız */
#define TELEMETRI_BAYRAK_ORNEK_YOK 0x02u     /* dönem içinde hiç örnek yok (ölçüm alanları 0) */

typedef struct {
    uint8_t kimlik;
    uint16_t sira;
    uint32_t zaman_ms;
    int16_t sicaklik_ort; /* 0,01 °C */
    int16_t sicaklik_min;
    int16_t sicaklik_max;
    uint16_t nem_ort; /* 0,01 %RH */
    uint16_t pil_mv;
    uint8_t ornek_sayisi;
    uint8_t bayraklar;
} telemetri_t;

/* Yükü cikti'ya yazar; TELEMETRI_YUK_BOYU ya da kapasite yetmezse 0 döndürür. */
size_t telemetri_kodla(const telemetri_t *t, uint8_t *cikti, size_t kapasite);

#endif
