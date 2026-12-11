#include <stdarg.h>
#include <stdint.h>

#include "bicim.h"
#include "sim_test.h"

static char b[96];

#define DENE(beklenen, ...)                                                                        \
    do {                                                                                           \
        for (unsigned i__ = 0; i__ < sizeof b; ++i__) {                                            \
            b[i__] = 'Q';                                                                          \
        }                                                                                          \
        const int n__ = bicimle(b, sizeof b, __VA_ARGS__);                                         \
        SIM_METIN(beklenen, b);                                                                    \
        SIM_ESIT(sizeof(beklenen) - 1u, n__);                                                      \
    } while (0)

static void temel(void)
{
    DENE("x=12 y=7 z=-3", "x=%d y=%u z=%i", 12, 7u, -3);
    DENE("duz metin", "duz metin");
    DENE("", "");
    DENE("[ab]", "[%s]", "ab");
}

static void tamsayi_sinirlari(void)
{
    DENE("-2147483648", "%d", INT32_MIN);
    DENE("2147483647", "%i", INT32_MAX);
    DENE("4294967295", "%u", UINT32_MAX);
    DENE("0 0 0", "%d %u %x", 0, 0u, 0u);
    DENE("deadbeef DEADBEEF", "%x %X", 0xDEADBEEFu, 0xDEADBEEFu);
}

static void genislik_ve_dolgu(void)
{
    DENE("   42", "%5d", 42);
    DENE("42   |", "%-5d|", 42);
    DENE("-0042", "%05d", -42);
    DENE("  -42", "%5d", -42);
    DENE("0000beef", "%08x", 0xBEEFu);
    DENE("7       |", "%-08d|", 7);
    DENE("abcdef", "%3s", "abcdef");
    DENE("123456", "%2d", 123456);
    DENE("     9", "%*d", 6, 9);
    DENE("9   |", "%*d|", -4, 9);
    DENE("00000", "%05u", 0u);
}

static void metin_ve_karakter(void)
{
    DENE("(null)", "%s", (const char *)0);
    DENE("ab", "%c%c", 'a', 'b');
    DENE("    z", "%5c", 'z');
    DENE("ab |", "%-3s|", "ab");
    DENE("  ab", "%04s", "ab");
}

static void uzun_tamsayilar(void)
{
    DENE("-9223372036854775808", "%lld", (long long)INT64_MIN);
    DENE("9223372036854775807", "%lli", (long long)INT64_MAX);
    DENE("18446744073709551615", "%llu", (unsigned long long)UINT64_MAX);
    DENE("123456789abcdef", "%llx", 0x0123456789ABCDEFull);
    DENE("FEDCBA9876543210", "%llX", 0xFEDCBA9876543210ull);
    DENE("10000000000", "%llu", 10000000000ull);
    DENE("-5 4294967291", "%ld %lu", -5L, 4294967291UL);
    DENE("00000000000000000042", "%020lld", 42LL);
}

static void isaretci(void)
{
    DENE("0x20001234", "%p", (void *)0x20001234u);
    DENE("0x00000000", "%p", (void *)0);
    DENE("  0x0000abcd", "%12p", (void *)0xABCDu);
}

static void kesme_ve_donus(void)
{
    char k[8];
    for (unsigned i = 0; i < sizeof k; ++i) {
        k[i] = 'Q';
    }
    SIM_ESIT(10, bicimle(k, 8, "%s", "0123456789"));
    SIM_METIN("0123456", k);
    SIM_ESIT(10, bicimle(k, 1, "%s", "0123456789"));
    SIM_ESIT(0, k[0]);
    SIM_ESIT('2', k[2]);
    k[0] = 'Q';
    SIM_ESIT(10, bicimle((char *)0, 0, "%s", "0123456789"));
    SIM_ESIT(10, bicimle(k, 0, "%s", "0123456789"));
    SIM_ESIT('Q', k[0]);
    char t[11];
    SIM_ESIT(10, bicimle(t, sizeof t, "%05d%05d", 12345, -1234));
    SIM_METIN("12345-1234", t);
    SIM_ESIT(5, bicimle(t, 3, "%5d", 42));
    SIM_METIN("  ", t);
}

static void bilinmeyen_ve_yuzde(void)
{
    DENE("100%", "100%%");
    DENE("%q", "%q");
    DENE("a%5qb", "a%5qb");
    DENE("son %", "son %");
    DENE("%%", "%%%%");
}

static int sarmalayici(char *h, size_t n, const char *bicim, ...)
{
    va_list ap;
    va_start(ap, bicim);
    const int r = vbicimle(h, n, bicim, ap);
    va_end(ap);
    return r;
}

static void vbicimle_kullanimi(void)
{
    char t[32];
    SIM_ESIT(17, sarmalayici(t, sizeof t, "%s=%d (0x%04X)", "adc", 4095, 4095u));
    SIM_METIN("adc=4095 (0x0FFF)", t);
}

int main(void)
{
    SIM_CALISTIR(temel);
    SIM_CALISTIR(tamsayi_sinirlari);
    SIM_CALISTIR(genislik_ve_dolgu);
    SIM_CALISTIR(metin_ve_karakter);
    SIM_CALISTIR(uzun_tamsayilar);
    SIM_CALISTIR(isaretci);
    SIM_CALISTIR(kesme_ve_donus);
    SIM_CALISTIR(bilinmeyen_ve_yuzde);
    SIM_CALISTIR(vbicimle_kullanimi);
    sim_test_bitir();
    return 0;
}
