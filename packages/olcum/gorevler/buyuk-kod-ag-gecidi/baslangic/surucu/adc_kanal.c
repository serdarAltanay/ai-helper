#include "surucu/adc_kanal.h"

#include "hal/hal_adc.h"

uint16_t adc_mv(uint8_t kanal, uint16_t bolucu_x100)
{
    const uint64_t ham = hal_adc_oku(kanal);
    const uint64_t mv = ham * 3300u * bolucu_x100 / (4095u * 100u);
    return (uint16_t)(mv > 0xFFFFu ? 0xFFFFu : mv);
}
