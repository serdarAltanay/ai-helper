#include "can_sinyal.hpp"
#include "test.h"
#include "test_ayri.h"

static const CanVeri ornek{0x12, 0x34, 0x56, 0x78, 0x9A, 0xBC, 0xDE, 0xF0};

static Sinyal S(int bas, int uz, BaytSirasi sira, bool isaretli = false, double c = 1.0, double o = 0.0,
                double az = 0.0, double cok = 0.0)
{
    return Sinyal{static_cast<std::uint8_t>(bas), static_cast<std::uint8_t>(uz), sira, isaretli, c, o, az, cok};
}

static const BaytSirasi I = BaytSirasi::Intel;
static const BaytSirasi M = BaytSirasi::Motorola;

static void intel_okuma(void)
{
    TEST_ESIT_HEX(0x12u, ham_oku(ornek, S(0, 8, I)));
    TEST_ESIT_HEX(0x341u, ham_oku(ornek, S(4, 12, I)));
    TEST_ESIT_HEX(0x8563u, ham_oku(ornek, S(12, 16, I)));
    TEST_ESIT_HEX(0x7u, ham_oku(ornek, S(61, 3, I)));
    TEST_ESIT_HEX(0x1u, ham_oku(ornek, S(63, 1, I)));
    TEST_ESIT_HEX(0x0u, ham_oku(ornek, S(0, 1, I)));
}

static void motorola_okuma(void)
{
    TEST_ESIT_HEX(0x12u, ham_oku(ornek, S(7, 8, M)));
    TEST_ESIT_HEX(0x234u, ham_oku(ornek, S(3, 12, M)));
    TEST_ESIT_HEX(0x345u, ham_oku(ornek, S(13, 10, M)));
    TEST_ESIT_HEX(0x1u, ham_oku(ornek, S(39, 1, M)));
    TEST_ESIT_HEX(0xDEF0u, ham_oku(ornek, S(55, 16, M)));
    TEST_ESIT_HEX(0x0u, ham_oku(ornek, S(56, 1, M)));
}

static void altmis_dort_bit(void)
{
    TEST_ESIT_HEX(0xF0DEBC9A78563412ull, ham_oku(ornek, S(0, 64, I)));
    TEST_ESIT_HEX(0x123456789ABCDEF0ull, ham_oku(ornek, S(7, 64, M)));
    CanVeri v{};
    TEST_KONTROL(ham_yaz(v, S(0, 64, I), 0x0123456789ABCDEFull));
    const CanVeri b1{0xEF, 0xCD, 0xAB, 0x89, 0x67, 0x45, 0x23, 0x01};
    TEST_KONTROL(v == b1);
    v = CanVeri{};
    TEST_KONTROL(ham_yaz(v, S(7, 64, M), 0x0123456789ABCDEFull));
    const CanVeri b2{0x01, 0x23, 0x45, 0x67, 0x89, 0xAB, 0xCD, 0xEF};
    TEST_KONTROL(v == b2);
}

static void gecerlilik(void)
{
    TEST_KONTROL(sinyal_gecerli(S(7, 64, M)));
    TEST_KONTROL(sinyal_gecerli(S(0, 64, I)));
    TEST_KONTROL(sinyal_gecerli(S(0, 2, M)));
    TEST_KONTROL(!sinyal_gecerli(S(62, 3, I)));
    TEST_KONTROL(!sinyal_gecerli(S(0, 0, I)));
    TEST_KONTROL(!sinyal_gecerli(S(0, 65, I)));
    TEST_KONTROL(!sinyal_gecerli(S(64, 1, I)));
    TEST_KONTROL(!sinyal_gecerli(S(60, 8, M)));
    TEST_KONTROL(!sinyal_gecerli(S(56, 9, M)));
    TEST_KONTROL(!sinyal_gecerli(S(7, 65, M)));
    TEST_ESIT(0, ham_oku(ornek, S(60, 8, M)));
}

static void yazma(void)
{
    CanVeri v{};
    TEST_KONTROL(ham_yaz(v, S(4, 12, I), 0xABC));
    const CanVeri b1{0xC0, 0xAB, 0, 0, 0, 0, 0, 0};
    TEST_KONTROL(v == b1);
    v = CanVeri{};
    TEST_KONTROL(ham_yaz(v, S(3, 12, M), 0xABC));
    const CanVeri b2{0x0A, 0xBC, 0, 0, 0, 0, 0, 0};
    TEST_KONTROL(v == b2);
}

