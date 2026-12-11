#ifndef HAL_I2C_H
#define HAL_I2C_H

#include <stddef.h>
#include <stdint.h>

/* 7 bit adresli cihazın yazmac'ından başlayarak n bayt okur/yazar. Başarıda 0, hatada -1. */
int hal_i2c_oku(uint8_t adres, uint8_t yazmac, uint8_t *veri, size_t n);
int hal_i2c_yaz(uint8_t adres, uint8_t yazmac, const uint8_t *veri, size_t n);

#endif
