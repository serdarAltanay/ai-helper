#include "pid.h"

int pid_baslat(pid_denetci_t *p, float kp, float ki, float kd, float dt, float cikis_min, float cikis_max, float d_alfa)
{
    (void)p; (void)kp; (void)ki; (void)kd; (void)dt; (void)cikis_min; (void)cikis_max; (void)d_alfa;
    return -1; /* TODO */
}

void pid_sifirla(pid_denetci_t *p)
{
    (void)p; /* TODO */
}

float pid_guncelle(pid_denetci_t *p, float hedef, float olcum)
{
    (void)p; (void)hedef; (void)olcum;
    return 0.0f; /* TODO */
}
