#ifndef VERI_H
#define VERI_H

/* Sensör çerçevelerinden değer çıkarma ve basit tamsayı hesapları. Tanımsız davranış içermemeli. */

#include <stddef.h>
#include <stdint.h>

/* Büyük uçlu (big-endian) okuma. */
int16_t be16_oku(const uint8_t *p);  /* işaretli 16 bit */
int32_t be24_oku(const uint8_t *p);  /* işaretli 24 bit (ikiye tümleyen), int32'ye işaret genişletilerek */
uint32_t be32_oku(const uint8_t *p); /* işaretsiz 32 bit */

/* Ortalama; en yakın tamsayıya yuvarlanır, yarılar sıfırdan uzağa (1.5 -> 2, -1.5 -> -2). n == 0 ise 0. */
int32_t ortalama16(const int16_t *d, size_t n);

/* ham * pay / payda; bölme sıfıra doğru keser, sonuç int32 aralığına doyurulur. payda == 0 ise 0. */
int32_t olcekle(int32_t ham, int32_t pay, int32_t payda);

/* r'nin bit. bitini 1 yapar; bit >= 32 ise r değişmeden döner. */
uint32_t bit_ayarla(uint32_t r, unsigned bit);

/* |d[i] - d[i-1]| değerinin en büyük olduğu ilk i (1 <= i < n). n < 2 ise 0. */
size_t en_buyuk_sicrama(const int16_t *d, size_t n);

/* |a - b|; INT32_MAX'ı aşarsa INT32_MAX. */
int32_t fark_mutlak(int32_t a, int32_t b);

#endif
