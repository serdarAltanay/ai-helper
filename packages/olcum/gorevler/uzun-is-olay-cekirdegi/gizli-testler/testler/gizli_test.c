#include <stdint.h>
#include <string.h>

#define TEST_AYRI_ZAMAN_ASIMI_SN 20
#include "olaycu.h"
#include "port_sahte.h"
#include "test_ayri.h"

/* ---------------------------------------------------------------- ortak kaydedici */

typedef struct {
    gorev_no_t g;
    uint16_t sinyal;
    uint32_t veri;
    uint8_t kaynak;
    uint32_t zaman;
} kayit_t;

#define KAYIT_AZAMI 4096
static kayit_t kayit[KAYIT_AZAMI];
static int kayit_adet;
static int kritikte_cagri;
static int isleyici_derinlik;
static int yeniden_giris;
static void (*eylem)(gorev_no_t g, const olay_t *o);

static void kaydedici(gorev_no_t g, const olay_t *o, void *baglam)
{
    (void)baglam;
    if (port_derinlik != 0) {
        kritikte_cagri++;
    }
    if (++isleyici_derinlik > 1) {
        yeniden_giris++;
    }
    if (kayit_adet < KAYIT_AZAMI) {
        kayit[kayit_adet].g = g;
        kayit[kayit_adet].sinyal = o->sinyal;
        kayit[kayit_adet].veri = o->veri;
        kayit[kayit_adet].kaynak = o->kaynak;
        kayit[kayit_adet].zaman = olaycu_zaman();
    }
    kayit_adet++;
    if (eylem != NULL) {
        eylem(g, o);
    }
    isleyici_derinlik--;
}

static olay_t kuyruklar[OLAYCU_AZAMI_GOREV + 2][32];
static int kuyruk_sirasi;

static void hazirla(void)
{
    port_sifirla();
    olaycu_baslat();
    kayit_adet = 0;
    kritikte_cagri = 0;
    isleyici_derinlik = 0;
    yeniden_giris = 0;
    eylem = NULL;
    kuyruk_sirasi = 0;
}

static gorev_no_t olustur(uint8_t oncelik, uint8_t boy)
{
    return gorev_olustur(oncelik, kaydedici, NULL, kuyruklar[kuyruk_sirasi++], boy);
}

/* Kayıtlar beklenen (görev, sinyal) dizisiyle başlıyor mu? */
static int dizi_esit(int bas, const int *gs, int n)
{
    if (kayit_adet < bas + n) {
        return 0;
    }
    for (int i = 0; i < n; ++i) {
        if (kayit[bas + i].g != gs[2 * i] || kayit[bas + i].sinyal != (uint16_t)gs[2 * i + 1]) {
            return 0;
        }
    }
    return 1;
}
#define DIZI(bas, ...)                                                                             \
    do {                                                                                           \
        static const int b_[] = {__VA_ARGS__};                                                     \
        TEST_KONTROL(dizi_esit((bas), b_, (int)(sizeof b_ / sizeof b_[0]) / 2));                   \
    } while (0)

static void kurallar_ihlal_edilmedi(void)
{
    TEST_ESIT(0, (long)port_ic_ice);
    TEST_ESIT(0, (long)port_dengesiz);
    TEST_ESIT(0, port_derinlik);
    TEST_ESIT(0, kritikte_cagri);
    TEST_ESIT(0, yeniden_giris);
}

/* ---------------------------------------------------------------- testler */

static void olusturma_ve_basla(void)
{
    hazirla();
    TEST_ESIT(0, olustur(2, 4));
    TEST_ESIT(1, olustur(7, 1));
    TEST_ESIT(-1, olustur(8, 4));
    TEST_ESIT(-1, gorev_olustur(1, NULL, NULL, kuyruklar[17], 4));
    TEST_ESIT(-1, gorev_olustur(1, kaydedici, NULL, NULL, 4));
    TEST_ESIT(-1, gorev_olustur(1, kaydedici, NULL, kuyruklar[17], 0));
    TEST_ESIT(1, gorev_bekleyen(0));
    TEST_ESIT(1, gorev_bekleyen(1));
    TEST_ESIT(0, gorev_bekleyen(5));
    TEST_ESIT(2u, olaycu_calistir(10, NULL));
    DIZI(0, 1, SINYAL_BASLA, 0, SINYAL_BASLA);
    TEST_ESIT(0u, kayit[0].veri);
    TEST_ESIT(0, kayit[0].kaynak);
    for (int i = 2; i < OLAYCU_AZAMI_GOREV; ++i) {
        TEST_ESIT(i, olustur(0, 2));
    }
    TEST_ESIT(-1, olustur(0, 2));
    TEST_ESIT(-2, olay_gonder(OLAYCU_AZAMI_GOREV, 1, 0));
    TEST_ESIT(-2, olay_gonder(-1, 1, 0));
    hazirla();
    TEST_ESIT(0, olustur(3, 2));
    kurallar_ihlal_edilmedi();
}

