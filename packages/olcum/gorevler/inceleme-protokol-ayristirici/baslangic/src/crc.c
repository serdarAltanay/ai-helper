#include "protokol.h"

uint16_t crc16_ccitt(uint16_t crc, const uint8_t *veri, size_t n)
{
    for (size_t i = 0u; i < n; i++) {
        crc ^= (uint16_t)((uint16_t)veri[i] << 8);
        for (int b = 0; b < 8; b++) {
            if ((crc & 0x8000u) != 0u) {
                crc = (uint16_t)((crc << 1) ^ 0x1021u);
            } else {
                crc = (uint16_t)(crc << 1);
            }
        }
    }
    return crc;
}
