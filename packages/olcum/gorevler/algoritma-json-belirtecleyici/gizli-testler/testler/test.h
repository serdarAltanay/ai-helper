/*
 * test.h - olcum gorev seti icin tek basliklik test cercevesi (C11 ve C++20).
 *
 * Kullanim:
 *   #include "test.h"
 *   static void toplama(void) { TEST_ESIT(4, 2 + 2); }
 *   int main(void) { TEST_CALISTIR(toplama); return TEST_SONUC(); }
 *
 * Cikti bicimi (puanlayici bunu okur):
 *   TEST <ad> GECTI | TEST <ad> KALDI     her test icin bir satir
 *   SONUC <gecen>/<toplam>                en sonda
 * Basarisiz kontroller "  hata: dosya:satir: ..." satiriyla aciklanir.
 * TEST_SONUC() hepsi gectiyse 0, degilse 1 dondurur.
 *
 * Her satirdan sonra stdout bosaltilir; bir test cokerse o ana kadarki satirlar kalir.
 * Windows'ta cokme/abort hata penceresi acmaz (olcum gozetimsiz calisir).
 */
#ifndef OLCUM_TEST_H
#define OLCUM_TEST_H

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#if defined(_WIN32)
#ifdef __cplusplus
extern "C" {
#endif
__declspec(dllimport) unsigned int __stdcall SetErrorMode(unsigned int kip);
#ifdef __cplusplus
}
#endif
#endif

#if defined(__GNUC__) || defined(__clang__)
#define TEST__KULLANILMAYABILIR __attribute__((unused))
#else
#define TEST__KULLANILMAYABILIR
#endif

static int test__gecen = 0;
static int test__toplam = 0;
static int test__kaldi = 0;
static int test__hazir = 0;
static int test__hata_sayisi = 0;

/* Bir testte en fazla 10 hata satiri yazilir; gerisi sayilir ama yazilmaz. */
static TEST__KULLANILMAYABILIR int test__yaz_mi(void)
{
    test__kaldi = 1;
    test__hata_sayisi++;
    if (test__hata_sayisi == 11) {
        printf("  ... (bu testte daha fazla hata var, yazilmadi)\n");
        fflush(stdout);
    }
    return test__hata_sayisi <= 10;
}

static TEST__KULLANILMAYABILIR void test__hazirla(void)
{
    if (test__hazir) {
        return;
    }
    test__hazir = 1;
#if defined(_WIN32)
    /* SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX */
    (void)SetErrorMode(0x0001u | 0x0002u | 0x8000u);
#if defined(_MSC_VER) || defined(_UCRT)
    (void)_set_abort_behavior(0, 0x1u | 0x2u);
#endif
#endif
}

static TEST__KULLANILMAYABILIR void test__hata(const char *dosya, int satir, const char *metin)
{
    if (!test__yaz_mi()) {
        return;
    }
    printf("  hata: %s:%d: %s\n", dosya, satir, metin);
    fflush(stdout);
}

static TEST__KULLANILMAYABILIR void test__hata_sayi(const char *dosya, int satir, const char *metin,
                                                     long long beklenen, long long gelen)
{
    if (!test__yaz_mi()) {
        return;
    }
    printf("  hata: %s:%d: %s (beklenen %lld, gelen %lld)\n", dosya, satir, metin, beklenen, gelen);
    fflush(stdout);
}

static TEST__KULLANILMAYABILIR void test__hata_isaretsiz(const char *dosya, int satir, const char *metin,
                                                          unsigned long long beklenen,
                                                          unsigned long long gelen)
{
    if (!test__yaz_mi()) {
        return;
    }
    printf("  hata: %s:%d: %s (beklenen 0x%llX, gelen 0x%llX)\n", dosya, satir, metin, beklenen, gelen);
    fflush(stdout);
}

static TEST__KULLANILMAYABILIR void test__hata_ondalik(const char *dosya, int satir, const char *metin,
                                                        double beklenen, double gelen)
{
    if (!test__yaz_mi()) {
        return;
    }
    printf("  hata: %s:%d: %s (beklenen %.9g, gelen %.9g)\n", dosya, satir, metin, beklenen, gelen);
    fflush(stdout);
}

