#ifndef SAHTE_HAL_H
#define SAHTE_HAL_H

/* Masaüstünde test için HAL benzetimi (hal/ altındaki arayüzleri gerçekler). */

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

void sahte_sifirla(void); /* saat 0, sensör 25,00 °C / %50, kimlik doğru, ADC 0, UART boş, EEPROM silinmiş */
void sahte_saat_ayarla(uint32_t ms);
void sahte_sensor_ayarla(int16_t ham_sicaklik, uint16_t ham_nem);
void sahte_sensor_kimlik(uint8_t kimlik);
void sahte_i2c_hata(bool hata);
void sahte_adc_ayarla(uint8_t kanal, uint16_t deger);
void sahte_uart_rx_ekle(const uint8_t *veri, size_t n);
void sahte_uart_tx_hazir(bool hazir);
/* Gönderilmiş baytları cikti'ya kopyalar (en çok kapasite), iç tamponu boşaltır, kopyalanan sayıyı döndürür. */
size_t sahte_uart_tx_al(uint8_t *cikti, size_t kapasite);
uint8_t *sahte_eeprom(void);

#endif
