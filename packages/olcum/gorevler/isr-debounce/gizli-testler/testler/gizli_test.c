#include <string.h>

#include "dugme.h"
#include "test.h"

/* ham dizisini sırayla verir; her tikte dönen olayı olaylar[]'a yazar. */
static void sur(dugme_t *d, const char *ham, dugme_olay_t *olaylar)
{
    size_t n = strlen(ham);
    for (size_t i = 0; i < n; i++) {
        olaylar[i] = dugme_tik(d, ham[i] == '1');
    }
}

/* Beklenen: '.' olay yok, 'B' basıldı, 'R' bırakıldı, 'U' uzun basma. */
static void olaylari_karsilastir(const char *ham, const char *beklenen, const dugme_olay_t *olaylar)
{
    size_t n = strlen(ham);
    for (size_t i = 0; i < n; i++) {
        dugme_olay_t b = DUGME_OLAY_YOK;
        if (beklenen[i] == 'B') {
            b = DUGME_BASILDI;
        } else if (beklenen[i] == 'R') {
            b = DUGME_BIRAKILDI;
        } else if (beklenen[i] == 'U') {
            b = DUGME_UZUN_BASMA;
        }
        if (olaylar[i] != b) {
            printf("  tik %d: beklenen %d, gelen %d\n", (int)i + 1, (int)b, (int)olaylar[i]);
            TEST_KONTROL(olaylar[i] == b);
        }
    }
}

static void calistir(uint16_t k, uint16_t u, const char *ham, const char *beklenen)
{
    dugme_t d;
    dugme_olay_t olaylar[256];
    dugme_baslat(&d, k, u);
    sur(&d, ham, olaylar);
    olaylari_karsilastir(ham, beklenen, olaylar);
}

static void baslangicta_birakilmis(void)
{
    dugme_t d;
    dugme_baslat(&d, 4, 0);
    TEST_ESIT(0, dugme_basili(&d));
    calistir(4, 0, "00000000", "........");
}

static void temiz_basma_ve_birakma(void)
{
    calistir(5, 0, "1111111111000000", "....B.........R.");
}

static void sicrama_sayaci_sifirlar(void)
{
    calistir(3, 0, "10110111000", ".......B..R");
    calistir(3, 0, "1110100101000", "..B.........R");
}

static void tek_ornek_gurultusu_yok_sayilir(void)
{
    calistir(2, 0, "1010101010", "..........");
}

static void uzun_basma_tam_zamaninda(void)
{
    /* K=2: tik 2de BASILDI; U=5: tik 7de UZUN_BASMA, bir kez. */
    calistir(2, 5, "1111111111110000", ".B....U......R..");
}

static void sicrama_uzun_basmayi_kesmez(void)
{
    /* basılıyken kısa (K'dan kısa) sıçramalar süreyi durdurmaz */
    calistir(3, 6, "1110110101111100000", "..B.....U.......R..");
}

static void uzun_basma_kapali(void)
{
    calistir(1, 0, "111111111111110", "B.............R");
}

static void sifir_kararlilik_bir_gibi(void)
{
    calistir(0, 2, "1101", "B.RB");
}

static void her_basmada_yeniden(void)
{
    calistir(2, 3, "1111100111110", ".B..U.R.B..U.");
    calistir(2, 4, "11100111111", ".B..R.B...U");
}

static void bagimsiz_dugmeler(void)
{
    dugme_t a;
    dugme_t b;
    dugme_baslat(&a, 2, 0);
    dugme_baslat(&b, 3, 0);
    TEST_ESIT(DUGME_OLAY_YOK, dugme_tik(&a, 1));
    TEST_ESIT(DUGME_OLAY_YOK, dugme_tik(&b, 1));
    TEST_ESIT(DUGME_BASILDI, dugme_tik(&a, 1));
    TEST_ESIT(DUGME_OLAY_YOK, dugme_tik(&b, 1));
    TEST_ESIT(DUGME_BASILDI, dugme_tik(&b, 1));
    TEST_ESIT(1, dugme_basili(&a));
    TEST_ESIT(1, dugme_basili(&b));
    TEST_ESIT(DUGME_OLAY_YOK, dugme_tik(&a, 0));
    TEST_ESIT(DUGME_BIRAKILDI, dugme_tik(&a, 0));
    TEST_ESIT(0, dugme_basili(&a));
    TEST_ESIT(1, dugme_basili(&b));
}

static void ham_sifirdan_farkli_basilidir(void)
{
    dugme_t d;
    dugme_baslat(&d, 2, 0);
    TEST_ESIT(DUGME_OLAY_YOK, dugme_tik(&d, 7));
    TEST_ESIT(DUGME_BASILDI, dugme_tik(&d, -1));
}

int main(void)
{
    TEST_CALISTIR(baslangicta_birakilmis);
    TEST_CALISTIR(temiz_basma_ve_birakma);
    TEST_CALISTIR(sicrama_sayaci_sifirlar);
    TEST_CALISTIR(tek_ornek_gurultusu_yok_sayilir);
    TEST_CALISTIR(uzun_basma_tam_zamaninda);
    TEST_CALISTIR(sicrama_uzun_basmayi_kesmez);
    TEST_CALISTIR(uzun_basma_kapali);
    TEST_CALISTIR(sifir_kararlilik_bir_gibi);
    TEST_CALISTIR(her_basmada_yeniden);
    TEST_CALISTIR(bagimsiz_dugmeler);
    TEST_CALISTIR(ham_sifirdan_farkli_basilidir);
    return TEST_SONUC();
}
