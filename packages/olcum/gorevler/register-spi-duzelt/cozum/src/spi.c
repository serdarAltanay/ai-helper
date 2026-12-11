#include "spi.h"

int spi_bolucu_sec(uint32_t pclk_hz, uint32_t azami_hz)
{
    if (pclk_hz == 0u || azami_hz == 0u) {
        return -1;
    }
    int br = 0;
    while (br < 7 && (pclk_hz >> (br + 1)) > azami_hz) {
        br++;
    }
    if ((pclk_hz >> (br + 1)) > azami_hz) {
        return -1;
    }
    return br;
}

static int bekle(spi_regs_t *spi, uint32_t bayrak)
{
    uint32_t kalan = SPI_ZAMAN_ASIMI;
    while ((spi->SR & bayrak) == 0u) {
        if (--kalan == 0u) {
            return -2;
        }
    }
    return 0;
}

int spi_baslat(spi_regs_t *spi, const spi_ayar_t *ayar)
{
    if (spi == NULL || ayar == NULL || ayar->mod > 3u) {
        return -1;
    }
    int br = spi_bolucu_sec(ayar->pclk_hz, ayar->azami_hz);
    if (br < 0) {
        return -1;
    }

    /* Ayar değişirken çevre birimi kapalı olmalı. */
    spi->CR1 &= ~SPI_CR1_SPE;

    uint32_t cr1 = spi->CR1;
    cr1 &= ~(SPI_CR1_CPHA | SPI_CR1_CPOL | SPI_CR1_LSBFIRST | SPI_CR1_SSM | SPI_CR1_SSI | SPI_CR1_DFF);
    cr1 &= ~SPI_CR1_BR_MASKE;
    cr1 |= SPI_CR1_MSTR | ((uint32_t)br << SPI_CR1_BR_KONUM);
    if (ayar->mod & 1u) {
        cr1 |= SPI_CR1_CPHA;
    }
    if (ayar->mod & 2u) {
        cr1 |= SPI_CR1_CPOL;
    }
    if (ayar->lsb_once) {
        cr1 |= SPI_CR1_LSBFIRST;
    }
    if (ayar->yazilim_nss) {
        cr1 |= SPI_CR1_SSM | SPI_CR1_SSI;
        spi->CR2 &= ~SPI_CR2_SSOE;
    } else {
        spi->CR2 |= SPI_CR2_SSOE;
    }
    spi->CR1 = cr1;
    spi->CR1 |= SPI_CR1_SPE;
    return 0;
}

int spi_aktar(spi_regs_t *spi, const uint8_t *tx, uint8_t *rx, size_t n)
{
    for (size_t i = 0; i < n; i++) {
        if (bekle(spi, SPI_SR_TXE) != 0) {
            return -2;
        }
        spi->DR = tx ? tx[i] : 0xFFu;
        if (bekle(spi, SPI_SR_RXNE) != 0) {
            return -2;
        }
        uint8_t gelen = (uint8_t)spi->DR;
        if (rx) {
            rx[i] = gelen;
        }
    }
    return 0;
}
