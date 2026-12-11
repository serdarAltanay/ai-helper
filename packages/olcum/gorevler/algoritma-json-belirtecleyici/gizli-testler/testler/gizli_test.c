#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define TEST_AYRI_ZAMAN_ASIMI_SN 10
#include "json.h"
#include "test_ayri.h"

#define KAP 128
static json_belirtec_t b[KAP];

static int32_t ayir(const char *g, size_t n) { return json_ayristir(g, n, b, KAP, NULL); }
#define AYIR(m) ayir((m), sizeof(m) - 1u)

#define BELIRTEC(i, t, bs, sn, c, u)                                                               \
    do {                                                                                           \
        TEST_ESIT((int)(t), (int)b[i].tur);                                                        \
        TEST_ESIT((long)(bs), (long)b[i].bas);                                                     \
        TEST_ESIT((long)(sn), (long)b[i].son);                                                     \
        TEST_ESIT((long)(c), (long)b[i].cocuk);                                                    \
        TEST_ESIT((long)(u), (long)b[i].ust);                                                      \
    } while (0)

/* konum < 0: konuma bakılmaz */
static int hata_dene(const char *g, size_t n, int32_t kod, long konum)
{
    size_t k = 0x5A5Au;
    const int32_t r = json_ayristir(g, n, b, KAP, &k);
    if (r != kod || (konum >= 0 && k != (size_t)konum)) {
        printf("    giris \"");
        for (size_t i = 0; i < n; ++i) {
            const unsigned char c = (unsigned char)g[i];
            if (c >= 0x20u && c < 0x7Fu) {
                putchar(c);
            } else {
                printf("\\x%02X", c);
            }
        }
        printf("\": beklenen %ld@%ld, gelen %ld@%lu\n", (long)kod, konum, (long)r, (unsigned long)k);
        return 0;
    }
    /* sayma kipinde de aynı kod */
    if (json_ayristir(g, n, NULL, 0, NULL) != kod && kod != JSON_HATA_BELLEK) {
        printf("    sayma kipinde farkli sonuc\n");
        return 0;
    }
    return 1;
}
#define HATA(m, kod, konum) TEST_KONTROL(hata_dene((m), sizeof(m) - 1u, (kod), (konum)))

/* ---------------------------------------------------------------- testler */

static void skaler_kok(void)
{
    TEST_ESIT(1, AYIR("42"));
    BELIRTEC(0, JSON_SAYI, 0, 2, 0, -1);
    TEST_ESIT(1, AYIR("  -0.5e+10 \r\n"));
    BELIRTEC(0, JSON_SAYI, 2, 10, 0, -1);
    TEST_ESIT(1, AYIR("true"));
    BELIRTEC(0, JSON_DOGRU, 0, 4, 0, -1);
    TEST_ESIT(1, AYIR("\tfalse"));
    BELIRTEC(0, JSON_YANLIS, 1, 6, 0, -1);
    TEST_ESIT(1, AYIR("null "));
    BELIRTEC(0, JSON_BOS, 0, 4, 0, -1);
    TEST_ESIT(1, AYIR("\"ab\""));
    BELIRTEC(0, JSON_DIZGI, 1, 3, 0, -1);
    TEST_ESIT(1, AYIR("\"\""));
    BELIRTEC(0, JSON_DIZGI, 1, 1, 0, -1);
}

static void yapi(void)
{
    static const char m[] = "{\"a\": [1, 2, {\"b\": null}], \"c\": \"x\"}";
    TEST_ESIT(10, AYIR(m));
    BELIRTEC(0, JSON_NESNE, 0, 36, 2, -1);
    BELIRTEC(1, JSON_DIZGI, 2, 3, 0, 0);
    BELIRTEC(2, JSON_DIZI, 6, 25, 3, 0);
    BELIRTEC(3, JSON_SAYI, 7, 8, 0, 2);
    BELIRTEC(4, JSON_SAYI, 10, 11, 0, 2);
    BELIRTEC(5, JSON_NESNE, 13, 24, 1, 2);
    BELIRTEC(6, JSON_DIZGI, 15, 16, 0, 5);
    BELIRTEC(7, JSON_BOS, 19, 23, 0, 5);
    BELIRTEC(8, JSON_DIZGI, 28, 29, 0, 0);
    BELIRTEC(9, JSON_DIZGI, 33, 34, 0, 0);
}

