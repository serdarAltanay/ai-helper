#include <stdint.h>
static uint8_t tampon[8];
void yaz(uint8_t i, uint8_t v) {
  tampon[i] = v; /* sınır denetimi yok */
}
static volatile uint32_t sayac;
void isr(void) { sayac++; }
uint32_t oku(void) {
  return sayac; /* 32 bit okuma, kesme koruması yok */
}