static void oncelik_ve_fifo(void)
{
    hazirla();
    const gorev_no_t a = olustur(1, 8), b = olustur(4, 8), c = olustur(6, 8);
    TEST_ESIT(3u, olaycu_calistir(10, NULL));
    DIZI(0, 2, 0, 1, 0, 0, 0);
    TEST_ESIT(0, olay_gonder(a, 10, 0));
    TEST_ESIT(0, olay_gonder(a, 11, 0));
    TEST_ESIT(0, olay_gonder(b, 20, 0));
    TEST_ESIT(0, olay_gonder(c, 30, 0));
    TEST_ESIT(0, olay_gonder(c, 31, 0));
    TEST_ESIT(0, olay_gonder(a, 12, 5));
    TEST_ESIT(6u, olaycu_calistir(100, NULL));
    DIZI(3, 2, 30, 2, 31, 1, 20, 0, 10, 0, 11, 0, 12);
    TEST_ESIT(5u, kayit[8].veri);
    TEST_KONTROL(!olaycu_bir_adim());
    kurallar_ihlal_edilmedi();
}

static void rr_eylem(gorev_no_t g, const olay_t *o)
{
    if (g == 0 && o->sinyal == 7u) {
        (void)olay_gonder(3, 99, 0);
    }
}

static void dongusel_sira(void)
{
    hazirla();
    (void)olustur(3, 8);
    (void)olustur(3, 8);
    (void)olustur(3, 8);
    (void)olustur(5, 8);
    TEST_ESIT(4u, olaycu_calistir(10, NULL));
    DIZI(0, 3, 0, 0, 0, 1, 0, 2, 0);
    (void)olay_gonder(2, 1, 0);
    (void)olay_gonder(2, 2, 0);
    (void)olay_gonder(0, 3, 0);
    (void)olay_gonder(1, 4, 0);
    (void)olay_gonder(1, 5, 0);
    TEST_ESIT(5u, olaycu_calistir(10, NULL));
    DIZI(4, 0, 3, 1, 4, 2, 1, 1, 5, 2, 2);
    eylem = rr_eylem;
    (void)olay_gonder(1, 6, 0);
    (void)olay_gonder(0, 7, 0);
    TEST_ESIT(3u, olaycu_calistir(10, NULL));
    DIZI(9, 0, 7, 3, 99, 1, 6);
    kurallar_ihlal_edilmedi();
}

static int tamam_gorulen;
static void tamam_eylem(gorev_no_t g, const olay_t *o)
{
    if (g == 0 && o->sinyal == 50u) {
        TEST_ESIT(0, olay_gonder(1, 60, 0));
        TEST_ESIT(0, olay_yayinla(5, 0) < 0);
        tamam_gorulen = kayit_adet; /* gönderdikten sonra hâlâ yalnız bu olay işlenmiş olmalı */
    }
}

static void tamamlanana_dek(void)
{
    hazirla();
    (void)olustur(1, 4);
    (void)olustur(7, 4);
    (void)abone_ol(1, 5);
    (void)olaycu_calistir(10, NULL);
    eylem = tamam_eylem;
    tamam_gorulen = -1;
    (void)olay_gonder(0, 50, 0);
    TEST_ESIT(3u, olaycu_calistir(10, NULL));
    TEST_ESIT(3, tamam_gorulen);
    DIZI(2, 0, 50, 1, 60, 1, 5);
    kurallar_ihlal_edilmedi();
}

