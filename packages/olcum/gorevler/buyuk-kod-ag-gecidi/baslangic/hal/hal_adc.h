#ifndef HAL_ADC_H
#define HAL_ADC_H

#include <stdint.h>

/* 12 bit ADC (0..4095, 3300 mV tam ölçek) kanalını okur. */
uint16_t hal_adc_oku(uint8_t kanal);

#endif
