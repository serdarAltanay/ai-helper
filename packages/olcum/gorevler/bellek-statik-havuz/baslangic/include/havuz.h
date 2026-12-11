/* havuz.h - sabit boyutlu bloklardan oluşan statik bellek havuzu (heap yok, O(1) al/bırak). */
#ifndef HAVUZ_H
#define HAVUZ_H

#include <stddef.h>
#include <stdint.h>

#define HAVUZ_HIZALAMA  8u     /* her blok bu değerin katı bir adreste başlar */
#define HAVUZ_AZAMI_BLOK 1024u /* bir havuzdaki en fazla blok sayısı */

typedef struct {
    uint8_t *ilk;               /* ilk bloğun adresi (hizalı) */
    size_t blok_boyutu;         /* yuvarlanmış blok boyutu */
    size_t blok_sayisi;
    size_t bos_sayisi;
    void *serbest;              /* serbest blok listesinin başı */
    uint32_t dolu[HAVUZ_AZAMI_BLOK / 32u]; /* blok başına 1 bit: 1 = kullanımda */
} havuz_t;

/* Havuzu bellek[0..bellek_boyut) üzerinde kurar. Blok boyutu önce sizeof(void *) değerinden küçükse ona
 * yükseltilir, sonra HAVUZ_HIZALAMA'nın katına yukarı yuvarlanır. İlk blok, bellek içindeki ilk hizalı
 * adreste başlar. Blok sayısı = min(HAVUZ_AZAMI_BLOK, kalan_boyut / blok_boyutu).
 * Hiç blok sığmıyorsa, işaretçi NULL ya da blok_boyut 0 ise -1; başarıda 0. */
int havuz_baslat(havuz_t *h, void *bellek, size_t bellek_boyut, size_t blok_boyut);

/* Boş bir blok döndürür; boş blok yoksa NULL. */
void *havuz_al(havuz_t *h);

/* Bloğu havuza geri verir. 0: başarılı; -1: p NULL, havuz dışında ya da bir blok başlangıcı değil;
 * -2: blok zaten boş (çift bırakma). Hata durumunda havuz değişmez. */
int havuz_birak(havuz_t *h, void *p);

size_t havuz_bos_blok(const havuz_t *h);
size_t havuz_toplam_blok(const havuz_t *h);
size_t havuz_blok_boyutu(const havuz_t *h);

#endif