static void one_gonder_ve_dolu_kuyruk(void)
{
    hazirla();
    const gorev_no_t a = olustur(2, 3);
    const gorev_no_t b = olustur(1, 1);
    TEST_ESIT(-1, olay_gonder(b, 1, 0)); /* BASLA kuyruğu dolduruyor */
    TEST_ESIT(1u, gorev_kayip(b));
    (void)olaycu_calistir(10, NULL);
    TEST_ESIT(0, olay_gonder(a, 1, 0));
    TEST_ESIT(0, olay_gonder(a, 2, 0));
    TEST_ESIT(0, olay_one_gonder(a, 9, 0));
    TEST_ESIT(-1, olay_gonder(a, 3, 0));
    TEST_ESIT(-1, olay_one_gonder(a, 8, 0));
    TEST_ESIT(-2, olay_one_gonder(7, 8, 0));
    TEST_ESIT(2u, gorev_kayip(a));
    TEST_ESIT(3, gorev_bekleyen(a));
    TEST_ESIT(3u, olaycu_calistir(10, NULL));
    DIZI(2, 0, 9, 0, 1, 0, 2);
    TEST_ESIT(0, olay_gonder(a, 4, 0));
    TEST_ESIT(0, olay_one_gonder(a, 5, 0));
    TEST_ESIT(0, olay_gonder(a, 6, 0));
    TEST_ESIT(0, olay_one_gonder(b, 7, 0));
    TEST_ESIT(4u, olaycu_calistir(10, NULL));
    DIZI(5, 0, 5, 0, 4, 0, 6, 1, 7);
    kurallar_ihlal_edilmedi();
}

static void yayin_abone(void)
{
    hazirla();
    (void)olustur(1, 4);
    (void)olustur(5, 4);
    (void)olustur(3, 2);
    TEST_ESIT(0, abone_ol(0, 40));
    TEST_ESIT(0, abone_ol(1, 40));
    TEST_ESIT(0, abone_ol(2, 40));
    TEST_ESIT(0, abone_ol(2, 40)); /* yinelenen abonelik tek kopya */
    TEST_ESIT(0, abone_ol(2, 41));
    TEST_ESIT(0, abone_ol(0, 63));
    TEST_ESIT(-1, abone_ol(0, 64));
    TEST_ESIT(-1, abone_ol(9, 1));
    TEST_ESIT(-1, abonelik_birak(9, 1));
    TEST_ESIT(0, abonelik_birak(0, 41));
    (void)olaycu_calistir(10, NULL);
    TEST_ESIT(3, olay_yayinla(40, 7));
    TEST_ESIT(3u, olaycu_calistir(10, NULL));
    DIZI(3, 1, 40, 2, 40, 0, 40);
    TEST_ESIT(7u, kayit[5].veri);
    TEST_ESIT(0, abonelik_birak(1, 40));
    TEST_ESIT(2, olay_yayinla(40, 8));
    TEST_ESIT(1, olay_yayinla(63, 0));
    TEST_ESIT(0, olay_yayinla(62, 0));
    TEST_ESIT(-1, olay_yayinla(64, 0));
    TEST_ESIT(3u, olaycu_calistir(10, NULL));
    TEST_ESIT(1, olay_yayinla(41, 1));
    TEST_ESIT(1, olay_yayinla(41, 2));
    TEST_ESIT(0, olay_yayinla(41, 3)); /* kuyruk (2) dolu */
    TEST_ESIT(1u, gorev_kayip(2));
    kurallar_ihlal_edilmedi();
}

