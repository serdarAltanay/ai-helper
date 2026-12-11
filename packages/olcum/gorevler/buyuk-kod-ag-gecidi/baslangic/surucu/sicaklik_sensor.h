#ifndef SICAKLIK_SENSOR_H
#define SICAKLIK_SENSOR_H

/*
 * TMP-H sıcaklık/nem sensörü sürücüsü (I2C, adres GECIT_SENSOR_I2C_ADRES).
 *
 * Yazmaçlar:
 *   0x0F       kimlik, 0x75 okunmalı
 *   0x00-0x01  sıcaklık, int16 büyük uçlu, 1 LSB = 1/128 °C
 *   0x02-0x03  bağıl nem, uint16 büyük uçlu, 1 LSB = 1/512 %RH
 * Çevrimler sıfıra doğru kesilir; nem 100,00 %RH'de doyurulur.
 */

#include <stdint.h>

#define SENSOR_KIMLIK_YAZMACI 0x0Fu
#define SENSOR_KIMLIK 0x75u
#define SENSOR_VERI_YAZMACI 0x00u

typedef struct {
    int16_t sicaklik_c; /* 0,01 °C */
    uint16_t nem_c;     /* 0,01 %RH */
} sensor_olcum_t;

/* Kimliği doğrular. Başarıda 0; I2C hatası ya da yanlış kimlikte -1. */
int sensor_baslat(void);

/* Bir ölçüm okur. Başarıda 0, I2C hatasında -1 (*o değişmez). */
int sensor_oku(sensor_olcum_t *o);

/* Ham değer çevrimleri (testler ve kalibrasyon için de kullanılır). */
int16_t sensor_sicaklik_cevir(int16_t ham);
uint16_t sensor_nem_cevir(uint16_t ham);

#endif
