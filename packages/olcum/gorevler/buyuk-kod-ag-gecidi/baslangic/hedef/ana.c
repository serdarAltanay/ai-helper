/* Hedef kart giriş noktası (masaüstü testlerinde derlenmez; HAL'ı kartın BSP'si sağlar). */
#include "uygulama/gecit.h"

int main(void)
{
    gecit_baslat();
    for (;;) {
        gecit_adim();
    }
}