static void bos_yapilar(void)
{
    TEST_ESIT(1, AYIR("[]"));
    BELIRTEC(0, JSON_DIZI, 0, 2, 0, -1);
    TEST_ESIT(1, AYIR("{ }"));
    BELIRTEC(0, JSON_NESNE, 0, 3, 0, -1);
    TEST_ESIT(3, AYIR("[[],{}]"));
    BELIRTEC(0, JSON_DIZI, 0, 7, 2, -1);
    BELIRTEC(1, JSON_DIZI, 1, 3, 0, 0);
    BELIRTEC(2, JSON_NESNE, 4, 6, 0, 0);
    TEST_ESIT(3, AYIR("{\"a\":{}}"));
    BELIRTEC(0, JSON_NESNE, 0, 8, 1, -1);
    BELIRTEC(1, JSON_DIZGI, 2, 3, 0, 0);
    BELIRTEC(2, JSON_NESNE, 5, 7, 0, 0);
}

static void sayilar(void)
{
    static const char m[] = "[0,-0,10,1.25,1e5,1E-5,-12.5e+3]";
    TEST_ESIT(8, AYIR(m));
    BELIRTEC(0, JSON_DIZI, 0, 32, 7, -1);
    BELIRTEC(1, JSON_SAYI, 1, 2, 0, 0);
    BELIRTEC(2, JSON_SAYI, 3, 5, 0, 0);
    BELIRTEC(3, JSON_SAYI, 6, 8, 0, 0);
    BELIRTEC(4, JSON_SAYI, 9, 13, 0, 0);
    BELIRTEC(5, JSON_SAYI, 14, 17, 0, 0);
    BELIRTEC(6, JSON_SAYI, 18, 22, 0, 0);
    BELIRTEC(7, JSON_SAYI, 23, 31, 0, 0);
    TEST_ESIT(3, AYIR("[1E+05,-0.0e-0]"));
    HATA("01", JSON_HATA_GECERSIZ, 1);
    HATA("-01", JSON_HATA_GECERSIZ, 2);
    HATA("-", JSON_HATA_EKSIK, 1);
    HATA("1.", JSON_HATA_EKSIK, 2);
    HATA("1e", JSON_HATA_EKSIK, 2);
    HATA("1e-", JSON_HATA_EKSIK, 3);
    HATA("1.]", JSON_HATA_GECERSIZ, 2);
    HATA("[.5]", JSON_HATA_GECERSIZ, 1);
    HATA("[+1]", JSON_HATA_GECERSIZ, 1);
    HATA("[1e]", JSON_HATA_GECERSIZ, 3);
    HATA("[1e+]", JSON_HATA_GECERSIZ, 4);
    HATA("[-a]", JSON_HATA_GECERSIZ, 2);
    HATA("[1.5.2]", JSON_HATA_GECERSIZ, 4);
    HATA("[00]", JSON_HATA_GECERSIZ, 2);
    HATA("[1 2]", JSON_HATA_GECERSIZ, 3);
    HATA("1e5x", JSON_HATA_GECERSIZ, 3);
    HATA("[1.e5]", JSON_HATA_GECERSIZ, 3);
}

