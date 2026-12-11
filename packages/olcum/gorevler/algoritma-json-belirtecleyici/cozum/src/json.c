#include "json.h"

#include <stdbool.h>

typedef enum {
    D_DEGER,              /* değer bekleniyor (kök, ',' ya da ':' sonrası) */
    D_DEGER_VEYA_KAPAT,   /* '[' sonrası */
    D_ANAHTAR,            /* nesnede ',' sonrası */
    D_ANAHTAR_VEYA_KAPAT, /* '{' sonrası */
    D_IKI_NOKTA,
    D_VIRGUL_VEYA_KAPAT,
    D_SON
} durum_t;

typedef struct {
    const unsigned char *g;
    size_t n;
    json_belirtec_t *b;
    size_t kap;
    size_t adet;
    size_t *hata_konumu;
    size_t derinlik;
    bool nesne_mi[JSON_AZAMI_DERINLIK];
    int32_t indeks[JSON_AZAMI_DERINLIK];
} ayristirici_t;

static int32_t hata(const ayristirici_t *a, int32_t kod, size_t konum)
{
    if (a->hata_konumu != NULL) {
        *a->hata_konumu = konum;
    }
    return kod;
}

static bool bosluk(unsigned char c) { return c == ' ' || c == '\t' || c == '\n' || c == '\r'; }
static bool rakam(unsigned char c) { return c >= '0' && c <= '9'; }

static int onaltilik(unsigned char c)
{
    if (c >= '0' && c <= '9') {
        return c - '0';
    }
    if (c >= 'a' && c <= 'f') {
        return c - 'a' + 10;
    }
    if (c >= 'A' && c <= 'F') {
        return c - 'A' + 10;
    }
    return -1;
}

/* Yeni belirteç; konum BELLEK hatasında bildirilecek bayt. */
static int32_t belirtec_ac(ayristirici_t *a, json_tur_t tur, size_t konum, int32_t *indeks)
{
    if (a->b != NULL) {
        if (a->adet >= a->kap) {
            return hata(a, JSON_HATA_BELLEK, konum);
        }
        json_belirtec_t *t = &a->b[a->adet];
        t->tur = tur;
        t->bas = (uint32_t)konum;
        t->son = (uint32_t)konum;
        t->cocuk = 0u;
        t->ust = a->derinlik > 0u ? a->indeks[a->derinlik - 1u] : -1;
    }
    *indeks = (int32_t)a->adet;
    a->adet++;
    return 0;
}

static void sinir_yaz(ayristirici_t *a, int32_t indeks, size_t bas, size_t son)
{
    if (a->b != NULL) {
        a->b[indeks].bas = (uint32_t)bas;
        a->b[indeks].son = (uint32_t)son;
    }
}

static int32_t hex4(const ayristirici_t *a, size_t k, uint32_t *deger)
{
    uint32_t v = 0u;
    for (size_t t = 0; t < 4u; ++t) {
        if (k + t >= a->n) {
            return hata(a, JSON_HATA_EKSIK, a->n);
        }
        const int d = onaltilik(a->g[k + t]);
        if (d < 0) {
            return hata(a, JSON_HATA_GECERSIZ, k + t);
        }
        v = (v << 4) | (uint32_t)d;
    }
    *deger = v;
    return 0;
}

