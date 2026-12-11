#include "surucu/sicaklik_sensor.h"

#include "config/gecit_ayar.h"
#include "hal/hal_i2c.h"
#include "util/bayt_sirasi.h"

int16_t sensor_sicaklik_cevir(int16_t ham)
{
    /* 1/128 °C → 0,01 °C: ham * 100 / 128 = ham * 25 / 32 */
    return (int16_t)(((int32_t)ham * 25) / 32);
}

uint16_t sensor_nem_cevir(uint16_t ham)
{
    /* 1/512 %RH → 0,01 %RH: ham * 100 / 512 = ham * 25 / 128 */
    const uint32_t c = ((uint32_t)ham * 25u) / 128u;
    return (uint16_t)(c > 10000u ? 10000u : c);
}

int sensor_baslat(void)
{
    uint8_t kimlik = 0;
    if (hal_i2c_oku(GECIT_SENSOR_I2C_ADRES, SENSOR_KIMLIK_YAZMACI, &kimlik, 1) != 0) {
        return -1;
    }
    return kimlik == SENSOR_KIMLIK ? 0 : -1;
}

int sensor_oku(sensor_olcum_t *o)
{
    uint8_t ham[4];
    if (hal_i2c_oku(GECIT_SENSOR_I2C_ADRES, SENSOR_VERI_YAZMACI, ham, sizeof ham) != 0) {
        return -1;
    }
    o->sicaklik_c = sensor_sicaklik_cevir((int16_t)be16_oku(&ham[0]));
    o->nem_c = sensor_nem_cevir(be16_oku(&ham[2]));
    return 0;
}
