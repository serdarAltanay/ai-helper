#ifndef PROTOKOL_CERCEVE_H
#define PROTOKOL_CERCEVE_H

/*
 * Kablo biçimi: KOMUT | UZ | YUK[UZ] | CRC_L | CRC_H
 * CRC: CRC-16/CCITT-FALSE, KOMUT..YUK üzerinden.
 */

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#ifndef PROTOKOL_AZAMI_YUK
#define PROTOKOL_AZAMI_YUK 32
#endif

typedef struct {
    uint8_t komut;
    uint8_t uz;
    uint8_t yuk[PROTOKOL_AZAMI_YUK];
    uint16_t crc;
} cerceve_t;

/* Kitaplık derlenirken sizeof(cerceve_t). */
size_t protokol_cerceve_boyutu(void);

uint16_t protokol_crc16(const uint8_t *veri, size_t n);

/* Yükü çerçeveye koyar ve CRC'yi hesaplar; uz > PROTOKOL_AZAMI_YUK ise -1, başarıda 0. */
int protokol_cerceve_kur(cerceve_t *c, uint8_t komut, const uint8_t *yuk, size_t uz);

/* Çerçeveyi kablo biçiminde cikis'a yazar; yazılan bayt sayısı, sığmazsa 0. */
size_t protokol_kodla(const cerceve_t *c, uint8_t *cikis, size_t kapasite);

/* Kablo biçimini çözer: 0 başarı, -1 uzunluk/CRC hatası. */
int protokol_coz(const uint8_t *girdi, size_t n, cerceve_t *c);

#ifdef __cplusplus
}
#endif

#endif
