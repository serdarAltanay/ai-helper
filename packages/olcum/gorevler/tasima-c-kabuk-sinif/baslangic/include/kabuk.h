#ifndef KABUK_H
#define KABUK_H

/*
 * Seri konsol komut kabuğu (C arayüzü).
 *
 * Satır bölme kuralları (soldan sağa işlenir, ilk karşılaşılan hata döner):
 *  - Boşluk ve sekme ayırıcıdır.
 *  - '"' ile başlayan argüman bir sonraki '"'a kadar sürer (boşluklar dahil, tırnaklar argümana
 *    girmez; "" boş argümandır). Kapanış tırnağı argümanı bitirir; hemen ardından gelen karakter
 *    yeni bir argüman başlatır. Argümanın ortasındaki '"' sıradan karakterdir.
 *  - Kapanmayan tırnak: KABUK_TIRNAK.
 *  - KABUK_AZAMI_ARGUMAN'dan (komut adı dahil) fazla argüman: KABUK_COK_ARGUMAN.
 *  - Hiç argüman yoksa: KABUK_BOS.
 * İlk argüman komut adıdır (büyük/küçük harf duyarlı). Bulunamazsa çıktıya
 * "bilinmeyen komut: <ad>\n" yazılır ve KABUK_BILINMEYEN döner. Bulunursa işleyicinin dönüş değeri
 * döner.
 *
 * kabuk_baslat() tabloyu boşaltır ve yerleşik "yardim" komutunu ("komutlari listeler") kaydeder.
 * yardim, kayıt sırasıyla her komut için "<ad> - <yardim>\n" yazar ve 0 döner.
 */

#ifdef __cplusplus
extern "C" {
#endif

#define KABUK_AZAMI_KOMUT 16    /* "yardim" dahil */
#define KABUK_AZAMI_ARGUMAN 8   /* komut adı dahil */

#define KABUK_BILINMEYEN (-1)
#define KABUK_COK_ARGUMAN (-2)
#define KABUK_TIRNAK (-3)
#define KABUK_BOS (-4)
#define KABUK_KAYITLI (-5)
#define KABUK_DOLU (-6)

typedef int (*kabuk_fn)(int argc, char *argv[], void *baglam);
typedef void (*kabuk_yaz_fn)(const char *metin);

void kabuk_baslat(kabuk_yaz_fn yaz);

/* 0, aynı adlı komut varsa KABUK_KAYITLI, tablo doluysa KABUK_DOLU. ad ve yardim kopyalanmaz;
 * çağıranın ömrü boyunca geçerli kalmalıdır. */
int kabuk_kaydet(const char *ad, const char *yardim, kabuk_fn fn, void *baglam);

/* Satırı yerinde böler ve çalıştırır. */
int kabuk_satir(char *satir);

int kabuk_komut_sayisi(void);

#ifdef __cplusplus
}
#endif

#endif
