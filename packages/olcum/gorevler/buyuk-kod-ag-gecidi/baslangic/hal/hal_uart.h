#ifndef HAL_UART_H
#define HAL_UART_H

#include <stdbool.h>
#include <stdint.h>

/* Verici yeni bir bayt kabul edebilir mi? */
bool hal_uart_hazir(void);
/* Bir bayt gönderir (yalnız hal_uart_hazir() true iken çağrılır). */
void hal_uart_gonder(uint8_t bayt);
/* Alınmış bayt varsa *bayt'a yazar ve true döner. */
bool hal_uart_al(uint8_t *bayt);

#endif
