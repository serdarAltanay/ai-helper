#include <stdint.h>
#include <string.h>

#include "ntc.h"
#include "test.h"

static void tablo_noktalari(void)
{
    static const uint16_t adc[17] = {3996, 3900, 3740, 3495, 3156, 2738, 2278, 1825, 1419,
                                     1081, 815,  613,  462,  350,  267,  206,  160};
    for (int i = 0; i < 17; ++i) {
        int16_t t = 0;
        TEST_ESIT(NTC_TAMAM, ntc_donustur(adc[i], &t));
        TEST_ESIT(-400 + 100 * i, t);
    }
}

static void ara_degerler(void)
{
    static const struct {
        uint16_t adc;
        int16_t t;
    } v[] = {{3950, -353}, {3901, -302}, {3800, -238}, {3600, -143}, {3300, -43}, {3000, 37},
             {2500, 151},  {2001, 261},  {1500, 380},  {1200, 464},  {1000, 530}, {700, 656},
             {500, 774},   {400, 855},   {300, 960},   {250, 1027},  {200, 1113}, {170, 1178}, {161, 1197}};
    for (size_t i = 0; i < sizeof v / sizeof v[0]; ++i) {
        int16_t t = 0;
        TEST_ESIT(NTC_TAMAM, ntc_donustur(v[i].adc, &t));
        TEST_ESIT(v[i].t, t);
    }
}

static void sinirlar(void)
{
    static const struct {
        uint16_t adc;
        ntc_durum_t d;
    } v[] = {{4095, NTC_ACIK_DEVRE}, {4050, NTC_ACIK_DEVRE},  {4049, NTC_ARALIK_DISI}, {3997, NTC_ARALIK_DISI},
             {159, NTC_ARALIK_DISI}, {41, NTC_ARALIK_DISI},   {40, NTC_KISA_DEVRE},    {33, NTC_KISA_DEVRE},
             {32, NTC_KISA_DEVRE},   {0, NTC_KISA_DEVRE}};
    for (size_t i = 0; i < sizeof v / sizeof v[0]; ++i) {
        int16_t t = 123;
        TEST_ESIT(v[i].d, ntc_donustur(v[i].adc, &t));
        TEST_ESIT(NTC_GECERSIZ, t);
    }
}

static void tum_aralik(void)
{
    uint32_t h = 2166136261u;
    for (uint32_t a = 0; a < 4096u; ++a) {
        int16_t t = 0;
        const uint8_t d = (uint8_t)ntc_donustur((uint16_t)a, &t);
        const uint8_t b[3] = {d, (uint8_t)((uint16_t)t & 0xFFu), (uint8_t)((uint16_t)t >> 8)};
        for (int i = 0; i < 3; ++i) {
            h ^= b[i];
            h *= 16777619u;
        }
    }
    TEST_ESIT_HEX(0xFEA14E5Cu, h);
}

static int32_t taban(int32_t a, int32_t b)
{
    int32_t q = a / b;
    if ((a % b != 0) && (a < 0)) {
        --q;
    }
    return q;
}

static uint32_t rastgele = 12345u;
static int16_t rastgele_ornek(void)
{
    rastgele = rastgele * 1103515245u + 12345u;
    const uint32_t r = (rastgele >> 8) & 0xFFFFu;
    if (r % 37u == 0u) {
        return NTC_GECERSIZ;
    }
    return (int16_t)((int32_t)(r % 1700u) - 450);
}

static void suzgec_model(void)
{
    for (uint8_t k = 0; k <= 8; ++k) {
        ntc_suzgec_t s;
        int32_t toplam = 0;
        int hazir = 0;
        int16_t son = NTC_GECERSIZ;
        uint16_t hata = 0;
        int uyusmazlik = 0;
        ntc_suzgec_baslat(&s, k);
        for (int i = 0; i < 3000; ++i) {
            const int16_t x = rastgele_ornek();
            int16_t beklenen;
            if (x == NTC_GECERSIZ) {
                ++hata;
                beklenen = hazir ? son : NTC_GECERSIZ;
            } else if (!hazir) {
                toplam = (int32_t)x * (1 << k);
                hazir = 1;
                beklenen = x;
                son = (int16_t)taban(toplam, 1 << k);
            } else {
                toplam += x - taban(toplam, 1 << k);
                beklenen = (int16_t)taban(toplam, 1 << k);
                son = beklenen;
            }
            const int16_t y = ntc_suzgec_isle(&s, x);
            if (y != beklenen && uyusmazlik++ < 3) {
                TEST_ESIT(beklenen, y);
            }
        }
        TEST_ESIT(0, uyusmazlik);
        TEST_ESIT(hata, s.hata_sayaci);
    }
}

