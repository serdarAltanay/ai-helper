#ifndef ZAMANLAYICI_H
#define ZAMANLAYICI_H

/* İşbirlikçi periyodik görev tablosu. */

#include <stdint.h>

#define ZAMANLAYICI_GOREV_ADET 4u

typedef void (*gorev_fn_t)(void);

/*
 * gorev numaralı görevi (yeniden) kurar. periyot_tik GECIT_TIK_MS biriminde verilir (1 tik = 10 ms);
 * ilk çalışma simdi_ms + periyot_tik * GECIT_TIK_MS anındadır. periyot_tik = 0 görevi durdurur.
 */
void zamanlayici_kur(uint8_t gorev, uint32_t periyot_tik, gorev_fn_t fn, uint32_t simdi_ms);

/*
 * Zamanı simdi_ms'ye gelmiş görevleri numara sırasıyla çalıştırır; her görev bir çağrıda en çok bir kez
 * çalışır. Sonraki çalışma anı bir periyot ileri alınır; gecikme bir periyodu aştıysa kaçırılan çalışmalar
 * biriktirilmez (sonraki an simdi_ms + periyot olur). 32 bit sarmaya dayanıklıdır.
 */
void zamanlayici_isle(uint32_t simdi_ms);

void zamanlayici_sifirla(void);

#endif