/* i açılış tırnağı; *kapanis kapanış tırnağının konumu. */
static int32_t dizgi_tara(const ayristirici_t *a, size_t i, size_t *kapanis)
{
    size_t j = i + 1u;
    for (;;) {
        if (j >= a->n) {
            return hata(a, JSON_HATA_EKSIK, a->n);
        }
        unsigned char c = a->g[j];
        if (c == '"') {
            *kapanis = j;
            return 0;
        }
        if (c < 0x20u) {
            return hata(a, JSON_HATA_GECERSIZ, j);
        }
        if (c != '\\') {
            ++j;
            continue;
        }
        ++j;
        if (j >= a->n) {
            return hata(a, JSON_HATA_EKSIK, a->n);
        }
        c = a->g[j];
        if (c != 'u') {
            if (c == '"' || c == '\\' || c == '/' || c == 'b' || c == 'f' || c == 'n' || c == 'r' || c == 't') {
                ++j;
                continue;
            }
            return hata(a, JSON_HATA_GECERSIZ, j);
        }
        uint32_t v;
        int32_t r = hex4(a, j + 1u, &v);
        if (r != 0) {
            return r;
        }
        const size_t ilk_hex = j + 1u;
        j += 5u;
        if (v >= 0xDC00u && v <= 0xDFFFu) {
            return hata(a, JSON_HATA_GECERSIZ, ilk_hex);
        }
        if (v >= 0xD800u && v <= 0xDBFFu) {
            if (j >= a->n) {
                return hata(a, JSON_HATA_EKSIK, a->n);
            }
            if (a->g[j] != '\\') {
                return hata(a, JSON_HATA_GECERSIZ, j);
            }
            if (j + 1u >= a->n) {
                return hata(a, JSON_HATA_EKSIK, a->n);
            }
            if (a->g[j + 1u] != 'u') {
                return hata(a, JSON_HATA_GECERSIZ, j + 1u);
            }
            uint32_t alt;
            r = hex4(a, j + 2u, &alt);
            if (r != 0) {
                return r;
            }
            if (alt < 0xDC00u || alt > 0xDFFFu) {
                return hata(a, JSON_HATA_GECERSIZ, j + 2u);
            }
            j += 6u;
        }
    }
}

static int32_t sayi_tara(const ayristirici_t *a, size_t i, size_t *son)
{
    size_t j = i;
    if (a->g[j] == '-') {
        ++j;
        if (j >= a->n) {
            return hata(a, JSON_HATA_EKSIK, a->n);
        }
    }
    if (a->g[j] == '0') {
        ++j;
    } else if (a->g[j] >= '1' && a->g[j] <= '9') {
        while (j < a->n && rakam(a->g[j])) {
            ++j;
        }
    } else {
        return hata(a, JSON_HATA_GECERSIZ, j);
    }
    if (j < a->n && a->g[j] == '.') {
        ++j;
        if (j >= a->n) {
            return hata(a, JSON_HATA_EKSIK, a->n);
        }
        if (!rakam(a->g[j])) {
            return hata(a, JSON_HATA_GECERSIZ, j);
        }
        while (j < a->n && rakam(a->g[j])) {
            ++j;
        }
    }
    if (j < a->n && (a->g[j] == 'e' || a->g[j] == 'E')) {
        ++j;
        if (j < a->n && (a->g[j] == '+' || a->g[j] == '-')) {
            ++j;
        }
        if (j >= a->n) {
            return hata(a, JSON_HATA_EKSIK, a->n);
        }
        if (!rakam(a->g[j])) {
            return hata(a, JSON_HATA_GECERSIZ, j);
        }
        while (j < a->n && rakam(a->g[j])) {
            ++j;
        }
    }
    *son = j;
    return 0;
}

static int32_t sabit_tara(const ayristirici_t *a, size_t i, const char *sabit, size_t *son)
{
    size_t k = 0;
    for (; sabit[k] != '\0'; ++k) {
        if (i + k >= a->n) {
            return hata(a, JSON_HATA_EKSIK, a->n);
        }
        if (a->g[i + k] != (unsigned char)sabit[k]) {
            return hata(a, JSON_HATA_GECERSIZ, i + k);
        }
    }
    *son = i + k;
    return 0;
}

static durum_t deger_bitti(const ayristirici_t *a) { return a->derinlik == 0u ? D_SON : D_VIRGUL_VEYA_KAPAT; }

static void kapat(ayristirici_t *a, size_t i)
{
    a->derinlik--;
    if (a->b != NULL) {
        a->b[a->indeks[a->derinlik]].son = (uint32_t)(i + 1u);
    }
}