static void suzgec_eksi_yuvarlama(void)
{
    static const int16_t giris[] = {-100, -100, -37, 250, 251, -1, -1, -1, NTC_GECERSIZ, 1200, -400, 7, 0, 0, 0, -3, -3, -3, -3};
    static const int16_t cikis[] = {-100, -100, -93, -50, -12, -11, -9, -8, -8, 143, 75, 66, 58, 51, 44, 38, 33, 29, 25};
    ntc_suzgec_t s;
    ntc_suzgec_baslat(&s, 3);
    for (size_t i = 0; i < sizeof giris / sizeof giris[0]; ++i) {
        TEST_ESIT(cikis[i], ntc_suzgec_isle(&s, giris[i]));
    }
    ntc_suzgec_baslat(&s, 2);
    TEST_ESIT(-10, ntc_suzgec_isle(&s, -10));
    TEST_ESIT(-9, ntc_suzgec_isle(&s, -3)); /* toplam = -40 - 3 + 10 = -33; floor(-8.25) = -9 */
    TEST_ESIT(-7, ntc_suzgec_isle(&s, -3)); /* toplam = -33 - 3 + 9 = -27; floor(-6.75) = -7 */
}

static void suzgec_gecersiz_ve_sinir(void)
{
    ntc_suzgec_t s;
    ntc_suzgec_baslat(&s, 200);
    TEST_ESIT(8, s.kaydirma);
    TEST_ESIT(NTC_GECERSIZ, ntc_suzgec_isle(&s, NTC_GECERSIZ));
    TEST_ESIT(NTC_GECERSIZ, ntc_suzgec_isle(&s, NTC_GECERSIZ));
    TEST_ESIT(2, s.hata_sayaci);
    TEST_KONTROL(!s.hazir);
    TEST_ESIT(-250, ntc_suzgec_isle(&s, -250));
    TEST_KONTROL(s.hazir);
    TEST_ESIT(-250, ntc_suzgec_isle(&s, NTC_GECERSIZ));
    for (int i = 0; i < 70000; ++i) {
        (void)ntc_suzgec_isle(&s, NTC_GECERSIZ);
    }
    TEST_ESIT(0xFFFF, s.hata_sayaci);
}

static void durum_metinleri(void)
{
    TEST_METIN("tamam", ntc_durum_metni(NTC_TAMAM));
    TEST_METIN("acik devre", ntc_durum_metni(NTC_ACIK_DEVRE));
    TEST_METIN("kisa devre", ntc_durum_metni(NTC_KISA_DEVRE));
    TEST_METIN("aralik disi", ntc_durum_metni(NTC_ARALIK_DISI));
    TEST_METIN("?", ntc_durum_metni((ntc_durum_t)7));
}

static void metne_cevirme(void)
{
    static const struct {
        int16_t t;
        const char *m;
    } v[] = {{235, "23.5"},    {-5, "-0.5"},  {-400, "-40.0"},     {0, "0.0"},          {9, "0.9"},
             {10, "1.0"},      {1200, "120.0"}, {32767, "3276.7"}, {-32767, "-3276.7"}, {NTC_GECERSIZ, "hata"}};
    for (size_t i = 0; i < sizeof v / sizeof v[0]; ++i) {
        char t[16];
        memset(t, 'x', sizeof t);
        TEST_ESIT(strlen(v[i].m), ntc_metne(v[i].t, t, (uint8_t)sizeof t));
        TEST_METIN(v[i].m, t);
    }
}

static void metne_kapasite(void)
{
    char t[8];
    memset(t, 'x', sizeof t);
    TEST_ESIT(4, ntc_metne(235, t, 5));
    TEST_METIN("23.5", t);
    memset(t, 'x', sizeof t);
    TEST_ESIT(0, ntc_metne(235, t, 4));
    TEST_ESIT(0, t[0]);
    memset(t, 'x', sizeof t);
    TEST_ESIT(0, ntc_metne(-32767, t, 7));
    TEST_ESIT(0, t[0]);
    TEST_ESIT(7, ntc_metne(-32767, t, 8));
    memset(t, 'x', sizeof t);
    TEST_ESIT(0, ntc_metne(5, t, 0));
    TEST_ESIT('x', t[0]);
}

int main(void)
{
    TEST_CALISTIR(tablo_noktalari);
    TEST_CALISTIR(ara_degerler);
    TEST_CALISTIR(sinirlar);
    TEST_CALISTIR(tum_aralik);
    TEST_CALISTIR(suzgec_model);
    TEST_CALISTIR(suzgec_eksi_yuvarlama);
    TEST_CALISTIR(suzgec_gecersiz_ve_sinir);
    TEST_CALISTIR(durum_metinleri);
    TEST_CALISTIR(metne_cevirme);
    TEST_CALISTIR(metne_kapasite);
    return TEST_SONUC();
}
