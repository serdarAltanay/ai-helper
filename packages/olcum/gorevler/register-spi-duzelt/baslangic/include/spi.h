/* spi.h - STM32F4 benzeri SPI çevre birimi için yoklamalı (polling) sürücü. */
#ifndef SPI_H
#define SPI_H

#include <stddef.h>
#include <stdint.h>

typedef struct {
    volatile uint32_t CR1;
    volatile uint32_t CR2;
    volatile uint32_t SR;
    volatile uint32_t DR;
} spi_regs_t;

/* CR1 bitleri */
#define SPI_CR1_CPHA     (1u << 0)
#define SPI_CR1_CPOL     (1u << 1)
#define SPI_CR1_MSTR     (1u << 2)
#define SPI_CR1_BR_KONUM 3u          /* BR[2:0], bit 5:3; f_SCK = f_PCLK / 2^(BR+1) */
#define SPI_CR1_BR_MASKE (7u << 3)
#define SPI_CR1_SPE      (1u << 6)
#define SPI_CR1_LSBFIRST (1u << 7)
#define SPI_CR1_SSI      (1u << 8)
#define SPI_CR1_SSM      (1u << 9)
#define SPI_CR1_DFF      (1u << 11)

/* CR2 bitleri */
#define SPI_CR2_SSOE   (1u << 2)
#define SPI_CR2_ERRIE  (1u << 5)
#define SPI_CR2_RXNEIE (1u << 6)
#define SPI_CR2_TXEIE  (1u << 7)

/* SR bitleri */
#define SPI_SR_RXNE (1u << 0)
#define SPI_SR_TXE  (1u << 1)
#define SPI_SR_OVR  (1u << 6)
#define SPI_SR_BSY  (1u << 7)

#define SPI_ZAMAN_ASIMI 10000u /* bayrak bekleme döngüsü üst sınırı */

typedef struct {
    uint32_t pclk_hz;   /* çevre birimi saati */
    uint32_t azami_hz;  /* bağlı cihazın kaldırabileceği en yüksek SCK frekansı */
    uint8_t mod;        /* 0..3: mod = CPOL*2 + CPHA */
    uint8_t lsb_once;   /* 1: önce en düşük anlamlı bit */
    uint8_t yazilim_nss;/* 1: NSS yazılımla yönetilir (SSM=1, SSI=1), 0: donanım NSS çıkışı (SSOE=1) */
} spi_ayar_t;

/* f_PCLK/2^(BR+1) <= azami_hz koşulunu sağlayan en küçük BR'yi (en hızlı saat) döndürür;
 * BR=7 bile yetmiyorsa ya da girdi geçersizse -1. */
int spi_bolucu_sec(uint32_t pclk_hz, uint32_t azami_hz);

/* Çevre birimini usta (master), 8 bit çerçeve olarak ayarlar ve etkinleştirir.
 * Başarıda 0, geçersiz ayarda -1 döndürür (bu durumda register'lara dokunmaz). */
int spi_baslat(spi_regs_t *spi, const spi_ayar_t *ayar);

/* n bayt tam çift yönlü aktarım. tx NULL ise 0xFF gönderilir; rx NULL ise alınan veri atılır
 * (ama DR yine okunur). Başarıda 0, bayrak beklerken zaman aşımında -2 döndürür. */
int spi_aktar(spi_regs_t *spi, const uint8_t *tx, uint8_t *rx, size_t n);

#endif