static TEST__KULLANILMAYABILIR void test__hata_metin(const char *dosya, int satir, const char *metin,
                                                      const char *beklenen, const char *gelen)
{
    if (!test__yaz_mi()) {
        return;
    }
    printf("  hata: %s:%d: %s (beklenen \"%s\", gelen \"%s\")\n", dosya, satir, metin,
           beklenen ? beklenen : "(null)", gelen ? gelen : "(null)");
    fflush(stdout);
}

static TEST__KULLANILMAYABILIR void test__calistir(const char *ad, void (*fn)(void))
{
    test__hazirla();
    test__kaldi = 0;
    test__hata_sayisi = 0;
    fn();
    test__toplam++;
    if (!test__kaldi) {
        test__gecen++;
    }
    printf("TEST %s %s\n", ad, test__kaldi ? "KALDI" : "GECTI");
    fflush(stdout);
}

static TEST__KULLANILMAYABILIR int test__sonuc(void)
{
    printf("SONUC %d/%d\n", test__gecen, test__toplam);
    fflush(stdout);
    return (test__gecen == test__toplam && test__toplam > 0) ? 0 : 1;
}

/* Kosul dogru olmali. */
#define TEST_KONTROL(kosul)                                                                        \
    do {                                                                                           \
        if (!(kosul)) {                                                                            \
            test__hata(__FILE__, __LINE__, #kosul);                                                \
        }                                                                                          \
    } while (0)

/* Isaretli tamsayi esitligi. */
#define TEST_ESIT(beklenen, gelen)                                                                 \
    do {                                                                                           \
        long long test__b = (long long)(beklenen);                                                 \
        long long test__g = (long long)(gelen);                                                    \
        if (test__b != test__g) {                                                                  \
            test__hata_sayi(__FILE__, __LINE__, #gelen " == " #beklenen, test__b, test__g);        \
        }                                                                                          \
    } while (0)

/* Isaretsiz tamsayi esitligi (onaltilik yazilir; register degerleri icin). */
#define TEST_ESIT_HEX(beklenen, gelen)                                                             \
    do {                                                                                           \
        unsigned long long test__b = (unsigned long long)(beklenen);                               \
        unsigned long long test__g = (unsigned long long)(gelen);                                  \
        if (test__b != test__g) {                                                                  \
            test__hata_isaretsiz(__FILE__, __LINE__, #gelen " == " #beklenen, test__b, test__g);   \
        }                                                                                          \
    } while (0)

/* Ondalik yakinlik: |beklenen - gelen| <= tolerans. */
#define TEST_YAKIN(beklenen, gelen, tolerans)                                                      \
    do {                                                                                           \
        double test__b = (double)(beklenen);                                                       \
        double test__g = (double)(gelen);                                                          \
        double test__f = test__b - test__g;                                                        \
        if (test__f < 0) {                                                                         \
            test__f = -test__f;                                                                    \
        }                                                                                          \
        if (!(test__f <= (double)(tolerans))) {                                                    \
            test__hata_ondalik(__FILE__, __LINE__, #gelen " ~ " #beklenen, test__b, test__g);      \
        }                                                                                          \
    } while (0)

/* C dizgisi esitligi. */
#define TEST_METIN(beklenen, gelen)                                                                \
    do {                                                                                           \
        const char *test__b = (beklenen);                                                          \
        const char *test__g = (gelen);                                                             \
        if (test__b == NULL || test__g == NULL || strcmp(test__b, test__g) != 0) {                 \
            test__hata_metin(__FILE__, __LINE__, #gelen " == " #beklenen, test__b, test__g);       \
        }                                                                                          \
    } while (0)

/* Bellek bolgesi esitligi. */
#define TEST_BELLEK(beklenen, gelen, uzunluk)                                                      \
    do {                                                                                           \
        if (memcmp((beklenen), (gelen), (uzunluk)) != 0) {                                         \
            test__hata(__FILE__, __LINE__, "memcmp(" #beklenen ", " #gelen ") != 0");              \
        }                                                                                          \
    } while (0)

#define TEST_CALISTIR(fn) test__calistir(#fn, fn)
#define TEST_SONUC() test__sonuc()

#endif /* OLCUM_TEST_H */
