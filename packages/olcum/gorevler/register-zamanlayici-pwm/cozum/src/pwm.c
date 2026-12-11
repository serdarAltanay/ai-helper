#include "pwm.h"

#include <stddef.h>

static int merkez_mi(const tim_regs_t *t) { return (t->CR1 & TIM_CR1_CMS) != 0u; }

int pwm_frekans_ayarla(tim_regs_t *t, uint32_t saat_hz, uint32_t pwm_hz, int merkez)
{
    if (t == NULL || saat_hz == 0u || pwm_hz == 0u) {
        return -1;
    }
    const uint64_t carpan = merkez ? 2u : 1u;
    const uint64_t azami = merkez ? 65535u : 65536u; /* merkez: ARR, kenar: ARR+1 */
    const uint64_t asgari = merkez ? 1u : 2u;
    const uint64_t s = saat_hz;
    const uint64_t adim = (uint64_t)pwm_hz * carpan;

    /* Alt sınırdan başlayıp yuvarlanmış periyodun sığdığı ilk (PSC+1) değerine kadar ilerle (en çok birkaç adım). */
    uint64_t q = s / (adim * (azami + 1u));
    if (q == 0u) {
        q = 1u;
    }
    uint64_t n = 0;
    for (;; q++) {
        if (q > 65536u) {
            return -1;
        }
        const uint64_t payda = q * adim;
        n = (2u * s + payda) / (2u * payda); /* en yakına, yarıda yukarı */
        if (n <= azami) {
            break;
        }
    }
    if (n < asgari) {
        return -1;
    }

    t->PSC = (uint32_t)(q - 1u);
    t->ARR = (uint32_t)(merkez ? n : n - 1u);
    uint32_t cr1 = t->CR1;
    cr1 &= ~TIM_CR1_CMS;
    if (merkez) {
        cr1 |= TIM_CR1_CMS_MERKEZ1;
    } else {
        cr1 &= ~TIM_CR1_DIR;
    }
    cr1 |= TIM_CR1_ARPE;
    t->CR1 = cr1;
    t->EGR = TIM_EGR_UG;
    return 0;
}

int pwm_kanal_ayarla(tim_regs_t *t, uint8_t kanal, int ters)
{
    if (t == NULL || kanal < 1u || kanal > 4u) {
        return -1;
    }
    const uint32_t k = (uint32_t)kanal - 1u;
    volatile uint32_t *ccmr = (k < 2u) ? &t->CCMR1 : &t->CCMR2;
    const uint32_t kaydir = (k & 1u) * 8u;
    uint32_t v = *ccmr;
    v &= ~(0xFFu << kaydir);
    v |= (0x68u << kaydir); /* OCxM = 110, OCxPE = 1, CCxS = 00 */
    *ccmr = v;

    uint32_t ccer = t->CCER;
    const uint32_t e = 1u << (4u * k);
    const uint32_t p = 1u << (4u * k + 1u);
    ccer |= e;
    if (ters) {
        ccer |= p;
    } else {
        ccer &= ~p;
    }
    t->CCER = ccer;
    return 0;
}

int pwm_gorev_ayarla(tim_regs_t *t, uint8_t kanal, uint16_t binde)
{
    if (t == NULL || kanal < 1u || kanal > 4u || binde > 1000u) {
        return -1;
    }
    const uint64_t n = merkez_mi(t) ? (uint64_t)t->ARR : (uint64_t)t->ARR + 1u;
    t->CCR[kanal - 1u] = (uint32_t)((2u * (uint64_t)binde * n + 1000u) / 2000u);
    return 0;
}

uint64_t pwm_frekans_mhz(const tim_regs_t *t, uint32_t saat_hz)
{
    const uint64_t n = merkez_mi(t) ? 2u * (uint64_t)t->ARR : (uint64_t)t->ARR + 1u;
    const uint64_t payda = ((uint64_t)t->PSC + 1u) * n;
    if (payda == 0u) {
        return 0u;
    }
    return ((uint64_t)saat_hz * 1000u) / payda;
}

void pwm_baslat(tim_regs_t *t) { t->CR1 |= TIM_CR1_CEN; }