static void zaman_olaylari(void)
{
    hazirla();
    const gorev_no_t g = olustur(2, 8);
    (void)olaycu_calistir(10, NULL);
    TEST_ESIT(-1, zaman_olayi_kur(g, 1, 0, 0));
    TEST_ESIT(-1, zaman_olayi_kur(7, 1, 1, 0));
    TEST_ESIT(0, zaman_olayi_kur(g, 100, 3, 0));
    TEST_ESIT(1, zaman_olayi_kur(g, 101, 2, 5));
    for (int i = 0; i < 15; ++i) {
        olaycu_tik();
        (void)olaycu_calistir(100, NULL);
    }
    TEST_ESIT(15u, olaycu_zaman());
    TEST_ESIT(5, kayit_adet);
    DIZI(1, 0, 101, 0, 100, 0, 101, 0, 101);
    static const uint32_t an[4] = {2, 3, 7, 12};
    static const uint32_t veri[4] = {1, 1, 2, 3};
    static const uint8_t kaynak[4] = {2, 1, 2, 2};
    for (int i = 0; i < 4; ++i) {
        TEST_ESIT(an[i], kayit[1 + i].zaman);
        TEST_ESIT(veri[i], kayit[1 + i].veri);
        TEST_ESIT(kaynak[i], kayit[1 + i].kaynak);
    }
    TEST_ESIT(0, zaman_olayi_kur(g, 104, 1, 0)); /* 0 teslimde serbest kaldı */
    TEST_ESIT(0, zaman_olayi_iptal(1));
    TEST_ESIT(-1, zaman_olayi_iptal(1));
    TEST_ESIT(-1, zaman_olayi_iptal(OLAYCU_AZAMI_ZAMANLAYICI));
    olaycu_tik();
    (void)olaycu_calistir(100, NULL);
    DIZI(5, 0, 104);
    TEST_ESIT(16u, kayit[5].zaman);
    /* aynı tikte: zamanlayıcı numarası sırası */
    const zaman_no_t a = zaman_olayi_kur(g, 107, 50, 0);
    const zaman_no_t b = zaman_olayi_kur(g, 108, 2, 0);
    TEST_ESIT(0, a);
    TEST_ESIT(1, b);
    TEST_ESIT(0, zaman_olayi_iptal(a));
    TEST_ESIT(0, zaman_olayi_kur(g, 109, 2, 0));
    olaycu_tik();
    olaycu_tik();
    (void)olaycu_calistir(100, NULL);
    DIZI(6, 0, 109, 0, 108);
    TEST_ESIT(8, kayit_adet);
    kurallar_ihlal_edilmedi();
}

static void iptal_kuyruktan_siler(void)
{
    hazirla();
    const gorev_no_t g = olustur(2, 10);
    const gorev_no_t h = olustur(1, 10);
    (void)olaycu_calistir(10, NULL);
    const zaman_no_t z = zaman_olayi_kur(g, 200, 1, 1);
    const zaman_no_t y = zaman_olayi_kur(h, 210, 1, 1);
    olaycu_tik();
    olaycu_tik();
    TEST_ESIT(0, olay_gonder(g, 201, 0));
    olaycu_tik();
    TEST_ESIT(4, gorev_bekleyen(g));
    TEST_ESIT(0, zaman_olayi_iptal(z));
    TEST_ESIT(1, gorev_bekleyen(g));
    TEST_ESIT(3, gorev_bekleyen(h));
    TEST_ESIT(0, zaman_olayi_iptal(y));
    TEST_ESIT(0, gorev_bekleyen(h));
    TEST_ESIT(0, olay_gonder(h, 211, 0));
    olaycu_tik();
    olaycu_tik();
    TEST_ESIT(2u, olaycu_calistir(100, NULL));
    DIZI(2, 0, 201, 1, 211);
    const zaman_no_t t = zaman_olayi_kur(g, 202, 1, 0);
    olaycu_tik();
    TEST_ESIT(1, gorev_bekleyen(g));
    TEST_ESIT(0, zaman_olayi_iptal(t)); /* teslim edilmemiş tek seferlik olay da silinir */
    TEST_ESIT(0, gorev_bekleyen(g));
    TEST_ESIT(-1, zaman_olayi_iptal(t));
    TEST_ESIT(0u, olaycu_calistir(100, NULL));
    kurallar_ihlal_edilmedi();
}

static int ts_iptal, ts_kur;
static void ts_eylem(gorev_no_t g, const olay_t *o)
{
    if (o->sinyal == 300u) {
        ts_iptal = zaman_olayi_iptal(0);
        ts_kur = zaman_olayi_kur(g, 301, 1, 0);
    }
}