static void diger_bitler_korunur(void)
{
    CanVeri v{0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
    TEST_KONTROL(ham_yaz(v, S(13, 10, M), 0x2F5));
    const CanVeri b{0xFF, 0xEF, 0x5F, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
    TEST_KONTROL(v == b);
    CanVeri a{0xAA, 0xAA, 0xAA, 0xAA, 0xAA, 0xAA, 0xAA, 0xAA};
    TEST_KONTROL(ham_yaz(a, S(23, 8, M), 0x7F));
    const CanVeri c{0xAA, 0xAA, 0x7F, 0xAA, 0xAA, 0xAA, 0xAA, 0xAA};
    TEST_KONTROL(a == c);
}

static void sigmayan_ham_reddedilir(void)
{
    CanVeri v{1, 2, 3, 4, 5, 6, 7, 8};
    const CanVeri once = v;
    TEST_KONTROL(!ham_yaz(v, S(4, 12, I), 0x1000));
    TEST_KONTROL(!ham_yaz(v, S(62, 3, I), 1));
    TEST_KONTROL(v == once);
}

static void gidis_donus(void)
{
    std::uint32_t d = 12345u;
    for (int t = 0; t < 2000; t++) {
        d = d * 1103515245u + 12345u;
        const int uz = 1 + static_cast<int>((d >> 8) % 64u);
        d = d * 1103515245u + 12345u;
        const int bas = static_cast<int>((d >> 8) % 64u);
        const BaytSirasi sira = (d & 0x10000u) ? M : I;
        const Sinyal s = S(bas, uz, sira);
        if (!sinyal_gecerli(s)) {
            continue;
        }
        d = d * 1103515245u + 12345u;
        std::uint64_t ham = (static_cast<std::uint64_t>(d) << 32) ^ (d * 2654435761u);
        if (uz < 64) {
            ham &= (1ull << uz) - 1ull;
        }
        CanVeri v{0x5A, 0xA5, 0x5A, 0xA5, 0x5A, 0xA5, 0x5A, 0xA5};
        TEST_KONTROL(ham_yaz(v, s, ham));
        TEST_KONTROL(ham_oku(v, s) == ham);
    }
}

static void fiziksel_okuma(void)
{
    TEST_YAKIN(9886.0, fiziksel_oku(ornek, S(24, 16, I, false, 0.25)), 1e-9);
    TEST_YAKIN(46.0, fiziksel_oku(ornek, S(23, 8, M, false, 1.0, -40.0)), 1e-9);
    TEST_YAKIN(-259.5, fiziksel_oku(ornek, S(55, 12, M, true, 0.5, 5.0)), 1e-9);
    TEST_YAKIN(-1.0, fiziksel_oku(ornek, S(60, 4, I, true)), 1e-9); /* 0xF -> -1 */
    TEST_YAKIN(15.0, fiziksel_oku(ornek, S(60, 4, I, false)), 1e-9);
}

static void fiziksel_yazma(void)
{
    CanVeri v{};
    const Sinyal s = S(8, 10, I, true, 0.5, -10.0);
    TEST_KONTROL(fiziksel_yaz(v, s, -137.5));
    const CanVeri b{0x00, 0x01, 0x03, 0, 0, 0, 0, 0};
    TEST_KONTROL(v == b);
    TEST_YAKIN(-137.5, fiziksel_oku(v, s), 1e-9);
    TEST_KONTROL(fiziksel_yaz(v, s, 245.5));
    TEST_ESIT(511, ham_oku(v, s));
    TEST_KONTROL(fiziksel_yaz(v, s, -266.0));
    TEST_ESIT(512, ham_oku(v, s));
}

static void fiziksel_aralik_disi(void)
{
    CanVeri v{9, 9, 9, 9, 9, 9, 9, 9};
    const CanVeri once = v;
    const Sinyal s = S(8, 10, I, true, 0.5, -10.0);
    TEST_KONTROL(!fiziksel_yaz(v, s, 246.0));
    TEST_KONTROL(!fiziksel_yaz(v, s, -266.5));
    const Sinyal sinirli = S(8, 10, I, true, 0.5, -10.0, -50.0, 200.0);
    TEST_KONTROL(!fiziksel_yaz(v, sinirli, 245.5));
    TEST_KONTROL(!fiziksel_yaz(v, sinirli, -50.5));
    TEST_KONTROL(!fiziksel_yaz(v, S(0, 8, I), -1.0));
    TEST_KONTROL(!fiziksel_yaz(v, S(0, 8, I), 256.0));
    TEST_KONTROL(v == once);
    TEST_KONTROL(fiziksel_yaz(v, sinirli, 200.0));
}

static void fiziksel_yuvarlama(void)
{
    CanVeri v{};
    const Sinyal s = S(0, 8, I, true, 0.5);
    TEST_KONTROL(fiziksel_yaz(v, s, 1.25)); /* 2.5 -> 3 */
    TEST_ESIT(3, ham_oku(v, s));
    TEST_KONTROL(fiziksel_yaz(v, s, -1.25)); /* -2.5 -> -3 */
    TEST_ESIT_HEX(0xFDu, ham_oku(v, s));
    TEST_KONTROL(fiziksel_yaz(v, s, 0.7)); /* 1.4 -> 1 */
    TEST_ESIT(1, ham_oku(v, s));
}

static const test_ayri_t TESTLER[] = {
    TEST_AYRI(intel_okuma),
    TEST_AYRI(motorola_okuma),
    TEST_AYRI(altmis_dort_bit),
    TEST_AYRI(gecerlilik),
    TEST_AYRI(yazma),
    TEST_AYRI(diger_bitler_korunur),
    TEST_AYRI(sigmayan_ham_reddedilir),
    TEST_AYRI(gidis_donus),
    TEST_AYRI(fiziksel_okuma),
    TEST_AYRI(fiziksel_yazma),
    TEST_AYRI(fiziksel_aralik_disi),
    TEST_AYRI(fiziksel_yuvarlama),
};

int main(int argc, char **argv)
{
    return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER));
}