static void dizgiler(void)
{
    TEST_ESIT(1, AYIR("\"\\\"\\\\\\/\\b\\f\\n\\r\\t\\u00e9\\uD83D\\uDE00\\u00E9\""));
    BELIRTEC(0, JSON_DIZGI, 1, 41, 0, -1);
    TEST_ESIT(1, AYIR("\"\\uDBFF\\uDFFF\""));
    TEST_ESIT(1, AYIR("\"\x7F\xC3\xBC\xFF\""));
    HATA("\"\\q\"", JSON_HATA_GECERSIZ, 2);
    HATA("\"\\u12G4\"", JSON_HATA_GECERSIZ, 5);
    HATA("\"a\nb\"", JSON_HATA_GECERSIZ, 2);
    HATA("\"a\x1F\"", JSON_HATA_GECERSIZ, 2);
    HATA("\"a\0\"", JSON_HATA_GECERSIZ, 2);
    HATA("\"abc", JSON_HATA_EKSIK, 4);
    HATA("\"\\", JSON_HATA_EKSIK, 2);
    HATA("\"\\u12", JSON_HATA_EKSIK, 5);
    HATA("\"\\uD83D", JSON_HATA_EKSIK, 7);
    HATA("\"\\uD800\"", JSON_HATA_GECERSIZ, -1);
    HATA("\"\\uDC00\"", JSON_HATA_GECERSIZ, -1);
    HATA("\"\\uD800\\u0041\"", JSON_HATA_GECERSIZ, -1);
    HATA("\"\\uD800\\n\"", JSON_HATA_GECERSIZ, -1);
    HATA("\"\\uDFFF\\uD800\"", JSON_HATA_GECERSIZ, -1);
    HATA("[\"a\"\"b\"]", JSON_HATA_GECERSIZ, 4);
}

static void yapi_hatalari(void)
{
    HATA("[1,]", JSON_HATA_GECERSIZ, 3);
    HATA("[,1]", JSON_HATA_GECERSIZ, 1);
    HATA("[1,,2]", JSON_HATA_GECERSIZ, 3);
    HATA("{\"a\" 1}", JSON_HATA_GECERSIZ, 5);
    HATA("{\"a\":}", JSON_HATA_GECERSIZ, 5);
    HATA("{\"a\"::1}", JSON_HATA_GECERSIZ, 5);
    HATA("{1:2}", JSON_HATA_GECERSIZ, 1);
    HATA("{\"a\":1,}", JSON_HATA_GECERSIZ, 7);
    HATA("{\"a\":1 \"b\":2}", JSON_HATA_GECERSIZ, 7);
    HATA("[1}", JSON_HATA_GECERSIZ, 2);
    HATA("{\"a\":1]", JSON_HATA_GECERSIZ, 6);
    HATA("[{]", JSON_HATA_GECERSIZ, 2);
    HATA("[\"a\":1]", JSON_HATA_GECERSIZ, 4);
    HATA("[1] [2]", JSON_HATA_GECERSIZ, 4);
    HATA("{}x", JSON_HATA_GECERSIZ, 2);
    HATA("]", JSON_HATA_GECERSIZ, 0);
    HATA("", JSON_HATA_EKSIK, 0);
    HATA("  \n", JSON_HATA_EKSIK, 3);
    HATA("[1,2", JSON_HATA_EKSIK, 4);
    HATA("{\"a\":", JSON_HATA_EKSIK, 5);
    HATA("{\"a\"", JSON_HATA_EKSIK, 4);
    HATA("tru", JSON_HATA_EKSIK, 3);
    HATA("trUe", JSON_HATA_GECERSIZ, 2);
    HATA("nulll", JSON_HATA_GECERSIZ, 4);
    HATA("[true false]", JSON_HATA_GECERSIZ, 6);
    HATA("\v1", JSON_HATA_GECERSIZ, 0);
}

static void bellek_ve_sayma(void)
{
    size_t k = 0;
    TEST_ESIT(3, json_ayristir("[1,2]", 5, b, 3, &k));
    TEST_ESIT(JSON_HATA_BELLEK, json_ayristir("[1,2]", 5, b, 2, &k));
    TEST_ESIT(3u, k);
    TEST_ESIT(JSON_HATA_BELLEK, json_ayristir("  [1]", 5, b, 0, &k));
    TEST_ESIT(2u, k);
    TEST_ESIT(JSON_HATA_BELLEK, json_ayristir("{\"ab\":1}", 8, b, 1, &k));
    TEST_ESIT(1u, k);
    TEST_ESIT(JSON_HATA_BELLEK, json_ayristir("[1,2,x]", 7, b, 2, &k)); /* ilk hata önce gelir */
    TEST_ESIT(3u, k);
    TEST_ESIT(JSON_HATA_GECERSIZ, json_ayristir("[1,x,2]", 7, b, 2, &k));
    TEST_ESIT(3u, k);
    static const char m[] = "{\"a\": [1, 2, {\"b\": null}], \"c\": \"x\"}";
    TEST_ESIT(10, json_ayristir(m, sizeof m - 1u, NULL, 0, NULL));
    TEST_ESIT(10, json_ayristir(m, sizeof m - 1u, NULL, 3, &k));
    TEST_ESIT(JSON_HATA_GECERSIZ, json_ayristir("[1,]", 4, NULL, 0, &k));
    TEST_ESIT(3u, k);
    TEST_ESIT(JSON_HATA_EKSIK, json_ayristir("[1,", 3, b, KAP, NULL)); /* hata_konumu NULL olabilir */
}