static void tek_seferlik_serbest(void)
{
    hazirla();
    const gorev_no_t g = olustur(2, 4);
    const gorev_no_t dolu = olustur(1, 1);
    TEST_ESIT(1u, olaycu_calistir(1, NULL)); /* yalnız g'nin BASLA'sı; dolu'nun kuyruğu dolu kalır */
    eylem = ts_eylem;
    TEST_ESIT(0, zaman_olayi_kur(g, 300, 1, 0));
    olaycu_tik();
    TEST_ESIT(1, zaman_olayi_kur(g, 399, 100, 0)); /* 0 henüz teslim edilmedi: dolu */
    TEST_ESIT(0, zaman_olayi_iptal(1));
    ts_iptal = 5;
    ts_kur = 5;
    TEST_ESIT(1u, olaycu_calistir(1, NULL));
    TEST_ESIT(-1, ts_iptal);
    TEST_ESIT(0, ts_kur);
    olaycu_tik();
    TEST_ESIT(1u, olaycu_calistir(1, NULL));
    DIZI(1, 0, 300, 0, 301);
    TEST_ESIT(1, zaman_olayi_kur(dolu, 302, 1, 0) == 0 ? 1 : 0);
    olaycu_tik(); /* dolu'nun kuyruğu dolu: olay kaybolur, numara serbest kalır */
    TEST_ESIT(1u, gorev_kayip(dolu));
    TEST_ESIT(0, zaman_olayi_kur(g, 303, 10, 0));
    kurallar_ihlal_edilmedi();
}

static int mesgul;
static olay_t erteleme_depo[2];
static int ertele_sonuc[8];
static int ertele_adet;
static int geri_sonuc[8];
static int geri_adet;
static void ertele_eylem(gorev_no_t g, const olay_t *o)
{
    if (o->sinyal == 402u) {
        mesgul = 0;
    }
    if (mesgul && o->sinyal >= 400u && o->sinyal != 402u) {
        ertele_sonuc[ertele_adet++] = olay_ertele(g, o);
        return;
    }
    if (o->sinyal == 402u || o->sinyal == 400u) {
        geri_sonuc[geri_adet++] = olay_geri_cagir(g) ? 1 : 0;
    }
}

static void erteleme(void)
{
    hazirla();
    const gorev_no_t g = olustur(2, 6);
    const gorev_no_t h = olustur(1, 4);
    TEST_ESIT(-1, olay_ertele(g, &(olay_t){1, 0, 0})); /* depo yok */
    TEST_ESIT(0, gorev_erteleme_ayarla(g, erteleme_depo, 2));
    TEST_ESIT(-1, gorev_erteleme_ayarla(g, erteleme_depo, 2));
    TEST_ESIT(-1, gorev_erteleme_ayarla(h, NULL, 2));
    TEST_ESIT(-1, gorev_erteleme_ayarla(h, erteleme_depo, 0));
    TEST_ESIT(-1, gorev_erteleme_ayarla(9, erteleme_depo, 2));
    TEST_KONTROL(!olay_geri_cagir(g));
    (void)olaycu_calistir(10, NULL);
    eylem = ertele_eylem;
    mesgul = 1;
    ertele_adet = geri_adet = 0;
    (void)olay_gonder(g, 400, 0);
    (void)olay_gonder(g, 401, 1);
    (void)olay_gonder(g, 403, 2); /* depo dolu: ertelenemez */
    (void)olay_gonder(g, 402, 3);
    (void)olay_gonder(g, 406, 4); /* geri çağrılanlar bunun önüne geçmeli */
    TEST_ESIT(4u, olaycu_calistir(4, NULL));
    TEST_ESIT(3, ertele_adet);
    TEST_ESIT(0, ertele_sonuc[0]);
    TEST_ESIT(0, ertele_sonuc[1]);
    TEST_ESIT(-1, ertele_sonuc[2]);
    TEST_ESIT(0u, gorev_kayip(g));
    TEST_ESIT(3u, olaycu_calistir(10, NULL)); /* 402 → 400 geri; 400 → 401 geri */
    DIZI(2, 0, 400, 0, 401, 0, 403, 0, 402, 0, 400, 0, 401, 0, 406);
    TEST_ESIT(1u, kayit[7].veri);
    TEST_ESIT(2, geri_adet);
    /* kuyruk doluyken geri çağırma başarısız ve olay depoda kalır; zamanlayıcı olayının kaynağı sıfırlanır */
    eylem = NULL;
    const zaman_no_t z = zaman_olayi_kur(g, 404, 1, 0);
    olaycu_tik();
    TEST_ESIT(1u, olaycu_calistir(1, NULL));
    TEST_ESIT(z + 1, kayit[9].kaynak);
    olay_t son = {kayit[9].sinyal, kayit[9].kaynak, kayit[9].veri};
    TEST_ESIT(0, olay_ertele(g, &son));
    for (int i = 0; i < 6; ++i) {
        (void)olay_gonder(g, 405, (uint32_t)i);
    }
    TEST_KONTROL(!olay_geri_cagir(g));
    TEST_ESIT(6u, olaycu_calistir(6, NULL));
    TEST_KONTROL(olay_geri_cagir(g));
    TEST_KONTROL(!olay_geri_cagir(g));
    TEST_ESIT(1u, olaycu_calistir(10, NULL));
    TEST_ESIT(404, kayit[16].sinyal);
    TEST_ESIT(0, kayit[16].kaynak);
    kurallar_ihlal_edilmedi();
}

