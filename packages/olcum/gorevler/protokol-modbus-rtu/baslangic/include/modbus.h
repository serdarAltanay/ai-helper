/* modbus.h - Modbus RTU köle (slave) tarafı: tutma register'ları için 0x03, 0x06, 0x10. */
#ifndef MODBUS_H
#define MODBUS_H

#include <stddef.h>
#include <stdint.h>

#define MODBUS_HATA_FONKSIYON 0x01u
#define MODBUS_HATA_ADRES     0x02u
#define MODBUS_HATA_DEGER     0x03u

typedef struct {
    uint8_t adres;             /* 1..247 */
    uint16_t *registerler;     /* tutma register'ları, 0'dan başlayan adreslerle */
    uint16_t register_sayisi;
} modbus_kole_t;

/* Modbus CRC-16 (başlangıç 0xFFFF, yansıtılmış polinom 0xA001). */
uint16_t modbus_crc16(const uint8_t *veri, size_t n);

/* Gelen RTU çerçevesini (adres, fonksiyon, veri, CRC) işler. Gönderilecek yanıtı yanit'a yazar ve
 * uzunluğunu döndürür; yanıt gönderilmeyecekse 0 döndürür. */
size_t modbus_isle(modbus_kole_t *k, const uint8_t *istek, size_t n, uint8_t *yanit, size_t yanit_kapasite);

#endif
