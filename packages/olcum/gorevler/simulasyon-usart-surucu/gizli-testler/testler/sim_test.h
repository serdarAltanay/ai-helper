/*
 * sim_test.h - ciplak metal (Cortex-M, QEMU -semihosting) icin test cercevesi.
 * libc yok; cikti ARM semihosting SYS_WRITE0 ile, cikis SYS_EXIT_EXTENDED ile.
 * Cikti bicimi test.h ile aynidir:
 *   TEST <ad> GECTI|KALDI
 *   SONUC <gecen>/<toplam>
 * sim_test_bitir() QEMU'yu hepsi gectiyse 0, degilse 1 cikis koduyla kapatir.
 */
#ifndef OLCUM_SIM_TEST_H
#define OLCUM_SIM_TEST_H

#include <stdint.h>

#define SIM__KULLANILMAYABILIR __attribute__((unused))

SIM__KULLANILMAYABILIR static int sim__semihost(int islem, const void *arg)
{
    register int r0 __asm("r0") = islem;
    register const void *r1 __asm("r1") = arg;
    __asm volatile("bkpt 0xAB" : "+r"(r0) : "r"(r1) : "memory");
    return r0;
}

SIM__KULLANILMAYABILIR static void sim_yaz(const char *s) { (void)sim__semihost(0x04, s); }

SIM__KULLANILMAYABILIR static void sim_sayi_yaz(int32_t n)
{
    char b[13];
    int i = 12;
    uint32_t u = (n < 0) ? (uint32_t)0u - (uint32_t)n : (uint32_t)n;
    b[i] = '\0';
    do {
        b[--i] = (char)('0' + (u % 10u));
        u /= 10u;
    } while (u != 0u && i > 1);
    if (n < 0) {
        b[--i] = '-';
    }
    sim_yaz(&b[i]);
}

SIM__KULLANILMAYABILIR static void sim_hex_yaz(uint32_t u)
{
    static const char rakam[] = "0123456789ABCDEF";
    char b[11];
    b[0] = '0';
    b[1] = 'x';
    for (int i = 0; i < 8; i++) {
        b[2 + i] = rakam[(u >> (28 - 4 * i)) & 0xFu];
    }
    b[10] = '\0';
    sim_yaz(b);
}

SIM__KULLANILMAYABILIR static void sim_cikis(int kod)
{
    const uint32_t blok[2] = {0x20026u, (uint32_t)kod}; /* ADP_Stopped_ApplicationExit */
    (void)sim__semihost(0x20, blok);                     /* SYS_EXIT_EXTENDED */
    for (;;) {
    }
}

SIM__KULLANILMAYABILIR static int sim__gecen;
SIM__KULLANILMAYABILIR static int sim__toplam;
SIM__KULLANILMAYABILIR static int sim__kaldi;

SIM__KULLANILMAYABILIR static void sim__hata(int satir, const char *metin)
{
    sim__kaldi = 1;
    sim_yaz("  hata: satir ");
    sim_sayi_yaz(satir);
    sim_yaz(": ");
    sim_yaz(metin);
    sim_yaz("\n");
}

SIM__KULLANILMAYABILIR static void sim__hata_sayi(int satir, const char *metin, uint32_t beklenen, uint32_t gelen)
{
    sim__hata(satir, metin);
    sim_yaz("    beklenen ");
    sim_hex_yaz(beklenen);
    sim_yaz(" gelen ");
    sim_hex_yaz(gelen);
    sim_yaz("\n");
}

SIM__KULLANILMAYABILIR static void sim__calistir(const char *ad, void (*fn)(void))
{
    sim__kaldi = 0;
    fn();
    sim__toplam++;
    if (!sim__kaldi) {
        sim__gecen++;
    }
    sim_yaz("TEST ");
    sim_yaz(ad);
    sim_yaz(sim__kaldi ? " KALDI\n" : " GECTI\n");
}

SIM__KULLANILMAYABILIR static void sim_test_bitir(void)
{
    sim_yaz("SONUC ");
    sim_sayi_yaz(sim__gecen);
    sim_yaz("/");
    sim_sayi_yaz(sim__toplam);
    sim_yaz("\n");
    sim_cikis((sim__gecen == sim__toplam && sim__toplam > 0) ? 0 : 1);
}

SIM__KULLANILMAYABILIR static int sim__metin_esit(const char *a, const char *b)
{
    while (*a != '\0' && *a == *b) {
        a++;
        b++;
    }
    return *a == *b;
}

#define SIM_KONTROL(k)                                                                             \
    do {                                                                                           \
        if (!(k)) {                                                                                \
            sim__hata(__LINE__, #k);                                                               \
        }                                                                                          \
    } while (0)

#define SIM_ESIT(beklenen, gelen)                                                                  \
    do {                                                                                           \
        uint32_t sim__b = (uint32_t)(beklenen);                                                    \
        uint32_t sim__g = (uint32_t)(gelen);                                                       \
        if (sim__b != sim__g) {                                                                    \
            sim__hata_sayi(__LINE__, #gelen " == " #beklenen, sim__b, sim__g);                     \
        }                                                                                          \
    } while (0)

#define SIM_METIN(beklenen, gelen)                                                                 \
    do {                                                                                           \
        if (!sim__metin_esit((beklenen), (gelen))) {                                               \
            sim__hata(__LINE__, #gelen " == " #beklenen);                                          \
            sim_yaz("    beklenen \"");                                                            \
            sim_yaz(beklenen);                                                                     \
            sim_yaz("\" gelen \"");                                                                \
            sim_yaz(gelen);                                                                        \
            sim_yaz("\"\n");                                                                       \
        }                                                                                          \
    } while (0)

#define SIM_CALISTIR(fn) sim__calistir(#fn, fn)

#endif /* OLCUM_SIM_TEST_H */
