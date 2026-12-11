#include "modbus.h"
#include "test.h"

static void crc_bilinen(void)
{
    const uint8_t c[6] = {0x01, 0x03, 0x00, 0x00, 0x00, 0x0A};
    TEST_ESIT_HEX(0xCDC5u, modbus_crc16(c, 6)); /* hatta C5 CD olarak gider */
}

int main(void)
{
    TEST_CALISTIR(crc_bilinen);
    return TEST_SONUC();
}