static void cocuk_ekle(ayristirici_t *a)
{
    if (a->derinlik > 0u && a->b != NULL) {
        a->b[a->indeks[a->derinlik - 1u]].cocuk++;
    }
}

int32_t json_ayristir(const char *giris, size_t uzunluk, json_belirtec_t *belirtecler, size_t kapasite,
                      size_t *hata_konumu)
{
    ayristirici_t a = {(const unsigned char *)giris, uzunluk, belirtecler, kapasite, 0u, hata_konumu, 0u, {false}, {0}};
    durum_t d = D_DEGER;
    size_t i = 0;
    for (;;) {
        while (i < a.n && bosluk(a.g[i])) {
            ++i;
        }
        if (i == a.n) {
            return d == D_SON ? (int32_t)a.adet : hata(&a, JSON_HATA_EKSIK, a.n);
        }
        const unsigned char c = a.g[i];
        const bool ust_nesne = a.derinlik > 0u && a.nesne_mi[a.derinlik - 1u];
        int32_t r = 0;
        int32_t ind = 0;
        size_t son = 0;
        switch (d) {
        case D_SON:
            return hata(&a, JSON_HATA_GECERSIZ, i);
        case D_IKI_NOKTA:
            if (c != ':') {
                return hata(&a, JSON_HATA_GECERSIZ, i);
            }
            ++i;
            d = D_DEGER;
            continue;
        case D_VIRGUL_VEYA_KAPAT:
            if (c == ',') {
                ++i;
                d = ust_nesne ? D_ANAHTAR : D_DEGER;
                continue;
            }
            if ((c == ']' && !ust_nesne) || (c == '}' && ust_nesne)) {
                kapat(&a, i);
                ++i;
                d = deger_bitti(&a);
                continue;
            }
            return hata(&a, JSON_HATA_GECERSIZ, i);
        case D_ANAHTAR_VEYA_KAPAT:
        case D_ANAHTAR:
            if (c == '}' && d == D_ANAHTAR_VEYA_KAPAT) {
                kapat(&a, i);
                ++i;
                d = deger_bitti(&a);
                continue;
            }
            if (c != '"') {
                return hata(&a, JSON_HATA_GECERSIZ, i);
            }
            cocuk_ekle(&a);
            r = belirtec_ac(&a, JSON_DIZGI, i, &ind);
            if (r == 0) {
                r = dizgi_tara(&a, i, &son);
            }
            if (r != 0) {
                return r;
            }
            sinir_yaz(&a, ind, i + 1u, son);
            i = son + 1u;
            d = D_IKI_NOKTA;
            continue;
        case D_DEGER_VEYA_KAPAT:
        case D_DEGER:
            if (c == ']' && d == D_DEGER_VEYA_KAPAT) {
                kapat(&a, i);
                ++i;
                d = deger_bitti(&a);
                continue;
            }
            break;
        }

        /* Değer başlangıcı. */
        if (!ust_nesne) {
            cocuk_ekle(&a);
        }
        if (c == '{' || c == '[') {
            if (a.derinlik >= JSON_AZAMI_DERINLIK) {
                return hata(&a, JSON_HATA_DERINLIK, i);
            }
            r = belirtec_ac(&a, c == '{' ? JSON_NESNE : JSON_DIZI, i, &ind);
            if (r != 0) {
                return r;
            }
            a.nesne_mi[a.derinlik] = c == '{';
            a.indeks[a.derinlik] = ind;
            a.derinlik++;
            ++i;
            d = c == '{' ? D_ANAHTAR_VEYA_KAPAT : D_DEGER_VEYA_KAPAT;
            continue;
        }
        if (c == '"') {
            r = belirtec_ac(&a, JSON_DIZGI, i, &ind);
            if (r == 0) {
                r = dizgi_tara(&a, i, &son);
            }
            if (r != 0) {
                return r;
            }
            sinir_yaz(&a, ind, i + 1u, son);
            i = son + 1u;
        } else if (c == '-' || rakam(c)) {
            r = belirtec_ac(&a, JSON_SAYI, i, &ind);
            if (r == 0) {
                r = sayi_tara(&a, i, &son);
            }
            if (r != 0) {
                return r;
            }
            sinir_yaz(&a, ind, i, son);
            i = son;
        } else if (c == 't' || c == 'f' || c == 'n') {
            const json_tur_t tur = c == 't' ? JSON_DOGRU : (c == 'f' ? JSON_YANLIS : JSON_BOS);
            r = belirtec_ac(&a, tur, i, &ind);
            if (r == 0) {
                r = sabit_tara(&a, i, c == 't' ? "true" : (c == 'f' ? "false" : "null"), &son);
            }
            if (r != 0) {
                return r;
            }
            sinir_yaz(&a, ind, i, son);
            i = son;
        } else {
            return hata(&a, JSON_HATA_GECERSIZ, i);
        }
        d = deger_bitti(&a);
    }
}

