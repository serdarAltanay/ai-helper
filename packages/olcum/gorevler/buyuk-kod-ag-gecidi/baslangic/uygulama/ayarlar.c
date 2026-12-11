#include "uygulama/ayarlar.h"

#include "config/gecit_ayar.h"
#include "hal/hal_eeprom.h"
#include "util/bayt_sirasi.h"
#include "util/crc16.h"

static ayarlar_t ayarlar_;

static void varsayilanlar(void)
{
    ayarlar_.telemetri_ms = GECIT_VARSAYILAN_TELEMETRI_MS;
    ayarlar_.kimlik = GECIT_VARSAYILAN_KIMLIK;
    ayarlar_.pil_bolucu_x100 = GECIT_VARSAYILAN_PIL_BOLUCU_X100;
}

static int periyot_gecerli(uint32_t ms) { return ms >= GECIT_TELEMETRI_MIN_MS && ms <= GECIT_TELEMETRI_MAX_MS; }

static void kaydet(void)
{
    uint8_t k[AYARLAR_KAYIT_BOYU];
    k[0] = 'G';
    k[1] = 'A';
    be16_yaz(&k[2], ayarlar_.telemetri_ms);
    k[4] = ayarlar_.kimlik;
    be16_yaz(&k[5], ayarlar_.pil_bolucu_x100);
    be16_yaz(&k[7], crc16_ccitt(k, 7u, CRC16_BASLANGIC));
    (void)hal_eeprom_yaz(0u, k, sizeof k);
}

int ayarlar_yukle(void)
{
    uint8_t k[AYARLAR_KAYIT_BOYU];
    if (hal_eeprom_oku(0u, k, sizeof k) != 0 || k[0] != 'G' || k[1] != 'A' ||
        be16_oku(&k[7]) != crc16_ccitt(k, 7u, CRC16_BASLANGIC) || !periyot_gecerli(be16_oku(&k[2]))) {
        varsayilanlar();
        return 1;
    }
    ayarlar_.telemetri_ms = be16_oku(&k[2]);
    ayarlar_.kimlik = k[4];
    ayarlar_.pil_bolucu_x100 = be16_oku(&k[5]);
    return 0;
}

const ayarlar_t *ayarlar_al(void) { return &ayarlar_; }

int ayarlar_periyot_ayarla(uint16_t ms)
{
    if (!periyot_gecerli(ms)) {
        return -1;
    }
    ayarlar_.telemetri_ms = ms;
    kaydet();
    return 0;
}
