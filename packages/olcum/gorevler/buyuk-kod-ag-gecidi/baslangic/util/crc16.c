#include "util/crc16.h"

uint16_t crc16_ccitt(const uint8_t *veri, size_t n, uint16_t crc)
{
    for (size_t i = 0; i < n; ++i) {
        crc ^= (uint16_t)((uint16_t)veri[i] << 8);
        for (int b = 0; b < 8; ++b) {
            if ((crc & 0x8000u) != 0u) {
                crc = (uint16_t)((crc << 1) ^ 0x1021u);
            } else {
                crc = (uint16_t)(crc << 1);
            }
        }
    }
    return crc;
}
