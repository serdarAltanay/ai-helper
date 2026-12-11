#ifndef AYARLAR_H
#define AYARLAR_H

/*
 * Kalıcı ayarlar. EEPROM 0. adresten başlayan kayıt (büyük uçlu):
 *   'G' 'A' | telemetri_ms (2) | kimlik (1) | pil_bolucu_x100 (2) | CRC16 (2, ilk 7 bayt üzerinde)
 * Kayıt geçersizse (sihirli baytlar, CRC ya da telemetri_ms aralık dışı) varsayılanlar kullanılır.
 */

#include <stdint.h>

typedef struct {
    uint16_t telemetri_ms;
    uint8_t kimlik;
    uint16_t pil_bolucu_x100;
} ayarlar_t;

#define AYARLAR_KAYIT_BOYU 9u

/* EEPROM'dan yükler: kayıt geçerliyse 0, varsayılanlara dönüldüyse 1. */
int ayarlar_yukle(void);

const ayarlar_t *ayarlar_al(void);

/* Telemetri aralığını (ms) değiştirir ve EEPROM'a kaydeder. Aralık dışıysa hiçbir şeyi değiştirmeden -1. */
int ayarlar_periyot_ayarla(uint16_t ms);

#endif
