#ifndef PROTOKOL_H
#define PROTOKOL_H

/*
 * Seri hat protokolü, sürüm 2.
 *
 * Çerçeve:  BASLA (0x7E) | UZ | KOMUT | YUK[UZ] | CRC_L | CRC_H
 *   UZ  : yük bayt sayısı, 0..PROTOKOL_AZAMI_YUK. Daha büyük UZ geçersizdir: alıcı çerçeveyi atar
 *         (hatali sayacını artırır) ve bir sonraki BASLA baytını bekler.
 *   CRC : CRC-16/CCITT-FALSE (polinom 0x1021, başlangıç 0xFFFF, yansıtma yok, son XOR yok);
 *         UZ, KOMUT ve YUK baytları üzerinden hesaplanır, küçük uçlu gönderilir (önce düşük bayt).
 * Bayt doldurma yoktur; yük içinde 0x7E geçebilir.
 *
 * Yük TLV öğelerinden oluşur: TIP (1) | UZ (1) | DEGER[UZ]. Tamsayılar küçük uçludur.
 */

#include <stddef.h>
#include <stdint.h>

#define PROTOKOL_BASLA 0x7Eu
#define PROTOKOL_AZAMI_YUK 64u
#define PROTOKOL_AZAMI_CERCEVE (PROTOKOL_AZAMI_YUK + 5u)

/* Komutlar ve beklenen TLV'ler */
#define KOMUT_PARAM_YAZ 0x10u /* TLV_PARAM_NO (1 bayt) + TLV_U32 (4 bayt) */
#define KOMUT_PARAM_OKU 0x11u /* TLV_PARAM_NO (1 bayt); yanıt: durum + TLV_U32 */
#define KOMUT_FLASH_YAZ 0x20u /* TLV_ADRES (4 bayt) + TLV_VERI (1..n bayt) */

#define TLV_PARAM_NO 0x01u
#define TLV_U32 0x02u
#define TLV_ADRES 0x03u
#define TLV_VERI 0x04u

/* Yanıt yükünün ilk baytı: durum */
#define DURUM_TAMAM 0x00u
#define DURUM_BICIM 0x01u  /* eksik ya da yanlış uzunlukta TLV, bozuk TLV dizilimi */
#define DURUM_ARALIK 0x02u /* parametre numarası ya da flash aralığı geçersiz */
#define DURUM_KOMUT 0x03u  /* bilinmeyen komut */

typedef struct {
    uint8_t komut;
    uint8_t uz;
    uint8_t yuk[PROTOKOL_AZAMI_YUK];
} cerceve_t;

/* ---- crc.c */
uint16_t crc16_ccitt(uint16_t crc, const uint8_t *veri, size_t n);

/* ---- cerceve.c: bayt bayt çerçeve alıcısı */
typedef enum { AL_BASLA, AL_UZ, AL_KOMUT, AL_YUK, AL_CRC_L, AL_CRC_H } alici_durum_t;

typedef struct {
    alici_durum_t durum;
    uint8_t sayac;   /* alınan yük baytı */
    uint16_t crc;    /* şimdiye kadar hesaplanan CRC */
    uint8_t crc_l;   /* alınan CRC'nin ilk (düşük) baytı */
    cerceve_t cerceve;
    uint32_t hatali; /* CRC ya da UZ nedeniyle atılan çerçeve sayısı */
} alici_t;

void alici_baslat(alici_t *a);
/* Bir bayt işler. Geçerli bir çerçeve tamamlandığında 1 döner (a->cerceve dolu), aksi halde 0. */
int alici_bayt(alici_t *a, uint8_t bayt);

/* ---- tlv.c */
typedef struct {
    uint8_t tip;
    uint8_t uz;
    const uint8_t *deger;
} tlv_t;

/* yuk[0..n) içinde tipi `tip` olan ilk öğeyi arar. 0: bulundu (*cikti dolu); -1: yok; -2: aranan
 * öğeden önce ya da kendisinde yükün dışına taşan bozuk bir öğe var. */
int tlv_bul(const uint8_t *yuk, size_t n, uint8_t tip, tlv_t *cikti);

/* ---- komut.c */
#define PARAM_SAYISI 16u
#define FLASH_BOYUT 4096u

typedef struct {
    uint32_t param[PARAM_SAYISI];
    uint8_t flash[FLASH_BOYUT];
} cihaz_durum_t;

/* Komutu yürütür, yanıt yükünü (ilk bayt durum) yanit[]'e yazar ve uzunluğunu döner.
 * yanit en az PROTOKOL_AZAMI_YUK bayttır. Hatalı istekte durum dışında hiçbir şey değişmez. */
size_t komut_isle(cihaz_durum_t *d, const cerceve_t *c, uint8_t *yanit);

/* ---- yanit.c */
/* Çerçeveyi cikis[0..kapasite)'e kodlar; yazılan toplam bayt sayısını, sığmazsa 0 döner. */
size_t yanit_kodla(uint8_t komut, const uint8_t *yuk, size_t uz, uint8_t *cikis, size_t kapasite);

#endif
