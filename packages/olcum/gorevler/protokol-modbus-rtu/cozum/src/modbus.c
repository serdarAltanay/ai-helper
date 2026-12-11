#include "modbus.h"

uint16_t modbus_crc16(const uint8_t *veri, size_t n)
{
    uint16_t crc = 0xFFFFu;
    for (size_t i = 0; i < n; i++) {
        crc ^= veri[i];
        for (int b = 0; b < 8; b++) {
            if (crc & 1u) {
                crc = (uint16_t)((crc >> 1) ^ 0xA001u);
            } else {
                crc >>= 1;
            }
        }
    }
    return crc;
}

static uint16_t be16(const uint8_t *p) { return (uint16_t)(((uint16_t)p[0] << 8) | p[1]); }

static size_t crc_ekle(uint8_t *y, size_t n)
{
    uint16_t c = modbus_crc16(y, n);
    y[n] = (uint8_t)(c & 0xFFu);
    y[n + 1u] = (uint8_t)(c >> 8);
    return n + 2u;
}

static size_t istisna(uint8_t adres, uint8_t fonk, uint8_t kod, uint8_t *y)
{
    y[0] = adres;
    y[1] = (uint8_t)(fonk | 0x80u);
    y[2] = kod;
    return crc_ekle(y, 3u);
}

size_t modbus_isle(modbus_kole_t *k, const uint8_t *istek, size_t n, uint8_t *yanit, size_t yanit_kapasite)
{
    if (k == NULL || istek == NULL || yanit == NULL || n < 4u) {
        return 0;
    }
    const uint16_t crc = (uint16_t)(istek[n - 2u] | ((uint16_t)istek[n - 1u] << 8));
    if (modbus_crc16(istek, n - 2u) != crc) {
        return 0;
    }
    const uint8_t adres = istek[0];
    const int yayin = (adres == 0u);
    if (!yayin && adres != k->adres) {
        return 0;
    }
    const uint8_t fonk = istek[1];
    const size_t veri_n = n - 4u; /* adres, fonksiyon ve CRC hariç */
    const uint8_t *v = &istek[2];

    if (fonk == 0x03u) {
        if (yayin) {
            return 0;
        }
        if (veri_n != 4u) {
            return (yanit_kapasite >= 5u) ? istisna(adres, fonk, MODBUS_HATA_DEGER, yanit) : 0u;
        }
        const uint16_t bas = be16(v);
        const uint16_t adet = be16(v + 2);
        if (adet < 1u || adet > 125u) {
            return (yanit_kapasite >= 5u) ? istisna(adres, fonk, MODBUS_HATA_DEGER, yanit) : 0u;
        }
        if ((uint32_t)bas + adet > k->register_sayisi) {
            return (yanit_kapasite >= 5u) ? istisna(adres, fonk, MODBUS_HATA_ADRES, yanit) : 0u;
        }
        const size_t uzunluk = 3u + 2u * (size_t)adet + 2u;
        if (yanit_kapasite < uzunluk) {
            return 0;
        }
        yanit[0] = adres;
        yanit[1] = fonk;
        yanit[2] = (uint8_t)(2u * adet);
        for (uint16_t i = 0; i < adet; i++) {
            const uint16_t r = k->registerler[bas + i];
            yanit[3u + 2u * i] = (uint8_t)(r >> 8);
            yanit[4u + 2u * i] = (uint8_t)(r & 0xFFu);
        }
        return crc_ekle(yanit, 3u + 2u * (size_t)adet);
    }

    if (fonk == 0x06u) {
        if (veri_n != 4u) {
            return (!yayin && yanit_kapasite >= 5u) ? istisna(adres, fonk, MODBUS_HATA_DEGER, yanit) : 0u;
        }
        const uint16_t reg = be16(v);
        if (reg >= k->register_sayisi) {
            return (!yayin && yanit_kapasite >= 5u) ? istisna(adres, fonk, MODBUS_HATA_ADRES, yanit) : 0u;
        }
        if (!yayin && yanit_kapasite < 8u) {
            return 0;
        }
        k->registerler[reg] = be16(v + 2);
        if (yayin) {
            return 0;
        }
        for (size_t i = 0; i < 8u; i++) {
            yanit[i] = istek[i];
        }
        return 8u;
    }

    if (fonk == 0x10u) {
        if (veri_n < 5u) {
            return (!yayin && yanit_kapasite >= 5u) ? istisna(adres, fonk, MODBUS_HATA_DEGER, yanit) : 0u;
        }
        const uint16_t bas = be16(v);
        const uint16_t adet = be16(v + 2);
        const uint8_t bayt = v[4];
        if (adet < 1u || adet > 123u || bayt != 2u * adet || veri_n != 5u + (size_t)bayt) {
            return (!yayin && yanit_kapasite >= 5u) ? istisna(adres, fonk, MODBUS_HATA_DEGER, yanit) : 0u;
        }
        if ((uint32_t)bas + adet > k->register_sayisi) {
            return (!yayin && yanit_kapasite >= 5u) ? istisna(adres, fonk, MODBUS_HATA_ADRES, yanit) : 0u;
        }
        if (!yayin && yanit_kapasite < 8u) {
            return 0;
        }
        for (uint16_t i = 0; i < adet; i++) {
            k->registerler[bas + i] = be16(v + 5u + 2u * i);
        }
        if (yayin) {
            return 0;
        }
        for (size_t i = 0; i < 6u; i++) {
            yanit[i] = istek[i];
        }
        return crc_ekle(yanit, 6u);
    }

    if (yayin) {
        return 0;
    }
    return (yanit_kapasite >= 5u) ? istisna(adres, fonk, MODBUS_HATA_FONKSIYON, yanit) : 0u;
}
