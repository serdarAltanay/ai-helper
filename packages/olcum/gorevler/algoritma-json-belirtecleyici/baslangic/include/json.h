#ifndef JSON_H
#define JSON_H

/*
 * Dinamik bellek kullanmayan, katı (RFC 8259) JSON belirteçleyici.
 *
 * Giriş NUL ile bitmek zorunda değildir: yalnız giris[0..uzunluk) okunur.
 * Belge tek bir JSON değeridir (nesne, dizi, dizgi, sayı, true, false, null); önünde ve arkasında
 * yalnız boşluk (' ', '\t', '\n', '\r') olabilir.
 *   sayı:  -?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?
 *   dizgi: '"' ile başlar ve biter; 0x20'den küçük bayt içeremez; kaçışlar \" \ \/ \b \f \n \r \t \uXXXX
 *          (onaltılık rakamlar büyük/küçük harf). \uD800-\uDBFF hemen ardından \uDC00-\uDFFF ile çift
 *          oluşturmalıdır; tek başına vekil (surrogate) geçersizdir. 0x80 ve üstü baytlar denetlenmeden
 *          kabul edilir.
 * İç içe nesne/dizi derinliği en çok JSON_AZAMI_DERINLIK'tir.
 */

#include <stddef.h>
#include <stdint.h>

#define JSON_AZAMI_DERINLIK 32

typedef enum {
    JSON_NESNE = 1,
    JSON_DIZI,
    JSON_DIZGI,
    JSON_SAYI,
    JSON_DOGRU,
    JSON_YANLIS,
    JSON_BOS /* null */
} json_tur_t;

/*
 * Belirteçler belgedeki sırayla (önce kap, sonra içindekiler) dizilir. Nesnede her çift için önce anahtar
 * (JSON_DIZGI), sonra değeri gelir.
 *   bas, son: belirtecin giriş içindeki [bas, son) aralığı. Dizgide tırnaklar hariçtir (bas açılış
 *             tırnağından sonraki bayt, son kapanış tırnağının konumu; kaçışlar çözülmeden). Nesne/dizide
 *             açılış ayracından kapanış ayracından sonraki bayta kadar.
 *   cocuk:    nesnede anahtar-değer çifti sayısı, dizide eleman sayısı, diğerlerinde 0.
 *   ust:      içinde bulunduğu nesne/dizinin indeksi (nesnede hem anahtarın hem değerin üstü nesnedir);
 *             kök değer için -1.
 */
typedef struct {
    json_tur_t tur;
    uint32_t bas;
    uint32_t son;
    uint32_t cocuk;
    int32_t ust;
} json_belirtec_t;

#define JSON_HATA_BELLEK (-1)    /* belirteç dizisi yetmedi */
#define JSON_HATA_GECERSIZ (-2)  /* söz dizimi hatası */
#define JSON_HATA_EKSIK (-3)     /* giriş, belge tamamlanmadan bitti */
#define JSON_HATA_DERINLIK (-4)  /* iç içe derinlik sınırı aşıldı */

/*
 * Belgeyi belirteçlere ayırır; başarıda belirteç sayısını (>= 1) döndürür.
 * belirtecler NULL ise yalnız doğrular ve gereken belirteç sayısını döndürür (kapasite yok sayılır).
 *
 * Hata durumunda ilk hata (belgedeki sırayla) bildirilir ve hata_konumu NULL değilse şuna ayarlanır:
 *   GECERSIZ: girişin hiçbir geçerli belgenin öneki olmaktan çıktığı baytın konumu (ör. "[1,]" için 3,
 *             "01" için 1, "{}x" için 2). Tek başına vekil hatalarında konum ilgili kaçış dizisinin
 *             içinde herhangi bir bayt olabilir.
 *   EKSIK:    uzunluk.
 *   BELLEK:   sığmayan ilk belirtecin ilk baytının konumu (dizgide açılış tırnağı).
 *   DERINLIK: sınırı aşan açılış ayracının konumu.
 * Hata durumunda belirtecler dizisinin içeriği tanımsızdır.
 */
int32_t json_ayristir(const char *giris, size_t uzunluk, json_belirtec_t *belirtecler, size_t kapasite,
                      size_t *hata_konumu);

/*
 * b bir JSON_DIZGI belirteci olmalıdır (json_ayristir'in aynı giriş için ürettiği). Kaçışları çözer, sonucu
 * UTF-8 olarak cikti'ya yazar ve NUL ile bitirir; yazılan bayt sayısını (bitiş NUL'u hariç) döndürür.
 * \u0000 bir NUL bayt üretir ve sayıya dahildir. Vekil çiftleri tek bir 4 baytlık UTF-8 dizisine çevrilir.
 * Kapasite (bitiş NUL'u dahil) yetmezse -1, b dizgi değilse -2 döner.
 */
int32_t json_dizgi_coz(const char *giris, const json_belirtec_t *b, char *cikti, size_t kapasite);

#endif
