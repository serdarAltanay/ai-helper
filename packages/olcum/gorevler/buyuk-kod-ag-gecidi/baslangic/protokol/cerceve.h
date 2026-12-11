#ifndef CERCEVE_H
#define CERCEVE_H

/*
 * Seri hat çerçevesi:
 *   SOF (0x7E) | uzunluk (yük bayt sayısı, 0..CERCEVE_AZAMI_YUK) | tip | yük ... | CRC16 (2 bayt, büyük uçlu)
 * CRC, CRC-16/CCITT-FALSE ile uzunluk, tip ve yük baytları üzerinden hesaplanır.
 */

#include <stddef.h>
#include <stdint.h>

#define CERCEVE_SOF 0x7Eu
#define CERCEVE_AZAMI_YUK 64u
#define CERCEVE_EK_BAYT 5u /* SOF + uzunluk + tip + CRC */

/*
 * Çerçeveyi modülün iç tamponunda oluşturur ve tamponun adresini döndürür; *boy çerçevenin toplam bayt
 * sayısıdır. Dönen tampon bir sonraki cerceve_olustur çağrısına kadar geçerlidir. n > CERCEVE_AZAMI_YUK
 * ise NULL döner.
 */
const uint8_t *cerceve_olustur(uint8_t tip, const uint8_t *yuk, size_t n, size_t *boy);

typedef struct {
    uint8_t durum;
    uint8_t uzunluk;
    uint8_t tip;
    uint8_t yuk[CERCEVE_AZAMI_YUK];
    uint8_t alinan;
    uint8_t crc_ust;
} cerceve_ayristirici_t;

void cerceve_ayristirici_baslat(cerceve_ayristirici_t *a);

/*
 * Bir baytı işler. 1: geçerli bir çerçeve tamamlandı (a->tip, a->uzunluk, a->yuk bir sonraki çağrıya kadar
 * geçerli); 0: devam; -1: CRC hatası ya da uzunluk CERCEVE_AZAMI_YUK'tan büyük. Her durumda bir sonraki
 * çerçeve için SOF beklenir; SOF dışındaki baytlar (çerçeve arası) yok sayılır.
 */
int cerceve_bayt_isle(cerceve_ayristirici_t *a, uint8_t bayt);

#endif
