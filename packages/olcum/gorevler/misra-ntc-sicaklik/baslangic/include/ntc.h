#ifndef NTC_H
#define NTC_H

/*
 * NTC termistör ölçümü: 10 kΩ B3950 NTC, 10 kΩ üst direnç, 12 bit ADC (NTC alt kolda).
 * Sıcaklıklar 0,1 °C birimindedir (ör. 235 = 23,5 °C).
 */

#include <stdbool.h>
#include <stdint.h>

#define NTC_GECERSIZ ((int16_t)-32768)

typedef enum {
    NTC_TAMAM = 0,
    NTC_ACIK_DEVRE,  /* adc >= 4050 */
    NTC_KISA_DEVRE,  /* adc <= 40 */
    NTC_ARALIK_DISI  /* tablonun (-40 °C .. +120 °C) dışında */
} ntc_durum_t;

typedef struct {
    int32_t toplam;       /* süzgeç akümülatörü: çıktı * 2^kaydirma */
    uint8_t kaydirma;     /* 0..8 */
    bool hazir;           /* ilk geçerli örnek alındı mı */
    uint16_t hata_sayaci; /* geçersiz örnek sayısı, 0xFFFF'te doyar */
} ntc_suzgec_t;

/*
 * ADC değerini sıcaklığa çevirir. Tablo 10 °C aralıklı; aradaki değerler doğrusal ara değerlemeyle
 * bulunur, kesir kısmı aşağı yuvarlanır. Hata durumunda *sicaklik = NTC_GECERSIZ.
 */
ntc_durum_t ntc_donustur(uint16_t adc, int16_t *sicaklik);

/* kaydirma 8'den büyükse 8 kullanılır. */
void ntc_suzgec_baslat(ntc_suzgec_t *s, uint8_t kaydirma);

/*
 * Üstel süzgeç. İlk geçerli örnek akümülatörü doldurur ve aynen döner. Sonrakilerde
 *   toplam += deger - floor(toplam / 2^k);  çıktı = floor(toplam / 2^k)
 * (floor: eksi sonsuza doğru yuvarlama). NTC_GECERSIZ girişi hata_sayaci'ni artırır ve son çıktıyı
 * (süzgeç hazır değilse NTC_GECERSIZ) döner.
 */
int16_t ntc_suzgec_isle(ntc_suzgec_t *s, int16_t deger);

/* "tamam", "acik devre", "kisa devre", "aralik disi"; bilinmeyen değer için "?". */
const char *ntc_durum_metni(ntc_durum_t d);

/*
 * Sıcaklığı "23.5", "-0.5", "-40.0" biçiminde yazar; NTC_GECERSIZ için "hata". Yazılan karakter
 * sayısını (NUL hariç) döner. Metin + NUL sığmazsa 0 döner ve (boyut > 0 ise) tampon[0] = '\0' yapar.
 */
uint8_t ntc_metne(int16_t sicaklik, char *tampon, uint8_t boyut);

#endif
