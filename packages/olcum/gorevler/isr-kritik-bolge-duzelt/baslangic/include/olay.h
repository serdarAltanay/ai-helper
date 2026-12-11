/* olay.h - kesmelerden ve ana döngüden olay gönderilen, ana döngünün tükettiği olay kuyruğu. */
#ifndef OLAY_H
#define OLAY_H

#include <stdint.h>

#define OLAY_KAPASITE 8u

void olay_sifirla(void);

/* Ana bağlamdan ya da kesmeden çağrılabilir. Başarıda 0, kuyruk doluysa -1. */
int olay_gonder(uint8_t olay);

/* Yalnızca ana bağlamdan çağrılır. Olay alındıysa 1, kuyruk boşsa 0 döndürür. */
int olay_al(uint8_t *olay);

uint8_t olay_sayisi(void);

#endif
