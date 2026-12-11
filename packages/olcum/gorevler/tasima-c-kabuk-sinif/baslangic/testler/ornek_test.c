#include <stdio.h>
#include <string.h>

#include "kabuk.h"
#include "test.h"

static char cikti[512];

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

static void temel(void)
{
    int toplam = 0;
    char satir[64];
    cikti[0] = '\0';
    kabuk_baslat(biriktir);
    TEST_ESIT(0, kabuk_kaydet("topla", "sayilari toplar", topla, &toplam));
    strcpy(satir, "topla 1 2  \"3\"");
    TEST_ESIT(3, kabuk_satir(satir));
    TEST_ESIT(6, toplam);
    strcpy(satir, "yok");
    TEST_ESIT(KABUK_BILINMEYEN, kabuk_satir(satir));
    TEST_METIN("bilinmeyen komut: yok\n", cikti);
}

int main(void)
{
    TEST_CALISTIR(temel);
    return TEST_SONUC();
}
