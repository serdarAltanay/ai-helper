#ifndef ADC_KANAL_H
#define ADC_KANAL_H

#include <stdint.h>

/*
 * ADC kanalındaki gerilimi, ölçüm noktasındaki gerilime (mV) çevirir:
 *   mV = ham * 3300 * bolucu_x100 / (4095 * 100), sıfıra doğru kesilir.
 * bolucu_x100: gerilim bölücü oranının 100 katı (ör. 2,00 → 200).
 */
uint16_t adc_mv(uint8_t kanal, uint16_t bolucu_x100);

#endif
