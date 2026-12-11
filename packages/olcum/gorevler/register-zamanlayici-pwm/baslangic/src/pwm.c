#include "pwm.h"

int pwm_frekans_ayarla(tim_regs_t *t, uint32_t saat_hz, uint32_t pwm_hz, int merkez)
{
    (void)t;
    (void)saat_hz;
    (void)pwm_hz;
    (void)merkez;
    return -1; /* TODO */
}

int pwm_kanal_ayarla(tim_regs_t *t, uint8_t kanal, int ters)
{
    (void)t;
    (void)kanal;
    (void)ters;
    return -1; /* TODO */
}

int pwm_gorev_ayarla(tim_regs_t *t, uint8_t kanal, uint16_t binde)
{
    (void)t;
    (void)kanal;
    (void)binde;
    return -1; /* TODO */
}

uint64_t pwm_frekans_mhz(const tim_regs_t *t, uint32_t saat_hz)
{
    (void)t;
    (void)saat_hz;
    return 0; /* TODO */
}

void pwm_baslat(tim_regs_t *t)
{
    (void)t;
    /* TODO */
}
