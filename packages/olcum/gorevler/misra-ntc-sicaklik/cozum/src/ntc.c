#include "ntc.h"

#define TABLO_N (17U)
#define ACIK_ESIK (4050U)
#define KISA_ESIK (40U)
#define SIC_ADIM (100)
#define ILK_SICAKLIK (-400)
#define AZAMI_KAYDIRMA (8U)
#define METIN_AZAMI (8U)

/* 2^kaydirma; kaydirma <= AZAMI_KAYDIRMA */
static int32_t bolen(uint8_t kaydirma)
{
    int32_t b = 1;
    uint8_t k;

    for (k = 0U; k < kaydirma; k++) {
        b *= 2;
    }
    return b;
}

/* floor(pay / 2^kaydirma), işaretli sayı kaydırmadan */
static int32_t taban_bol(int32_t pay, uint8_t kaydirma)
{
    const int32_t b = bolen(kaydirma);
    int32_t bolum = pay / b;

    if (((pay % b) != 0) && (pay < 0)) {
        bolum--;
    }
    return bolum;
}

ntc_durum_t ntc_donustur(uint16_t adc, int16_t *sicaklik)
{
    /* -40 °C'den +120 °C'ye 10 °C aralıklarla ADC değerleri (azalan) */
    static const uint16_t adc_tablo[TABLO_N] = {
        3996U, 3900U, 3740U, 3495U, 3156U, 2738U, 2278U, 1825U, 1419U,
        1081U, 815U,  613U,  462U,  350U,  267U,  206U,  160U,
    };
    ntc_durum_t durum;

    *sicaklik = NTC_GECERSIZ;
    if (adc >= ACIK_ESIK) {
        durum = NTC_ACIK_DEVRE;
    } else if (adc <= KISA_ESIK) {
        durum = NTC_KISA_DEVRE;
    } else if ((adc > adc_tablo[0]) || (adc < adc_tablo[TABLO_N - 1U])) {
        durum = NTC_ARALIK_DISI;
    } else {
        uint32_t i = 0U;
        int32_t pay;
        int32_t payda;

        while ((i < (TABLO_N - 2U)) && (adc < adc_tablo[i + 1U])) {
            i++;
        }
        pay = ((int32_t)adc_tablo[i] - (int32_t)adc) * SIC_ADIM;
        payda = (int32_t)adc_tablo[i] - (int32_t)adc_tablo[i + 1U];
        *sicaklik = (int16_t)(ILK_SICAKLIK + ((int32_t)i * SIC_ADIM) + (pay / payda));
        durum = NTC_TAMAM;
    }
    return durum;
}

void ntc_suzgec_baslat(ntc_suzgec_t *s, uint8_t kaydirma)
{
    s->toplam = 0;
    if (kaydirma > AZAMI_KAYDIRMA) {
        s->kaydirma = (uint8_t)AZAMI_KAYDIRMA;
    } else {
        s->kaydirma = kaydirma;
    }
    s->hazir = false;
    s->hata_sayaci = 0U;
}

int16_t ntc_suzgec_isle(ntc_suzgec_t *s, int16_t deger)
{
    int16_t cikti;

    if (deger == NTC_GECERSIZ) {
        if (s->hata_sayaci < UINT16_MAX) {
            s->hata_sayaci++;
        }
        if (s->hazir) {
            cikti = (int16_t)taban_bol(s->toplam, s->kaydirma);
        } else {
            cikti = NTC_GECERSIZ;
        }
    } else if (!s->hazir) {
        s->toplam = (int32_t)deger * bolen(s->kaydirma);
        s->hazir = true;
        cikti = deger;
    } else {
        s->toplam += (int32_t)deger - taban_bol(s->toplam, s->kaydirma);
        cikti = (int16_t)taban_bol(s->toplam, s->kaydirma);
    }
    return cikti;
}

const char *ntc_durum_metni(ntc_durum_t d)
{
    const char *m;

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
        break;
    default:
        m = "?";
        break;
    }
    return m;
}

uint8_t ntc_metne(int16_t sicaklik, char *tampon, uint8_t boyut)
{
    static const char rakamlar[] = "0123456789";
    static const char hata[] = "hata";
    char gecici[METIN_AZAMI];
    uint8_t n = 0U;
    uint8_t sonuc = 0U;

    if (sicaklik == NTC_GECERSIZ) {
        while (hata[n] != '\0') {
            gecici[n] = hata[n];
            n++;
        }
    } else {
        char ters[5];
        uint8_t r = 0U;
        uint16_t mutlak;
        uint16_t tam;

        if (sicaklik < 0) {
            mutlak = (uint16_t)(-(int32_t)sicaklik);
            gecici[n] = '-';
            n++;
        } else {
            mutlak = (uint16_t)sicaklik;
        }
        tam = mutlak / 10U;
        do {
            ters[r] = rakamlar[tam % 10U];
            r++;
            tam /= 10U;
        } while (tam > 0U);
        while (r > 0U) {
            r--;
            gecici[n] = ters[r];
            n++;
        }
        gecici[n] = '.';
        n++;
        gecici[n] = rakamlar[mutlak % 10U];
        n++;
    }

    if (boyut > 0U) {
        if (n < boyut) {
            uint8_t i;

            for (i = 0U; i < n; i++) {
                tampon[i] = gecici[i];
            }
            tampon[n] = '\0';
            sonuc = n;
        } else {
            tampon[0] = '\0';
        }
    }
    return sonuc;
}
