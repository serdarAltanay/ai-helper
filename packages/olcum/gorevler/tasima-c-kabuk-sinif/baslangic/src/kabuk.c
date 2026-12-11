#include "kabuk.h"

#include <string.h>

typedef struct {
    const char *ad;
    const char *yardim;
    kabuk_fn fn;
    void *baglam;
} komut_t;

static komut_t komutlar[KABUK_AZAMI_KOMUT];
static int komut_sayisi;
static kabuk_yaz_fn yazici;

static void yaz(const char *m)
{
    if (yazici != NULL) {
        yazici(m);
    }
}

static int yardim_komutu(int argc, char *argv[], void *baglam)
{
    (void)argc;
    (void)argv;
    (void)baglam;
    for (int i = 0; i < komut_sayisi; ++i) {
        yaz(komutlar[i].ad);
        yaz(" - ");
        yaz(komutlar[i].yardim);
        yaz("\n");
    }
    return 0;
}

void kabuk_baslat(kabuk_yaz_fn yaz_fn)
{
    yazici = yaz_fn;
    komut_sayisi = 0;
    (void)kabuk_kaydet("yardim", "komutlari listeler", yardim_komutu, NULL);
}

int kabuk_kaydet(const char *ad, const char *yardim, kabuk_fn fn, void *baglam)
{
    for (int i = 0; i < komut_sayisi; ++i) {
        if (strcmp(komutlar[i].ad, ad) == 0) {
            return KABUK_KAYITLI;
        }
    }
    if (komut_sayisi == KABUK_AZAMI_KOMUT) {
        return KABUK_DOLU;
    }
    komutlar[komut_sayisi].ad = ad;
    komutlar[komut_sayisi].yardim = yardim;
    komutlar[komut_sayisi].fn = fn;
    komutlar[komut_sayisi].baglam = baglam;
    ++komut_sayisi;
    return 0;
}

int kabuk_satir(char *satir)
{
    char *argv[KABUK_AZAMI_ARGUMAN];
    int argc = 0;
    char *p = satir;

    for (;;) {
        while (*p == ' ' || *p == '\t') {
            ++p;
        }
        if (*p == '\0') {
            break;
        }
        if (argc == KABUK_AZAMI_ARGUMAN) {
            return KABUK_COK_ARGUMAN;
        }
        if (*p == '"') {
            char *son = strchr(p + 1, '"');
            if (son == NULL) {
                return KABUK_TIRNAK;
            }
            argv[argc++] = p + 1;
            *son = '\0';
            p = son + 1;
        } else {
            argv[argc++] = p;
            while (*p != '\0' && *p != ' ' && *p != '\t') {
                ++p;
            }
            if (*p != '\0') {
                *p = '\0';
                ++p;
            }
        }
    }
    if (argc == 0) {
        return KABUK_BOS;
    }
    for (int i = 0; i < komut_sayisi; ++i) {
        if (strcmp(komutlar[i].ad, argv[0]) == 0) {
            return komutlar[i].fn(argc, argv, komutlar[i].baglam);
        }
    }
    yaz("bilinmeyen komut: ");
    yaz(argv[0]);
    yaz("\n");
    return KABUK_BILINMEYEN;
}

int kabuk_komut_sayisi(void)
{
    return komut_sayisi;
}
