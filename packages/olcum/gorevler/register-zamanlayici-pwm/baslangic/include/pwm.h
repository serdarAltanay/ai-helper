/* pwm.h - STM32 genel amaçlı 16 bit zamanlayıcı (TIMx) ile PWM üretimi. */
#ifndef PWM_H
#define PWM_H

#include <stdint.h>

typedef struct {
    volatile uint32_t CR1;   /* bit0 CEN, bit1 UDIS, bit2 URS, bit3 OPM, bit4 DIR, bit6:5 CMS, bit7 ARPE, bit9:8 CKD */
    volatile uint32_t CR2;
    volatile uint32_t SMCR;
    volatile uint32_t DIER;
    volatile uint32_t SR;
    volatile uint32_t EGR;   /* bit0 UG: yazılınca PSC/ARR gölge register'larına yüklenir */
    volatile uint32_t CCMR1; /* kanal 1: bit 7:0, kanal 2: bit 15:8 */
    volatile uint32_t CCMR2; /* kanal 3: bit 7:0, kanal 4: bit 15:8 */
    volatile uint32_t CCER;  /* kanal x: CCxE bit 4(x-1), CCxP bit 4(x-1)+1 */
    volatile uint32_t CNT;
    volatile uint32_t PSC;   /* 16 bit */
    volatile uint32_t ARR;   /* 16 bit */
    volatile uint32_t RCR;
    volatile uint32_t CCR[4];
} tim_regs_t;

#define TIM_CR1_CEN  (1u << 0)
#define TIM_CR1_DIR  (1u << 4)
#define TIM_CR1_CMS  (3u << 5)
#define TIM_CR1_CMS_MERKEZ1 (1u << 5)
#define TIM_CR1_ARPE (1u << 7)
#define TIM_EGR_UG   (1u << 0)

/* CCMR içindeki bir kanalın 8 bitlik alanı:
 * bit1:0 CCxS (00 = çıkış), bit2 OCxFE, bit3 OCxPE (önyükleme), bit6:4 OCxM (110 = PWM mod 1), bit7 OCxCE */

/* Zamanlayıcı frekansını ayarlar. merkez != 0 ise merkez hizalı (yukarı-aşağı) sayım kullanılır.
 * Başarıda 0, PWM üretilemiyorsa ya da girdi geçersizse -1 döndürür (bu durumda register'lara dokunmaz). */
int pwm_frekans_ayarla(tim_regs_t *t, uint32_t saat_hz, uint32_t pwm_hz, int merkez);

/* kanal (1..4) çıkışını PWM mod 1 olarak ayarlar ve etkinleştirir; ters != 0 ise çıkış polaritesi ters. */
int pwm_kanal_ayarla(tim_regs_t *t, uint8_t kanal, int ters);

/* kanal (1..4) görev oranını binde cinsinden (0..1000) ayarlar. */
int pwm_gorev_ayarla(tim_regs_t *t, uint8_t kanal, uint16_t binde);

/* Register'lardaki PSC/ARR/CMS değerlerine göre gerçek PWM frekansını mili-Hz olarak (aşağı yuvarlanmış) döndürür. */
uint64_t pwm_frekans_mhz(const tim_regs_t *t, uint32_t saat_hz);

/* Sayacı başlatır (CEN). */
void pwm_baslat(tim_regs_t *t);

#endif