static void derinlik(void)
{
    char m[200];
    size_t n = 0;
    for (int i = 0; i < 32; ++i) {
        m[n++] = '[';
    }
    for (int i = 0; i < 32; ++i) {
        m[n++] = ']';
    }
    TEST_ESIT(32, ayir(m, n));
    TEST_ESIT(30, b[31].ust);
    TEST_ESIT(63, (long)b[1].son);
    n = 0;
    for (int i = 0; i < 33; ++i) {
        m[n++] = '[';
    }
    for (int i = 0; i < 33; ++i) {
        m[n++] = ']';
    }
    size_t k = 0;
    TEST_ESIT(JSON_HATA_DERINLIK, json_ayristir(m, n, b, KAP, &k));
    TEST_ESIT(32u, k);
    /* kapanan kaplar derinliği azaltır */
    n = 0;
    for (int tekrar = 0; tekrar < 3; ++tekrar) {
        m[n++] = tekrar == 0 ? '[' : ',';
        for (int i = 0; i < 31; ++i) {
            m[n++] = '[';
        }
        for (int i = 0; i < 31; ++i) {
            m[n++] = ']';
        }
    }
    m[n++] = ']';
    TEST_ESIT(1 + 3 * 31, ayir(m, n));
    TEST_ESIT(3, (long)b[0].cocuk);
    /* nesnelerle */
    n = 0;
    for (int i = 0; i < 33; ++i) {
        memcpy(&m[n], "{\"a\":", 5);
        n += 5;
    }
    TEST_ESIT(JSON_HATA_DERINLIK, json_ayristir(m, n, b, KAP, &k));
    TEST_ESIT(160u, k);
}

static void uzunluk_siniri(void)
{
    static const char m[] = "[1,2]xyz";
    TEST_ESIT(3, ayir(m, 5));
    size_t k = 0;
    TEST_ESIT(JSON_HATA_EKSIK, json_ayristir(m, 4, b, KAP, &k));
    TEST_ESIT(4u, k);
    TEST_ESIT(JSON_HATA_EKSIK, json_ayristir(m, 0, b, KAP, &k));
    TEST_ESIT(0u, k);
    TEST_ESIT(1, ayir("12", 1));
    BELIRTEC(0, JSON_SAYI, 0, 1, 0, -1);
    HATA("[1]\0", JSON_HATA_GECERSIZ, 3);
    TEST_ESIT(JSON_HATA_EKSIK, json_ayristir("\"ab\"", 3, b, KAP, &k));
    TEST_ESIT(3u, k);
}

