#ifndef DMA_API_H
#define DMA_API_H

/* Üretici SDK'sının C arayüzü (değiştirilemez). */

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

#define DMA_GECERSIZ (-1)

typedef int dma_kanal_t;

/* Boş bir kanal açar; yoksa DMA_GECERSIZ. Açılan her kanal tam bir kez kapatılmalıdır. */
dma_kanal_t dma_kanal_ac(int istek);
/* Açık olmayan bir tutamakla (DMA_GECERSIZ dahil) çağrılması hatadır. */
void dma_kanal_kapat(dma_kanal_t kanal);

/* Bellek alanını DMA için kilitler; jeton (>= 0) ya da hata için -1 döndürür. */
int dma_tampon_kilitle(void *adres, size_t boyut);
/* Etkin olmayan bir jetonla (-1 dahil) çağrılması hatadır. */
void dma_tampon_birak(int jeton);

/* kaynak jetonun alanından hedef jetonun alanına boyut bayt aktarır. 0: başarılı, -1: geçersiz argüman. */
int dma_baslat(dma_kanal_t kanal, int kaynak_jeton, int hedef_jeton, size_t boyut);

#ifdef __cplusplus
}
#endif

#endif
