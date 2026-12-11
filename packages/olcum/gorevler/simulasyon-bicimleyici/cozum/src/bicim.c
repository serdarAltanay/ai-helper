#include "bicim.h"

#include <stdbool.h>
#include <stdint.h>

typedef struct {
    char *hedef;
    size_t boyut;
    size_t n; /* yazılması gereken toplam */
} cikti_t;

static void koy(cikti_t *c, char ch)
{
    if (c->boyut > 0u && c->n + 1u < c->boyut) {
        c->hedef[c->n] = ch;
    }
    c->n++;
}

static void tekrar(cikti_t *c, char ch, int adet)
{
    for (int i = 0; i < adet; ++i) {
        koy(c, ch);
    }
}

/* 64 bit / 10, yalnız 32 bitlik bölmeyle (libc ve __aeabi_uldivmod yok). */
static uint32_t onla_bol(uint64_t *deger)
{
    const uint32_t ust = (uint32_t)(*deger >> 32);
    const uint32_t alt = (uint32_t)*deger;
    const uint32_t q_ust = ust / 10u;
    uint32_t r = ust % 10u;
    const uint32_t x = (r << 16) | (alt >> 16);
    const uint32_t q1 = x / 10u;
    r = x % 10u;
    const uint32_t y = (r << 16) | (alt & 0xFFFFu);
    const uint32_t q0 = y / 10u;
    r = y % 10u;
    *deger = ((uint64_t)q_ust << 32) | ((uint64_t)q1 << 16) | (uint64_t)q0;
    return r;
}

static int rakamlara(uint64_t u, unsigned taban, bool buyuk, char *tampon)
{
    static const char kucukler[] = "0123456789abcdef";
    static const char buyukler[] = "0123456789ABCDEF";
    const char *const rakam = buyuk ? buyukler : kucukler;
    int n = 0;
    do {
        uint32_t d;
        if (taban == 16u) {
            d = (uint32_t)(u & 0xFu);
            u >>= 4;
        } else {
            d = onla_bol(&u);
        }
        tampon[n++] = rakam[d];
    } while (u != 0u);
    return n; /* ters sırada */
}

static void alan_yaz(cikti_t *c, const char *on, int on_n, const char *govde_ters, int govde_n, const char *metin,
                     int metin_n, int genislik, bool sola, bool sifir)
{
    const int uzunluk = on_n + govde_n + metin_n;
    const int dolgu = genislik > uzunluk ? genislik - uzunluk : 0;
    if (!sola && !sifir) {
        tekrar(c, ' ', dolgu);
    }
    for (int i = 0; i < on_n; ++i) {
        koy(c, on[i]);
    }
    if (!sola && sifir) {
        tekrar(c, '0', dolgu);
    }
    for (int i = govde_n - 1; i >= 0; --i) {
        koy(c, govde_ters[i]);
    }
    for (int i = 0; i < metin_n; ++i) {
        koy(c, metin[i]);
    }
    if (sola) {
        tekrar(c, ' ', dolgu);
    }
}

int vbicimle(char *hedef, size_t boyut, const char *bicim, va_list ap)
{
    cikti_t c = {hedef, boyut, 0u};
    const char *p = bicim;

    while (*p != '\0') {
        if (*p != '%') {
            koy(&c, *p++);
            continue;
        }
        const char *const bas = p++;
        bool sola = false;
        bool sifir = false;
        for (;; ++p) {
            if (*p == '-') {
                sola = true;
            } else if (*p == '0') {
                sifir = true;
            } else {
                break;
            }
        }
        int genislik = 0;
        if (*p == '*') {
            genislik = va_arg(ap, int);
            if (genislik < 0) {
                sola = true;
                genislik = (genislik == INT32_MIN) ? INT32_MAX : -genislik;
            }
            ++p;
        } else {
            while (*p >= '0' && *p <= '9') {
                genislik = genislik * 10 + (*p - '0');
                ++p;
            }
        }
        int uzun = 0;
        if (*p == 'l') {
            uzun = 1;
            ++p;
            if (*p == 'l') {
                uzun = 2;
                ++p;
            }
        }
        if (sola) {
            sifir = false;
        }
        char tampon[24];
        const char ch = *p;
        switch (ch) {
        case 'd':
        case 'i': {
            const int64_t v = (uzun == 2) ? va_arg(ap, long long) : (uzun == 1) ? (int64_t)va_arg(ap, long) : (int64_t)va_arg(ap, int);
            const uint64_t u = (v < 0) ? (uint64_t)0u - (uint64_t)v : (uint64_t)v;
            const int n = rakamlara(u, 10u, false, tampon);
            alan_yaz(&c, "-", v < 0 ? 1 : 0, tampon, n, "", 0, genislik, sola, sifir);
            ++p;
            break;
        }
        case 'u':
        case 'x':
        case 'X': {
            const uint64_t u = (uzun == 2) ? va_arg(ap, unsigned long long)
                               : (uzun == 1) ? (uint64_t)va_arg(ap, unsigned long)
                                             : (uint64_t)va_arg(ap, unsigned int);
            const int n = rakamlara(u, ch == 'u' ? 10u : 16u, ch == 'X', tampon);
            alan_yaz(&c, "", 0, tampon, n, "", 0, genislik, sola, sifir);
            ++p;
            break;
        }
        case 'p': {
            const uint32_t u = (uint32_t)(uintptr_t)va_arg(ap, void *);
            char ters[8];
            for (int i = 0; i < 8; ++i) {
                ters[i] = "0123456789abcdef"[(u >> (4 * i)) & 0xFu];
            }
            alan_yaz(&c, "0x", 2, ters, 8, "", 0, genislik, sola, sifir);
            ++p;
            break;
        }
        case 'c': {
            const char k = (char)va_arg(ap, int);
            alan_yaz(&c, "", 0, "", 0, &k, 1, genislik, sola, false);
            ++p;
            break;
        }
        case 's': {
            const char *s = va_arg(ap, const char *);
            if (s == NULL) {
                s = "(null)";
            }
            int n = 0;
            while (s[n] != '\0') {
                ++n;
            }
            alan_yaz(&c, "", 0, "", 0, s, n, genislik, sola, false);
            ++p;
            break;
        }
        case '%':
            koy(&c, '%');
            ++p;
            break;
        case '\0':
            koy(&c, '%'); /* sonda yalnız '%' */
            p = bas + 1;
            while (*p != '\0') {
                koy(&c, *p++);
            }
            break;
        default:
            /* tanınmayan dönüşüm: belirteci aynen yaz */
            for (const char *q = bas; q <= p; ++q) {
                koy(&c, *q);
            }
            ++p;
            break;
        }
    }
    if (boyut > 0u) {
        hedef[(c.n < boyut) ? c.n : boyut - 1u] = '\0';
    }
    return (int)c.n;
}

int bicimle(char *hedef, size_t boyut, const char *bicim, ...)
{
    va_list ap;
    va_start(ap, bicim);
    const int n = vbicimle(hedef, boyut, bicim, ap);
    va_end(ap);
    return n;
}
