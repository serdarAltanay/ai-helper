#ifndef PORT_H
#define PORT_H

#include <stdint.h>

/* Platform katmanı (başka dosyada): kesmeleri kapatır, önceki durumu döner / geri yükler. */
uint32_t kritik_gir(void);
void kritik_cik(uint32_t onceki);

#endif
