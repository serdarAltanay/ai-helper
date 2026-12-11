#include "json.h"

int32_t json_ayristir(const char *giris, size_t uzunluk, json_belirtec_t *belirtecler, size_t kapasite,
                      size_t *hata_konumu)
{
    (void)giris;
    (void)belirtecler;
    (void)kapasite;
    if (hata_konumu != NULL) {
        *hata_konumu = uzunluk;
    }
    return JSON_HATA_EKSIK;
}

int32_t json_dizgi_coz(const char *giris, const json_belirtec_t *b, char *cikti, size_t kapasite)
{
    (void)giris;
    (void)b;
    (void)cikti;
    (void)kapasite;
    return -2;
}