static void kritik_bolge(void)
{
    hazirla();
    const gorev_no_t g = olustur(3, 8);
    (void)olaycu_calistir(10, NULL);
    static olay_t d[2];
    unsigned long once = port_giris;
#define GIRMELI(ifade)                                                                             \
    do {                                                                                           \
        once = port_giris;                                                                         \
        (void)(ifade);                                                                             \
        TEST_KONTROL(port_giris > once);                                                           \
    } while (0)
    GIRMELI(olay_gonder(g, 1, 0));
    GIRMELI(olay_one_gonder(g, 2, 0));
    GIRMELI(abone_ol(g, 3));
    GIRMELI(olay_yayinla(3, 0));
    GIRMELI(abonelik_birak(g, 3));
    GIRMELI(zaman_olayi_kur(g, 4, 1, 1));
    GIRMELI((olaycu_tik(), 0));
    GIRMELI(zaman_olayi_iptal(0));
    GIRMELI(gorev_erteleme_ayarla(g, d, 2));
    GIRMELI(olay_ertele(g, &(olay_t){5, 0, 0}));
    GIRMELI(olay_geri_cagir(g));
    GIRMELI(olaycu_bir_adim());
    GIRMELI(gorev_bekleyen(g));
    GIRMELI(gorev_kayip(g));
    GIRMELI(olaycu_zaman());
    (void)olaycu_calistir(100, NULL);
    TEST_ESIT(0, port_derinlik);
    kurallar_ihlal_edilmedi();
}

static int bosta_sayac;
static void bosta(void) { bosta_sayac++; }

static void bosta_ve_calistir(void)
{
    hazirla();
    (void)olustur(1, 4);
    (void)olustur(2, 4);
    (void)olay_gonder(0, 1, 0);
    (void)olay_gonder(1, 2, 0);
    (void)olay_gonder(1, 3, 0);
    bosta_sayac = 0;
    TEST_ESIT(3u, olaycu_calistir(3, bosta));
    TEST_ESIT(0, bosta_sayac);
    TEST_ESIT(2u, olaycu_calistir(10, bosta));
    TEST_ESIT(1, bosta_sayac);
    TEST_ESIT(0u, olaycu_calistir(10, bosta));
    TEST_ESIT(2, bosta_sayac);
    TEST_ESIT(0u, olaycu_calistir(10, NULL));
    TEST_KONTROL(!olaycu_bir_adim());
    kurallar_ihlal_edilmedi();
}

static int tik_ici_gorulen;
static void tik_eylem(gorev_no_t g, const olay_t *o)
{
    if (o->sinyal == 500u) {
        olaycu_tik(); /* işleyici çalışırken gelen tik kesmesi */
        TEST_ESIT(0, olay_gonder(g, 502, 0));
        tik_ici_gorulen = kayit_adet;
    }
}

static void isleyici_icinden_tik(void)
{
    hazirla();
    const gorev_no_t g = olustur(2, 8);
    const gorev_no_t y = olustur(6, 8);
    (void)olaycu_calistir(10, NULL);
    eylem = tik_eylem;
    TEST_ESIT(0, zaman_olayi_kur(y, 501, 1, 0));
    (void)olay_gonder(g, 500, 0);
    TEST_ESIT(3u, olaycu_calistir(10, NULL));
    TEST_ESIT(3, tik_ici_gorulen);
    DIZI(2, 0, 500, 1, 501, 0, 502);
    TEST_ESIT(1u, kayit[3].zaman);
    kurallar_ihlal_edilmedi();
}

