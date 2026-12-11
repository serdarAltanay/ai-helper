#include "protokol.h"

int tlv_bul(const uint8_t *yuk, size_t n, uint8_t tip, tlv_t *cikti)
{
    size_t ofs = 0u;

    while (ofs < n) {
        if (n - ofs < 2u) {
            return -2;
        }
        const uint8_t t = yuk[ofs];
        const uint8_t uz = yuk[ofs + 1u];
        if (ofs + uz > n) {
            return -2;
        }
        if (t == tip) {
            cikti->tip = t;
            cikti->uz = uz;
            cikti->deger = &yuk[ofs + 2u];
            return 0;
        }
        ofs += 2u + (size_t)uz;
    }
    return -1;
}
