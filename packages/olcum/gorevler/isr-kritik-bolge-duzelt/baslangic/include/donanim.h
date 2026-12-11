/* donanim.h - kesme maskesi erişimi (Cortex-M PRIMASK). Gerçek kartta CMSIS ile, testte sahte
 * bir modelle sağlanır. Kesmeler açıldığı anda (irq_ac ya da irq_maske_yaz(0)) bekleyen bir kesme
 * varsa hemen çalışır; gerçek donanım da böyle davranır. */
#ifndef DONANIM_H
#define DONANIM_H

#include <stdint.h>

void irq_kapat(void);            /* PRIMASK = 1 */
void irq_ac(void);               /* PRIMASK = 0 */
uint32_t irq_maske_oku(void);    /* 1: kesmeler kapalı, 0: açık */
void irq_maske_yaz(uint32_t m);  /* PRIMASK = m */

#endif
