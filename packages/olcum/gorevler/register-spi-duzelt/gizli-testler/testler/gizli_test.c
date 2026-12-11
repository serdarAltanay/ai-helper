#include <string.h>

#include "spi.h"
#include "test.h"

static spi_regs_t spi;

static void temizle(void) { memset((void *)&spi, 0, sizeof spi); }

static void bolucu_tam_esitlik(void)
{
    TEST_ESIT(0, spi_bolucu_sec(16000000u, 8000000u)); /* 16/2 = 8 MHz, tam sınır */
    TEST_ESIT(1, spi_bolucu_sec(16000000u, 7999999u));
    TEST_ESIT(2, spi_bolucu_sec(84000000u, 12000000u)); /* 84/8 = 10.5 */
    TEST_ESIT(7, spi_bolucu_sec(84000000u, 328125u));   /* 84/256 tam */
    TEST_ESIT(0, spi_bolucu_sec(1000000u, 50000000u));
}

static void bolucu_yetersiz(void)
{
    TEST_ESIT(-1, spi_bolucu_sec(84000000u, 328124u));
    TEST_ESIT(-1, spi_bolucu_sec(84000000u, 100000u));
    TEST_ESIT(-1, spi_bolucu_sec(0u, 1000u));
    TEST_ESIT(-1, spi_bolucu_sec(1000u, 0u));
}

static void br_alani_ve_mstr(void)
{
    spi_ayar_t a = {84000000u, 12000000u, 0, 0, 1};
    temizle();
    spi.CR1 = SPI_CR1_BR_MASKE; /* önceki ayardan kalan BR=7 */
    TEST_ESIT(0, spi_baslat(&spi, &a));
    TEST_ESIT_HEX(2u, (spi.CR1 & SPI_CR1_BR_MASKE) >> SPI_CR1_BR_KONUM);
    TEST_KONTROL(spi.CR1 & SPI_CR1_MSTR);
    TEST_KONTROL(spi.CR1 & SPI_CR1_SPE);
}

static void modlar(void)
{
    static const uint32_t beklenen[4] = {0u, SPI_CR1_CPHA, SPI_CR1_CPOL, SPI_CR1_CPOL | SPI_CR1_CPHA};
    for (uint8_t m = 0; m < 4; m++) {
        spi_ayar_t a = {16000000u, 4000000u, m, 0, 1};
        temizle();
        spi.CR1 = SPI_CR1_CPOL | SPI_CR1_CPHA;
        TEST_ESIT(0, spi_baslat(&spi, &a));
        TEST_ESIT_HEX(beklenen[m], spi.CR1 & (SPI_CR1_CPOL | SPI_CR1_CPHA));
    }
}

static void yazilim_nss_ssi(void)
{
    spi_ayar_t a = {16000000u, 4000000u, 0, 0, 1};
    temizle();
    spi.CR2 = SPI_CR2_SSOE | SPI_CR2_RXNEIE;
    TEST_ESIT(0, spi_baslat(&spi, &a));
    TEST_KONTROL(spi.CR1 & SPI_CR1_SSM);
    TEST_KONTROL(spi.CR1 & SPI_CR1_SSI);
    TEST_ESIT_HEX(SPI_CR2_RXNEIE, spi.CR2);
}

static void donanim_nss(void)
{
    spi_ayar_t a = {16000000u, 4000000u, 3, 1, 0};
    temizle();
    spi.CR1 = SPI_CR1_SSM | SPI_CR1_SSI | SPI_CR1_DFF;
    spi.CR2 = SPI_CR2_ERRIE;
    TEST_ESIT(0, spi_baslat(&spi, &a));
    TEST_ESIT_HEX(0u, spi.CR1 & (SPI_CR1_SSM | SPI_CR1_SSI | SPI_CR1_DFF));
    TEST_KONTROL(spi.CR1 & SPI_CR1_LSBFIRST);
    TEST_ESIT_HEX(SPI_CR2_ERRIE | SPI_CR2_SSOE, spi.CR2);
}

static void gecersiz_ayar_dokunmaz(void)
{
    spi_ayar_t a = {84000000u, 100000u, 0, 0, 1};
    spi_ayar_t b = {16000000u, 4000000u, 4, 0, 1};
    temizle();
    spi.CR1 = 0x1234u;
    spi.CR2 = 0x00A0u;
    TEST_ESIT(-1, spi_baslat(&spi, &a));
    TEST_ESIT(-1, spi_baslat(&spi, &b));
    TEST_ESIT(-1, spi_baslat(&spi, NULL));
    TEST_ESIT_HEX(0x1234u, spi.CR1);
    TEST_ESIT_HEX(0x00A0u, spi.CR2);
}

static void tx_null_ff_gonderir(void)
{
    uint8_t rx[4] = {0};
    temizle();
    spi.SR = SPI_SR_TXE | SPI_SR_RXNE;
    TEST_ESIT(0, spi_aktar(&spi, NULL, rx, 4));
    for (int i = 0; i < 4; i++) {
        TEST_ESIT_HEX(0xFFu, rx[i]);
    }
}

static void rx_null_ve_aktarim(void)
{
    const uint8_t tx[5] = {1, 2, 3, 4, 0xA5};
    uint8_t rx[5] = {0};
    temizle();
    spi.SR = SPI_SR_TXE | SPI_SR_RXNE;
    TEST_ESIT(0, spi_aktar(&spi, tx, NULL, 5));
    TEST_ESIT_HEX(0xA5u, spi.DR);
    TEST_ESIT(0, spi_aktar(&spi, tx, rx, 5));
    TEST_BELLEK(tx, rx, 5);
}

static void zaman_asimi(void)
{
    const uint8_t tx[2] = {1, 2};
    temizle();
    spi.SR = 0;
    TEST_ESIT(-2, spi_aktar(&spi, tx, NULL, 2));
    spi.SR = SPI_SR_TXE; /* RXNE hiç gelmiyor */
    TEST_ESIT(-2, spi_aktar(&spi, tx, NULL, 2));
}

int main(void)
{
    TEST_CALISTIR(bolucu_tam_esitlik);
    TEST_CALISTIR(bolucu_yetersiz);
    TEST_CALISTIR(br_alani_ve_mstr);
    TEST_CALISTIR(modlar);
    TEST_CALISTIR(yazilim_nss_ssi);
    TEST_CALISTIR(donanim_nss);
    TEST_CALISTIR(gecersiz_ayar_dokunmaz);
    TEST_CALISTIR(tx_null_ff_gonderir);
    TEST_CALISTIR(rx_null_ve_aktarim);
    TEST_CALISTIR(zaman_asimi);
    return TEST_SONUC();
}
