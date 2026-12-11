#ifndef HAL_EEPROM_H
#define HAL_EEPROM_H

#include <stddef.h>
#include <stdint.h>

#define HAL_EEPROM_BOYUT 256u

/* Başarıda 0, adres aralığı dışında -1. Silinmiş EEPROM 0xFF okunur. */
int hal_eeprom_oku(uint16_t adres, void *veri, size_t n);
int hal_eeprom_yaz(uint16_t adres, const void *veri, size_t n);

#endif
