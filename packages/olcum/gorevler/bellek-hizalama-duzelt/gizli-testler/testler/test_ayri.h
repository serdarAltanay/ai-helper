/*
 * Her testi ayrı bir süreçte çalıştıran ek (test.h ile birlikte kullanılır).
 *
 * Tanımsız davranış denetimi tuzak kipinde (-fsanitize-trap) çalışan testlerde bir test çökerse yalnızca o
 * test KALDI sayılır; diğer testler çalışmaya devam eder ve en sonda tek bir "SONUC g/t" satırı yazılır.
 *
 *   static const test_ayri_t TESTLER[] = { TEST_AYRI(ilk_test), TEST_AYRI(ikinci_test) };
 *   int main(int argc, char **argv) { return test_ayri_calistir(argc, argv, TESTLER, TEST_AYRI_ADET(TESTLER)); }
 *
 * Alt süreç kipi: program "--tek <ad>" ile çağrılınca yalnızca o testi çalıştırır; çıkış kodu 0 (geçti) ya da
 * 1 (kaldı) olur ve SONUC satırı yazmaz.
 */
#ifndef OLCUM_TEST_AYRI_H
#define OLCUM_TEST_AYRI_H

#include "test.h"

#if defined(_WIN32)
#include <process.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
__declspec(dllimport) unsigned long __stdcall GetModuleFileNameA(void *modul, char *ad, unsigned long boyut);
__declspec(dllimport) unsigned long __stdcall WaitForSingleObject(void *tutamak, unsigned long ms);
__declspec(dllimport) int __stdcall TerminateProcess(void *tutamak, unsigned int kod);
__declspec(dllimport) int __stdcall GetExitCodeProcess(void *tutamak, unsigned long *kod);
__declspec(dllimport) int __stdcall CloseHandle(void *tutamak);
#ifdef __cplusplus
}
#endif
#else
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>
#endif

typedef struct {
    const char *ad;
    void (*fn)(void);
} test_ayri_t;

/* Bir testin alt süreci bu süreyi aşarsa sonlandırılır ve test KALDI sayılır. */
#ifndef TEST_AYRI_ZAMAN_ASIMI_SN
#define TEST_AYRI_ZAMAN_ASIMI_SN 20
#endif

#define TEST_AYRI(fn) {#fn, fn}
#define TEST_AYRI_ADET(dizi) ((int)(sizeof(dizi) / sizeof((dizi)[0])))

/* Alt süreci çalıştırır; çıkış kodunu, başlatılamazsa -1 döndürür. Çökmede negatif ya da 1'den büyük. */
static TEST__KULLANILMAYABILIR long test_ayri__alt_surec(const char *program, const char *ad)
{
#if defined(_WIN32)
    char yol[1024];
    char tirnakli[1040];
    const char *argumanlar[4];
    unsigned long n = GetModuleFileNameA(0, yol, (unsigned long)sizeof yol);
    if (n == 0u || n >= sizeof yol) {
        (void)snprintf(yol, sizeof yol, "%s", program);
    }
    (void)snprintf(tirnakli, sizeof tirnakli, "\"%s\"", yol);
    argumanlar[0] = tirnakli;
    argumanlar[1] = "--tek";
    argumanlar[2] = ad;
    argumanlar[3] = 0;
    {
        intptr_t h = _spawnv(_P_NOWAIT, yol, argumanlar);
        unsigned long kod = 0;
        if (h == -1) {
            return -1;
        }
        if (WaitForSingleObject((void *)h, TEST_AYRI_ZAMAN_ASIMI_SN * 1000u) != 0u) {
            printf("  hata: zaman asimi (%d sn), test sureci sonlandirildi\n", TEST_AYRI_ZAMAN_ASIMI_SN);
            (void)TerminateProcess((void *)h, 0x5A5Au);
            (void)WaitForSingleObject((void *)h, 5000u);
        }
        if (!GetExitCodeProcess((void *)h, &kod)) {
            kod = 0xFFFFFFFFu;
        }
        (void)CloseHandle((void *)h);
        return (long)(int)kod;
    }
#else
    pid_t pid = fork();
    int durum = 0;
    if (pid < 0) {
        return -1;
    }
    if (pid == 0) {
        alarm(TEST_AYRI_ZAMAN_ASIMI_SN);
        execl(program, program, "--tek", ad, (char *)0);
        _exit(127);
    }
    if (waitpid(pid, &durum, 0) < 0) {
        return -1;
    }
    if (WIFEXITED(durum)) {
        return (long)WEXITSTATUS(durum);
    }
    return -(long)WTERMSIG(durum);
#endif
}

static TEST__KULLANILMAYABILIR int test_ayri_calistir(int argc, char **argv, const test_ayri_t *testler, int adet)
{
    int i;
    int gecen = 0;
    if (argc == 3 && strcmp(argv[1], "--tek") == 0) {
        for (i = 0; i < adet; ++i) {
            if (strcmp(testler[i].ad, argv[2]) == 0) {
                test__calistir(testler[i].ad, testler[i].fn);
                return test__gecen == 1 ? 0 : 1;
            }
        }
        printf("TEST %s KALDI\n  hata: boyle bir test yok\n", argv[2]);
        return 1;
    }
    test__hazirla();
    for (i = 0; i < adet; ++i) {
        long kod;
        fflush(stdout);
        kod = test_ayri__alt_surec(argv[0], testler[i].ad);
        if (kod == 0) {
            gecen++;
        } else if (kod != 1) {
            printf("  hata: test sureci coktu ya da baslatilamadi (cikis kodu %ld / 0x%lX)\n", kod, (unsigned long)kod);
            printf("TEST %s KALDI\n", testler[i].ad);
            fflush(stdout);
        }
    }
    printf("SONUC %d/%d\n", gecen, adet);
    fflush(stdout);
    return (gecen == adet && adet > 0) ? 0 : 1;
}

#endif /* OLCUM_TEST_AYRI_H */
