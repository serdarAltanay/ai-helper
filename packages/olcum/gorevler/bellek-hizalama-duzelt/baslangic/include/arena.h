#ifndef ARENA_H
#define ARENA_H

/*
 * Arena (yığın) ayırıcı.
 *
 * Çağıranın verdiği bellek bölgesini baştan sona doğru doldurur; tek tek blok bırakılmaz, bunun yerine
 * bir işaret alınıp o noktaya geri dönülür. Heap kullanılmaz, global durum yoktur.
 *
 * Sözleşme:
 *  - Hizalama MUTLAK adrese göredir: arena_al(a, n, 8) dönen adres 8'in katıdır, bölgenin başı hizalı
 *    olmasa bile. Hizalama için atlanan baytlar da "kullanılan" sayılır.
 *  - hizalama 2'nin kuvveti olmalıdır (1 dahil). 0 ya da 2'nin kuvveti olmayan değerde NULL döner.
 *  - boyut 0 ise NULL döner.
 *  - Yer yetmezse (hizalama dolgusu dahil) NULL döner. Hiçbir boyut değeri, çok büyük olanlar dahil,
 *    bölge dışına taşan bir blok döndürmemelidir.
 *  - NULL dönen her çağrı arenayı değiştirmez.
 */

#include <stddef.h>
#include <stdint.h>

typedef struct {
    unsigned char *taban; /* bölgenin başlangıcı */
    size_t kapasite;      /* bölgenin boyutu (bayt) */
    size_t kullanilan;    /* tabandan itibaren dolu bayt sayısı (hizalama dolgusu dahil) */
    void *son;            /* en son ayrılan bloğun adresi; yoksa NULL */
} arena_t;

/* Doluluk işareti: işaret alındığı andaki "kullanilan" değeri. */
typedef size_t arena_isaret_t;

/* bellek NULL ise kapasite 0 olur (her ayırma NULL döner). */
void arena_baslat(arena_t *a, void *bellek, size_t boyut);

/* boyut baytlık, hizalama'nın katı adreste bir blok ayırır. */
void *arena_al(arena_t *a, size_t boyut, size_t hizalama);

/* adet * boyut baytlık blok. Çarpım size_t'ye sığmıyorsa ya da 0 ise NULL. */
void *arena_dizi_al(arena_t *a, size_t adet, size_t boyut, size_t hizalama);

arena_isaret_t arena_isaret(const arena_t *a);

/*
 * Arenayı işaretin alındığı doluluğa geri döndürür; sonradan ayrılan bloklar geçersiz olur ve son blok
 * bilgisi silinir. İşaret şu anki doluluktan büyükse (artık geçersizse) çağrı yok sayılır: hiçbir şey değişmez.
 */
void arena_geri_al(arena_t *a, arena_isaret_t isaret);

/*
 * p bloğunu (eski_boyut bayt) yeni_boyut bayta getirir.
 *  - p NULL ise arena_al(a, yeni_boyut, hizalama) gibi davranır.
 *  - yeni_boyut 0 ya da hizalama geçersizse NULL döner, hiçbir şey değişmez.
 *  - p en son ayrılan blok ve hizalama'nın katıysa yerinde büyütülür/küçültülür: aynı adres döner,
 *    doluluk yeni boyuta göre güncellenir. Yer yetmezse NULL döner; arena ve blok değişmez.
 *  - Aksi halde yeni bir blok ayrılır ve eski içeriğin ilk min(eski_boyut, yeni_boyut) baytı kopyalanır;
 *    yeni bloğun dışına hiçbir şey yazılmaz. Yer yoksa NULL döner, eski blok geçerli kalır.
 */
void *arena_yeniden_boyutla(arena_t *a, void *p, size_t eski_boyut, size_t yeni_boyut, size_t hizalama);

/* Kalan boş bayt sayısı: kapasite - kullanilan. */
size_t arena_bos(const arena_t *a);

/* Tüm blokları bırakır. */
void arena_sifirla(arena_t *a);

#endif
