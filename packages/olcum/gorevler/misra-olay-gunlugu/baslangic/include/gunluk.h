#ifndef GUNLUK_H
#define GUNLUK_H

/*
 * RAM'de tutulan olay günlüğü ve flash'a yazılacak kablo biçimi.
 * Tek iş parçacıklı kullanım içindir (kesmeden çağrılmaz).
 */

#include <stdbool.h>
#include <stdint.h>

#define GUNLUK_KAPASITE 32U
#define GUNLUK_MESAJ 24U /* NUL dahil */
#define GUNLUK_KAYIT_BOYU 36U

typedef enum { SEVIYE_BILGI = 0, SEVIYE_UYARI = 1, SEVIYE_HATA = 2 } seviye_t;

typedef struct {
    uint32_t zaman;
    seviye_t seviye;
    uint16_t kod;
    float deger;
    char mesaj[GUNLUK_MESAJ]; /* NUL ile biter, NUL'dan sonrası sıfır */
} olay_t;

/* Günlüğü boşaltır. */
void gunluk_sifirla(void);

/* Olay ekler; günlük doluysa en eski olay silinir. mesaj NULL ise boş metin; GUNLUK_MESAJ - 1
 * karakterden uzunsa kesilir. Geçersiz seviye (> SEVIYE_HATA) SEVIYE_HATA olarak kaydedilir. */
void gunluk_ekle(uint32_t zaman, seviye_t seviye, uint16_t kod, float deger, const char *mesaj);

/* Kayıtlı olay sayısı (0..GUNLUK_KAPASITE). */
uint32_t gunluk_adet(void);

/* i. olayı (0 = en eski) kopyalar; i >= adet ise false döner, *cikti değişmez. */
bool gunluk_al(uint32_t i, olay_t *cikti);

/* Seviyesi en_az veya daha yüksek olan olay sayısı. */
uint32_t gunluk_say(seviye_t en_az);

/*
 * i. olayı GUNLUK_KAYIT_BOYU baytlık kablo biçimine yazar (tamsayılar küçük uçlu):
 *   0..3 zaman | 4 seviye | 5 sıfır | 6..7 kod | 8..11 deger (IEEE-754 bit deseni) | 12..35 mesaj
 * i >= adet ise false döner, cikti değişmez.
 */
bool gunluk_seri(uint32_t i, uint8_t cikti[GUNLUK_KAYIT_BOYU]);

/*
 * Kablo biçimini çözer. Bayt 5 sıfır değilse, seviye geçersizse ya da mesaj alanında NUL yoksa
 * false döner. Mesajın NUL'dan sonraki baytları çözülen olayda sıfırlanır.
 */
bool gunluk_coz(const uint8_t girdi[GUNLUK_KAYIT_BOYU], olay_t *cikti);

#endif
