#include <stdio.h>
#include <string.h>

#include "kabuk.h"
#include "test.h"

static char cikti[1024];

static void biriktir(const char *m)
{
    strncat(cikti, m, sizeof cikti - strlen(cikti) - 1);
}

static int topla(int argc, char *argv[], void *baglam)
{
    int *toplam = (int *)baglam;
    for (int i = 1; i < argc; ++i) {
        int x = 0;
        sscanf(argv[i], "%d", &x);
        *toplam += x;
    }
    return argc - 1;
}

static int degistir(int argc, char *argv[], void *baglam)
{
    (void)baglam;
    int uzunluk = 0;
    for (int i = 0; i < argc; ++i) {
        uzunluk += (int)strlen(argv[i]);
        argv[i][0] = 'Z';
    }
    return uzunluk;
}

static int eksi(int argc, char *argv[], void *baglam)
{
    (void)argc;
    (void)argv;
    (void)baglam;
    return -42;
}

static void temel_ve_baglam(void)
{
    int toplam = 0;
    char satir[64];
    cikti[0] = '\0';
    kabuk_baslat(biriktir);
    TEST_ESIT(1, kabuk_komut_sayisi());
    TEST_ESIT(0, kabuk_kaydet("topla", "sayilari toplar", topla, &toplam));
    strcpy(satir, "topla 1 2  \"3\" \"-10\"");
    TEST_ESIT(4, kabuk_satir(satir));
    TEST_ESIT(-4, toplam);
    TEST_METIN("", cikti);
}

static void yardim_ciktisi(void)
{
    char satir[16];
    cikti[0] = '\0';
    kabuk_baslat(biriktir);
    TEST_ESIT(0, kabuk_kaydet("eksi", "eksi doner", eksi, NULL));
    strcpy(satir, "yardim");
    TEST_ESIT(0, kabuk_satir(satir));
    TEST_METIN("yardim - komutlari listeler\neksi - eksi doner\n", cikti);
    strcpy(satir, " eksi ");
    TEST_ESIT(-42, kabuk_satir(satir));
}

static void hata_kodlari(void)
{
    char satir[64];
    cikti[0] = '\0';
    kabuk_baslat(biriktir);
    TEST_ESIT(KABUK_KAYITLI, kabuk_kaydet("yardim", "", eksi, NULL));
    strcpy(satir, "nedir");
    TEST_ESIT(KABUK_BILINMEYEN, kabuk_satir(satir));
    TEST_METIN("bilinmeyen komut: nedir\n", cikti);
    strcpy(satir, "a b c d e f g h i");
    TEST_ESIT(KABUK_COK_ARGUMAN, kabuk_satir(satir));
    strcpy(satir, "a \"b");
    TEST_ESIT(KABUK_TIRNAK, kabuk_satir(satir));
    strcpy(satir, " \t");
    TEST_ESIT(KABUK_BOS, kabuk_satir(satir));
    static char adlar[15][4];
    for (int i = 0; i < 15; ++i) {
        snprintf(adlar[i], sizeof adlar[i], "c%d", i);
        TEST_ESIT(0, kabuk_kaydet(adlar[i], "", eksi, NULL));
    }
    TEST_ESIT(KABUK_DOLU, kabuk_kaydet("son", "", eksi, NULL));
    TEST_ESIT(16, kabuk_komut_sayisi());
}

static void argv_degistirilebilir(void)
{
    char satir[64];
    kabuk_baslat(NULL);
    TEST_ESIT(0, kabuk_kaydet("d", "", degistir, NULL));
    strcpy(satir, "d \"iki kelime\" uc");
    TEST_ESIT(1 + 10 + 2, kabuk_satir(satir));
    strcpy(satir, "bilinmez");
    TEST_ESIT(KABUK_BILINMEYEN, kabuk_satir(satir));
}

static void yeniden_baslatma(void)
{
    char satir[16];
    kabuk_baslat(biriktir);
    TEST_ESIT(0, kabuk_kaydet("eksi", "", eksi, NULL));
    TEST_ESIT(2, kabuk_komut_sayisi());
    kabuk_baslat(biriktir);
    TEST_ESIT(1, kabuk_komut_sayisi());
    cikti[0] = '\0';
    strcpy(satir, "eksi");
    TEST_ESIT(KABUK_BILINMEYEN, kabuk_satir(satir));
    TEST_METIN("bilinmeyen komut: eksi\n", cikti);
}

int main(void)
{
    TEST_CALISTIR(temel_ve_baglam);
    TEST_CALISTIR(yardim_ciktisi);
    TEST_CALISTIR(hata_kodlari);
    TEST_CALISTIR(argv_degistirilebilir);
    TEST_CALISTIR(yeniden_baslatma);
    return TEST_SONUC();
}