/* ---------------------------------------------------------------- dizgi çözme */

static uint32_t hex4_oku(const unsigned char *p)
{
    uint32_t v = 0u;
    for (int k = 0; k < 4; ++k) {
        v = (v << 4) | (uint32_t)onaltilik(p[k]);
    }
    return v;
}

int32_t json_dizgi_coz(const char *giris, const json_belirtec_t *b, char *cikti, size_t kapasite)
{
    if (b == NULL || b->tur != JSON_DIZGI) {
        return -2;
    }
    const unsigned char *g = (const unsigned char *)giris;
    size_t o = 0;
    size_t j = b->bas;
    while (j < b->son) {
        unsigned char tampon[4];
        size_t m = 0;
        if (g[j] != '\\') {
            tampon[m++] = g[j];
            ++j;
        } else {
            const unsigned char e = g[j + 1u];
            j += 2u;
            uint32_t kod;
            switch (e) {
            case 'b': kod = 0x08u; break;
            case 'f': kod = 0x0Cu; break;
            case 'n': kod = 0x0Au; break;
            case 'r': kod = 0x0Du; break;
            case 't': kod = 0x09u; break;
            case 'u':
                kod = hex4_oku(&g[j]);
                j += 4u;
                if (kod >= 0xD800u && kod <= 0xDBFFu) {
                    const uint32_t alt = hex4_oku(&g[j + 2u]);
                    j += 6u;
                    kod = 0x10000u + ((kod - 0xD800u) << 10) + (alt - 0xDC00u);
                }
                break;
            default: kod = e; break; /* " \ / */
            }
            if (kod < 0x80u) {
                tampon[m++] = (unsigned char)kod;
            } else if (kod < 0x800u) {
                tampon[m++] = (unsigned char)(0xC0u | (kod >> 6));
                tampon[m++] = (unsigned char)(0x80u | (kod & 0x3Fu));
            } else if (kod < 0x10000u) {
                tampon[m++] = (unsigned char)(0xE0u | (kod >> 12));
                tampon[m++] = (unsigned char)(0x80u | ((kod >> 6) & 0x3Fu));
                tampon[m++] = (unsigned char)(0x80u | (kod & 0x3Fu));
            } else {
                tampon[m++] = (unsigned char)(0xF0u | (kod >> 18));
                tampon[m++] = (unsigned char)(0x80u | ((kod >> 12) & 0x3Fu));
                tampon[m++] = (unsigned char)(0x80u | ((kod >> 6) & 0x3Fu));
                tampon[m++] = (unsigned char)(0x80u | (kod & 0x3Fu));
            }
        }
        if (o + m + 1u > kapasite) {
            return -1;
        }
        for (size_t k = 0; k < m; ++k) {
            cikti[o++] = (char)tampon[k];
        }
    }
    if (o + 1u > kapasite) {
        return -1;
    }
    cikti[o] = '\0';
    return (int32_t)o;
}
