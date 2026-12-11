#ifndef KOMUT_H
#define KOMUT_H

/*
 * Gelen komutlar (çerçeve tipi) ve yanıtları. Yanıt çerçevesinin tipi komut tipi | KOMUT_YANIT_BITI'dir;
 * yanıt yükünün ilk baytı her zaman durum kodudur.
 *
 *   KOMUT_PERIYOT        yük: telemetri aralığı, uint16 büyük uçlu, ms (GECIT_TELEMETRI_MIN_MS..MAX_MS).
 *                        Kabul edilirse ayarlara kaydedilir. Yanıt: durum.
 *   KOMUT_DURUM          yük yok. Yanıt: durum | gonderilen (4) | crc_hata (2) | sensor_hata (2)  (büyük uçlu)
 *   KOMUT_SAYAC_SIFIRLA  yük yok. Durum sayaçlarını sıfırlar. Yanıt: durum.
 */

#include <stddef.h>
#include <stdint.h>

#define KOMUT_PERIYOT 0x10u
#define KOMUT_DURUM 0x11u
#define KOMUT_SAYAC_SIFIRLA 0x12u
#define KOMUT_YANIT_BITI 0x80u

#define KOMUT_TAMAM 0x00u
#define KOMUT_GECERSIZ 0x01u   /* yük uzunluğu ya da değer geçersiz */
#define KOMUT_BILINMIYOR 0x02u /* bilinmeyen komut tipi */

#define KOMUT_YANIT_AZAMI 16u

/* Komutu işler, yanıt yükünü yanit'a (en az KOMUT_YANIT_AZAMI bayt) yazar ve uzunluğunu döndürür. */
size_t komut_isle(uint8_t tip, const uint8_t *yuk, size_t n, uint8_t *yanit);

#endif
