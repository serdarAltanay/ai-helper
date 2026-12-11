#include "uart.h"

#include "port.h"

#define RX_MASKE (UART_RX_BOYUT - 1u)
#define TX_MASKE (UART_TX_BOYUT - 1u)

int uart_baslat(uart_t *u, uart_reg_t *reg, uint32_t fck, uint32_t baud)
{
    const uint32_t bolen = fck / baud;

    if (bolen < 16u) {
        return -1;
    }
    u->reg = reg;
    u->rx_bas = 0u;
    u->rx_kuyruk = 0u;
    u->tx_bas = 0u;
    u->tx_kuyruk = 0u;
    u->rx_kayip = 0u;

    reg->CR1 = 0u;
    reg->BRR = bolen;
    reg->ICR = UART_SR_ORE | UART_SR_FE;
    reg->CR1 = UART_CR1_UE | UART_CR1_TE | UART_CR1_RE | UART_CR1_RXNEIE;
    return 0;
}

int uart_getc(uart_t *u)
{
    const uint16_t kuyruk = u->rx_kuyruk;

    if (u->rx_bas == kuyruk) {
        return -1;
    }
    const char c = u->rx[kuyruk & RX_MASKE];
    u->rx_kuyruk = (uint16_t)(kuyruk + 1u);
    return c;
}

size_t uart_oku(uart_t *u, uint8_t *hedef, size_t azami)
{
    size_t n = 0u;

    while (n < azami) {
        const int c = uart_getc(u);
        if (c < 0) {
            break;
        }
        hedef[n] = (uint8_t)c;
        n++;
    }
    return n;
}

size_t uart_yaz(uart_t *u, const uint8_t *veri, size_t n)
{
    uint16_t bas = u->tx_bas;
    size_t i;

    for (i = 0u; i < n; i++) {
        if ((uint16_t)(bas - u->tx_kuyruk) >= UART_TX_BOYUT) {
            break;
        }
        u->tx[bas & TX_MASKE] = veri[i];
        bas++;
    }
    u->tx_bas = bas;

    if (i > 0u) {
        const uint32_t k = kritik_gir();
        u->reg->CR1 |= UART_CR1_TXEIE;
        kritik_cik(k);
    }
    return i;
}

void uart_kesme(uart_t *u)
{
    uart_reg_t *const r = u->reg;
    const uint32_t sr = r->SR;

    if ((sr & UART_SR_FE) != 0u) {
        r->ICR = UART_SR_FE;
    }
    if ((sr & UART_SR_RXNE) != 0u) {
        const uint8_t bayt = (uint8_t)r->DR;
        const uint16_t bas = u->rx_bas;

        u->rx[bas & RX_MASKE] = bayt;
        u->rx_bas = (uint16_t)(bas + 1u);
    }
    if (((r->CR1 & UART_CR1_TXEIE) != 0u) && ((sr & UART_SR_TXE) != 0u)) {
        const uint16_t kuyruk = u->tx_kuyruk;

        if (kuyruk != u->tx_bas) {
            r->DR = u->tx[kuyruk & TX_MASKE];
            u->tx_kuyruk = (uint16_t)(kuyruk + 1u);
        }
    }
}
