#ifndef CRC16_H
#define CRC16_H

#include <stddef.h>
#include <stdint.h>

/* CRC-16/CCITT-FALSE: polinom 0x1021, başlangıç 0xFFFF, yansıtma yok, son XOR yok.
 * Parça parça hesap için önceki sonucu crc olarak ver. "123456789" → 0x29B1. */
#define CRC16_BASLANGIC 0xFFFFu
uint16_t crc16_ccitt(const uint8_t *veri, size_t n, uint16_t crc);

#endif
