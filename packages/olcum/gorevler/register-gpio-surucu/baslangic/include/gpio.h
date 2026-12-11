/* gpio.h - STM32 benzeri GPIO portu için sürücü arayüzü.
 * Register bloğu gerçek donanımda sabit adreste durur; testlerde RAM'deki bir yapıdır. */
#ifndef GPIO_H
#define GPIO_H

#include <stdint.h>

typedef struct {
    volatile uint32_t MODER;   /* pin başına 2 bit: 00 giriş, 01 çıkış, 10 alternatif, 11 analog */
    volatile uint32_t OTYPER;  /* pin başına 1 bit (alt 16 bit): 0 itme-çekme, 1 açık savak */
    volatile uint32_t OSPEEDR; /* pin başına 2 bit: 0..3 hız */
    volatile uint32_t PUPDR;   /* pin başına 2 bit: 00 yok, 01 yukarı çekme, 10 aşağı çekme */
    volatile uint32_t IDR;     /* giriş verisi, salt okunur (alt 16 bit) */
    volatile uint32_t ODR;     /* çıkış verisi (alt 16 bit) */
    volatile uint32_t BSRR;    /* salt yazılır: bit n (0..15) pini 1 yapar, bit n+16 pini 0 yapar */
    volatile uint32_t LCKR;
    volatile uint32_t AFR[2];  /* pin başına 4 bit: AFR[0] pin 0..7, AFR[1] pin 8..15 */
} gpio_regs_t;

typedef enum { GPIO_GIRIS = 0, GPIO_CIKIS = 1, GPIO_ALTERNATIF = 2, GPIO_ANALOG = 3 } gpio_mod_t;
typedef enum { GPIO_ITME_CEKME = 0, GPIO_ACIK_SAVAK = 1 } gpio_cikis_t;
typedef enum { GPIO_CEKME_YOK = 0, GPIO_YUKARI = 1, GPIO_ASAGI = 2 } gpio_cekme_t;

typedef struct {
    gpio_mod_t mod;
    gpio_cikis_t cikis;
    uint8_t hiz;          /* 0..3 */
    gpio_cekme_t cekme;
    uint8_t af;           /* 0..15, yalnızca GPIO_ALTERNATIF modunda kullanılır */
} gpio_ayar_t;

/* Pini ayarlar. Başarıda 0, geçersiz bağımsız değişkende -1 döndürür. */
int gpio_ayarla(gpio_regs_t *port, uint8_t pin, const gpio_ayar_t *ayar);

/* Pini deger != 0 ise 1'e, değilse 0'a çeker. */
void gpio_yaz(gpio_regs_t *port, uint8_t pin, int deger);

/* maske'deki her pini degerler'deki karşılık gelen bite göre 1 ya da 0 yapar. */
void gpio_maske_yaz(gpio_regs_t *port, uint16_t maske, uint16_t degerler);

/* Pinin giriş seviyesini 0 ya da 1 olarak döndürür. */
int gpio_oku(const gpio_regs_t *port, uint8_t pin);

/* Pinin çıkış seviyesini tersine çevirir. */
void gpio_degistir(gpio_regs_t *port, uint8_t pin);

#endif
