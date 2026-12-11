#include "protokol.h"

size_t yanit_kodla(uint8_t komut, const uint8_t *yuk, size_t uz, uint8_t *cikis, size_t kapasite)
{
    if ((uz > PROTOKOL_AZAMI_YUK) || (uz + 4u > kapasite)) {
        return 0u;
    }
    cikis[0] = PROTOKOL_BASLA;
    cikis[1] = (uint8_t)uz;
    cikis[2] = komut;
    for (size_t i = 0u; i < uz; i++) {
        cikis[3u + i] = yuk[i];
    }
    const uint16_t crc = crc16_ccitt(0xFFFFu, &cikis[1], uz + 2u);
    cikis[3u + uz] = (uint8_t)(crc & 0xFFu);
    cikis[4u + uz] = (uint8_t)(crc >> 8);
    return uz + 5u;
}
