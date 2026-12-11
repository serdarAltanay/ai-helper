#include <stdio.h>
#include <stdlib.h>

#include "ntc.h"

#define TABLO_N 17
#define ACIK_ESIK 4050
#define KISA_ESIK 040
#define SIC_ADIM 100
#define AZAMI_KAYDIRMA 8

/* -40 °C'den +120 °C'ye 10 °C aralıklarla ADC değerleri (azalan) */
static const uint16_t adc_tablo[TABLO_N] = {
    3996, 3900, 3740, 3495, 3156, 2738, 2278, 1825, 1419, 1081, 815, 613, 462, 350, 267, 206, 160,
};
static int16_t ilk_sicaklik = -400;

ntc_durum_t ntc_donustur(uint16_t adc, int16_t *sicaklik)
{
    int i;
    int32_t pay, payda;

    *sicaklik = NTC_GECERSIZ;
    if (adc >= ACIK_ESIK)
        return NTC_ACIK_DEVRE;
    if (adc <= KISA_ESIK + 8)
        return NTC_KISA_DEVRE;
    if (adc > adc_tablo[0] || adc < adc_tablo[TABLO_N - 1])
        return NTC_ARALIK_DISI;

    for (i = 0; i < TABLO_N - 1; i++)
        if (adc >= adc_tablo[i + 1])
            goto bulundu;
    return NTC_ARALIK_DISI;

bulundu:
    pay = (adc_tablo[i] - adc) * SIC_ADIM;
    payda = adc_tablo[i] - adc_tablo[i + 1];
    *sicaklik = ilk_sicaklik + i * SIC_ADIM + pay / payda;
    return NTC_TAMAM;
}

void ntc_suzgec_baslat(ntc_suzgec_t *s, uint8_t kaydirma)
{
    s->toplam = 0;
    s->kaydirma = kaydirma > AZAMI_KAYDIRMA ? AZAMI_KAYDIRMA : kaydirma;
    s->hazir = 0;
    s->hata_sayaci = 0;
}

int16_t ntc_suzgec_isle(ntc_suzgec_t *s, int16_t deger)
{
    if (deger == NTC_GECERSIZ) {
        if (s->hata_sayaci < 0xFFFF)
            s->hata_sayaci++;
        return s->hazir ? s->toplam >> s->kaydirma : NTC_GECERSIZ;
    }
    if (!s->hazir) {
        s->toplam = deger * (1 << s->kaydirma);
        s->hazir = 1;
        return deger;
    }
    s->toplam += deger - (s->toplam >> s->kaydirma);
    return s->toplam >> s->kaydirma;
}

const char *ntc_durum_metni(ntc_durum_t d)
{
    const char *m = "?";

    switch (d) {
    case NTC_TAMAM:
        m = "tamam";
        break;
    case NTC_ACIK_DEVRE:
        m = "acik devre";
        break;
    case NTC_KISA_DEVRE:
        m = "kisa devre";
        break;
    case NTC_ARALIK_DISI:
        m = "aralik disi";
    }
    return m;
}

uint8_t ntc_metne(int16_t sicaklik, char *tampon, uint8_t boyut)
{
    int n;

    if (boyut == 0)
        return 0;
    if (sicaklik == NTC_GECERSIZ)
        n = snprintf(tampon, boyut, "hata");
    else
        n = snprintf(tampon, boyut, "%s%d.%d", sicaklik < 0 ? "-" : "", abs(sicaklik) / 10, abs(sicaklik) % 10);
    if (n < 0 || n >= boyut) {
        tampon[0] = 0;
        return 0;
    }
    return n;
}