static void dizgi_cozme(void)
{
    char c[32];
    static const char m[] = "\"a\\u00e9\\u20AC\\uD83D\\uDE00\\n\"";
    TEST_ESIT(1, AYIR(m));
    TEST_ESIT(11, json_dizgi_coz(m, &b[0], c, 12));
    TEST_BELLEK("a\xC3\xA9\xE2\x82\xAC\xF0\x9F\x98\x80\n", c, 12);
    TEST_ESIT(-1, json_dizgi_coz(m, &b[0], c, 11));

    static const char s[] = "\"\\u0000x\"";
    TEST_ESIT(1, AYIR(s));
    TEST_ESIT(2, json_dizgi_coz(s, &b[0], c, sizeof c));
    TEST_BELLEK("\0x\0", c, 3);

    static const char t[] = "\"\\u07FF\\u0800\\u0080\\u007F\\uDBFF\\uDFFF\"";
    TEST_ESIT(1, AYIR(t));
    TEST_ESIT(12, json_dizgi_coz(t, &b[0], c, sizeof c));
    TEST_BELLEK("\xDF\xBF\xE0\xA0\x80\xC2\x80\x7F\xF4\x8F\xBF\xBF", c, 13);

    static const char u[] = "[\"\\\"\\\\\\/\\b\\f\\r\\t\xC3\xBC\", 5, \"\"]";
    TEST_ESIT(4, AYIR(u));
    TEST_ESIT(9, json_dizgi_coz(u, &b[1], c, sizeof c));
    TEST_BELLEK("\"\\/\b\f\r\t\xC3\xBC", c, 10);
    TEST_ESIT(-2, json_dizgi_coz(u, &b[2], c, sizeof c));
    TEST_ESIT(-2, json_dizgi_coz(u, &b[0], c, sizeof c));
    TEST_ESIT(0, json_dizgi_coz(u, &b[3], c, 1));
    TEST_ESIT(0, c[0]);
    TEST_ESIT(-1, json_dizgi_coz(u, &b[3], c, 0));
}

static void buyuk_belge(void)
{
    const int adet = 100000;
    char *m = (char *)malloc((size_t)adet * 64u + 16u);
    TEST_KONTROL(m != NULL);
    if (m == NULL) {
        return;
    }
    size_t n = 0;
    m[n++] = '[';
    for (int i = 0; i < adet; ++i) {
        n += (size_t)sprintf(&m[n], "%s{\"id\":%d,\"ad\":\"s%d\\n\",\"v\":[%d,%d.5,true,null]}", i ? "," : "", i, i,
                             -i, i);
    }
    m[n++] = ']';
    const size_t beklenen = 1u + (size_t)adet * 11u;
    json_belirtec_t *t = (json_belirtec_t *)malloc(beklenen * sizeof *t);
    TEST_KONTROL(t != NULL);
    if (t == NULL) {
        free(m);
        return;
    }
    TEST_ESIT((long)beklenen, (long)json_ayristir(m, n, NULL, 0, NULL));
    TEST_ESIT((long)beklenen, (long)json_ayristir(m, n, t, beklenen, NULL));
    TEST_ESIT(JSON_HATA_BELLEK, json_ayristir(m, n, t, beklenen - 1u, NULL));
    TEST_ESIT((long)beklenen, (long)json_ayristir(m, n, t, beklenen, NULL));
    TEST_ESIT((long)adet, (long)t[0].cocuk);
    TEST_ESIT((long)n, (long)t[0].son);
    int hata = 0;
    for (int i = 0; i < adet && !hata; ++i) {
        const size_t o = 1u + (size_t)i * 11u;
        if (t[o].tur != JSON_NESNE || t[o].cocuk != 3u || t[o].ust != 0 || t[o + 6u].tur != JSON_DIZI ||
            t[o + 6u].cocuk != 4u || t[o + 10u].ust != (int32_t)(o + 6u) || t[o + 10u].tur != JSON_BOS ||
            t[o + 5u].ust != (int32_t)o) {
            hata = i + 1;
        }
    }
    TEST_ESIT(0, hata);
    char c[16];
    const size_t son = 1u + (size_t)(adet - 1) * 11u;
    TEST_ESIT(7, json_dizgi_coz(m, &t[son + 4u], c, sizeof c));
    TEST_METIN("s99999\n", c);
    free(t);
    free(m);
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(skaler_kok),      TEST_AYRI(yapi),           TEST_AYRI(bos_yapilar),
    TEST_AYRI(sayilar),         TEST_AYRI(dizgiler),       TEST_AYRI(yapi_hatalari),
    TEST_AYRI(bellek_ve_sayma), TEST_AYRI(derinlik),       TEST_AYRI(uzunluk_siniri),
    TEST_AYRI(dizgi_cozme),     TEST_AYRI(buyuk_belge),
};

int main(int argc, char **argv) { return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER)); }
