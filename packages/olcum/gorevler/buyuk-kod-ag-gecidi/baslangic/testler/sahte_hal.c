#include "testler/sahte_hal.h"

#include <string.h>

#include "hal/hal_adc.h"
#include "hal/hal_eeprom.h"
#include "hal/hal_i2c.h"
#include "hal/hal_saat.h"
#include "hal/hal_uart.h"

static uint32_t saat_;
static uint8_t yazmaclar_[256];
static bool i2c_hata_;
static uint16_t adc_[8];
static uint8_t rx_[1024];
static size_t rx_bas_, rx_son_;
static uint8_t tx_[16384];
static size_t tx_adet_;
static bool tx_hazir_;
static uint8_t eeprom_[HAL_EEPROM_BOYUT];

void sahte_sifirla(void)
{
    saat_ = 0;
    memset(yazmaclar_, 0, sizeof yazmaclar_);
    yazmaclar_[0x0F] = 0x75;
    sahte_sensor_ayarla(3200, 25600);
    i2c_hata_ = false;
    memset(adc_, 0, sizeof adc_);
    rx_bas_ = rx_son_ = 0;
    tx_adet_ = 0;
    tx_hazir_ = true;
    memset(eeprom_, 0xFF, sizeof eeprom_);
}

void sahte_saat_ayarla(uint32_t ms) { saat_ = ms; }

void sahte_sensor_ayarla(int16_t ham_sicaklik, uint16_t ham_nem)
{
    const uint16_t s = (uint16_t)ham_sicaklik;
    yazmaclar_[0] = (uint8_t)(s >> 8);
    yazmaclar_[1] = (uint8_t)s;
    yazmaclar_[2] = (uint8_t)(ham_nem >> 8);
    yazmaclar_[3] = (uint8_t)ham_nem;
}

void sahte_sensor_kimlik(uint8_t kimlik) { yazmaclar_[0x0F] = kimlik; }
void sahte_i2c_hata(bool hata) { i2c_hata_ = hata; }
void sahte_adc_ayarla(uint8_t kanal, uint16_t deger) { adc_[kanal & 7u] = deger; }

void sahte_uart_rx_ekle(const uint8_t *veri, size_t n)
{
    for (size_t i = 0; i < n && rx_son_ < sizeof rx_; ++i) {
        rx_[rx_son_++] = veri[i];
    }
}

void sahte_uart_tx_hazir(bool hazir) { tx_hazir_ = hazir; }

size_t sahte_uart_tx_al(uint8_t *cikti, size_t kapasite)
{
    const size_t n = tx_adet_ < kapasite ? tx_adet_ : kapasite;
    memcpy(cikti, tx_, n);
    tx_adet_ = 0;
    return n;
}

uint8_t *sahte_eeprom(void) { return eeprom_; }

/* ---- HAL ---- */

uint32_t hal_saat_ms(void) { return saat_; }

int hal_i2c_oku(uint8_t adres, uint8_t yazmac, uint8_t *veri, size_t n)
{
    if (i2c_hata_ || adres != 0x48u || (size_t)yazmac + n > sizeof yazmaclar_) {
        return -1;
    }
    memcpy(veri, &yazmaclar_[yazmac], n);
    return 0;
}

int hal_i2c_yaz(uint8_t adres, uint8_t yazmac, const uint8_t *veri, size_t n)
{
    if (i2c_hata_ || adres != 0x48u || (size_t)yazmac + n > sizeof yazmaclar_) {
        return -1;
    }
    memcpy(&yazmaclar_[yazmac], veri, n);
    return 0;
}

uint16_t hal_adc_oku(uint8_t kanal) { return adc_[kanal & 7u]; }

bool hal_uart_hazir(void) { return tx_hazir_ && tx_adet_ < sizeof tx_; }

void hal_uart_gonder(uint8_t bayt)
{
    if (tx_adet_ < sizeof tx_) {
        tx_[tx_adet_++] = bayt;
    }
}

bool hal_uart_al(uint8_t *bayt)
{
    if (rx_bas_ == rx_son_) {
        return false;
    }
    *bayt = rx_[rx_bas_++];
    return true;
}

int hal_eeprom_oku(uint16_t adres, void *veri, size_t n)
{
    if ((size_t)adres + n > sizeof eeprom_) {
        return -1;
    }
    memcpy(veri, &eeprom_[adres], n);
    return 0;
}

int hal_eeprom_yaz(uint16_t adres, const void *veri, size_t n)
{
    if ((size_t)adres + n > sizeof eeprom_) {
        return -1;
    }
    memcpy(&eeprom_[adres], veri, n);
    return 0;
}
