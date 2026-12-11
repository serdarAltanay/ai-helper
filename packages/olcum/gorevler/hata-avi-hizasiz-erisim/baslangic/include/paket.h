#ifndef PAKET_H
#define PAKET_H

/*
 * Telemetri akışı ayrıştırıcı.
 *
 * Kablo biçimi (tümü küçük uçlu / little-endian, dolgu yok):
 *   bayt 0..1  tip      (uint16)
 *   bayt 2..3  uzunluk  (uint16, yük bayt sayısı)
 *   bayt 4..7  zaman    (uint32)
 *   bayt 8..   yük      (uzunluk bayt)
 * Paketler akışta arka arkaya gelir; akış tamponu herhangi bir adreste başlayabilir (hizalı olmak
 * zorunda değildir). Kod hedef işlemcinin bayt sırasına ve hizalama kurallarına bağlı olmamalı.
 */

#include <stddef.h>
#include <stdint.h>

typedef struct {
    uint16_t tip;
    uint16_t uzunluk;
    uint32_t zaman;
} paket_baslik_t;

typedef struct {
    paket_baslik_t baslik;
    const uint8_t *yuk; /* akış tamponunun içini gösterir */
} paket_t;

/* boyut < 8 ise -1, değilse başlığı çözer ve 0 döner. */
int paket_baslik_oku(const uint8_t *tampon, size_t boyut, paket_baslik_t *b);

/*
 * Akışın başından itibaren tam paketleri (başlık + yükün tamamı) ayrıştırır, en fazla azami tanesini
 * paketler[]'e yazar ve *adet'e sayısını koyar. Eksik bir pakete ya da azami sayıya ulaşınca durur.
 * Tüketilen bayt sayısını (yazılan paketlerin toplam boyu) döndürür. paketler[azami] ve ötesine yazmaz.
 */
size_t paket_ayikla(const uint8_t *akis, size_t boyut, paket_t *paketler, size_t azami, size_t *adet);

/* Verinin küçük uçlu uint32 sözcüklerinin toplamı (mod 2^32). Sondaki 1..3 bayt, sıfırla
 * doldurulmuş son bir sözcük olarak eklenir. */
uint32_t paket_toplam_kontrol(const uint8_t *veri, size_t n);

/* Küçük uçlu IEEE-754 tek duyarlıklı sayı. */
float paket_float_oku(const uint8_t *p);

#endif