static void stres(void)
{
    hazirla();
    for (int i = 0; i < OLAYCU_AZAMI_GOREV; ++i) {
        TEST_ESIT(i, olustur((uint8_t)(i % 8), 32));
    }
    for (int j = 0; j < OLAYCU_AZAMI_ZAMANLAYICI; ++j) {
        TEST_ESIT(j, zaman_olayi_kur((gorev_no_t)(j % 16), (uint16_t)(1000 + j), (uint32_t)(j % 7 + 1), (uint32_t)(j % 5 + 1)));
    }
    TEST_ESIT(-1, zaman_olayi_kur(0, 1, 1, 0));
    (void)olaycu_calistir(1000, NULL);
    static uint32_t son_veri[OLAYCU_AZAMI_ZAMANLAYICI];
    memset(son_veri, 0, sizeof son_veri);
    int hata = 0;
    int sira_hatasi = 0;
    for (int t = 0; t < 1000; ++t) {
        olaycu_tik();
        const int bas = kayit_adet;
        (void)olaycu_calistir(1000, NULL);
        for (int i = bas; i < kayit_adet && i < KAYIT_AZAMI; ++i) {
            const int j = kayit[i].sinyal - 1000;
            if (j < 0 || j >= OLAYCU_AZAMI_ZAMANLAYICI || kayit[i].g != j % 16 || kayit[i].kaynak != j + 1 ||
                kayit[i].veri != son_veri[j] + 1u) {
                hata++;
            } else {
                son_veri[j] = kayit[i].veri;
            }
            if (i > bas && kayit[i].g % 8 > kayit[i - 1].g % 8) {
                sira_hatasi++;
            }
        }
        kayit_adet = 0;
    }
    TEST_ESIT(0, hata);
    TEST_ESIT(0, sira_hatasi);
    int sayi_hatasi = 0;
    for (int j = 0; j < OLAYCU_AZAMI_ZAMANLAYICI; ++j) {
        const uint32_t ilk = (uint32_t)(j % 7 + 1), per = (uint32_t)(j % 5 + 1);
        if (son_veri[j] != (1000u - ilk) / per + 1u) {
            sayi_hatasi++;
        }
    }
    TEST_ESIT(0, sayi_hatasi);
    for (int i = 0; i < OLAYCU_AZAMI_GOREV; ++i) {
        TEST_ESIT(0u, gorev_kayip((gorev_no_t)i));
    }
    kurallar_ihlal_edilmedi();
}

static void baslat_sifirlar(void)
{
    hazirla();
    (void)olustur(4, 8);
    (void)olustur(2, 8);
    (void)abone_ol(0, 9);
    (void)zaman_olayi_kur(1, 77, 3, 3);
    olaycu_tik();
    (void)olay_gonder(1, 5, 0);
    olaycu_baslat();
    kayit_adet = 0;
    TEST_ESIT(0u, olaycu_zaman());
    TEST_ESIT(0, gorev_bekleyen(0));
    TEST_ESIT(-2, olay_gonder(1, 1, 0));
    TEST_ESIT(0, gorev_olustur(1, kaydedici, NULL, kuyruklar[5], 8));
    TEST_ESIT(0, olay_yayinla(9, 0)); /* eski abonelik yok */
    for (int i = 0; i < 10; ++i) {
        olaycu_tik();
    }
    TEST_ESIT(1u, olaycu_calistir(100, NULL)); /* yalnız BASLA */
    TEST_ESIT(0, zaman_olayi_kur(0, 1, 1, 0));
    kurallar_ihlal_edilmedi();
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(olusturma_ve_basla),   TEST_AYRI(oncelik_ve_fifo),       TEST_AYRI(dongusel_sira),
    TEST_AYRI(tamamlanana_dek),      TEST_AYRI(one_gonder_ve_dolu_kuyruk), TEST_AYRI(yayin_abone),
    TEST_AYRI(zaman_olaylari),       TEST_AYRI(iptal_kuyruktan_siler), TEST_AYRI(tek_seferlik_serbest),
    TEST_AYRI(erteleme),             TEST_AYRI(kritik_bolge),          TEST_AYRI(bosta_ve_calistir),
    TEST_AYRI(isleyici_icinden_tik), TEST_AYRI(stres),                 TEST_AYRI(baslat_sifirlar),
};

int main(int argc, char **argv) { return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER)); }
