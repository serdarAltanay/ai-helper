#include <string.h>

#include "spi.h"
#include "test.h"

static spi_regs_t spi;

static void mod0_yazilim_nss(void)
{
    spi_ayar_t a = {16000000u, 1000000u, 0, 0, 1};
    memset((void *)&spi, 0, sizeof spi);
    TEST_ESIT(0, spi_baslat(&spi, &a));
    TEST_KONTROL(spi.CR1 & SPI_CR1_MSTR);
    TEST_KONTROL(spi.CR1 & SPI_CR1_SPE);
    TEST_KONTROL(spi.CR1 & SPI_CR1_SSM);
}

static void geri_dongu(void)
{
    /* RAM'deki DR yazılanı geri okur: geri döngü (loopback) gibi davranır. */
    const uint8_t tx[3] = {0x12, 0x34, 0x56};
    uint8_t rx[3] = {0};
    memset((void *)&spi, 0, sizeof spi);
    spi.SR = SPI_SR_TXE | SPI_SR_RXNE;
    TEST_ESIT(0, spi_aktar(&spi, tx, rx, 3));
    TEST_BELLEK(tx, rx, 3);
}

int main(void)
{
    TEST_CALISTIR(mod0_yazilim_nss);
    TEST_CALISTIR(geri_dongu);
    return TEST_SONUC();
}
