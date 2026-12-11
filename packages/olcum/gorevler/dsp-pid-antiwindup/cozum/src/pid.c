#include "pid.h"

#include <stddef.h>

static float sinirla(float v, float alt, float ust)
{
    if (v > ust) {
        return ust;
    }
    if (v < alt) {
        return alt;
    }
    return v;
}

int pid_baslat(pid_denetci_t *p, float kp, float ki, float kd, float dt, float cikis_min, float cikis_max, float d_alfa)
{
    if (p == NULL || !(dt > 0.0f) || !(cikis_min < cikis_max) || !(d_alfa >= 0.0f && d_alfa < 1.0f)) {
        return -1;
    }
    p->kp = kp;
    p->ki = ki;
    p->kd = kd;
    p->dt = dt;
    p->cikis_min = cikis_min;
    p->cikis_max = cikis_max;
    p->d_alfa = d_alfa;
    pid_sifirla(p);
    return 0;
}

void pid_sifirla(pid_denetci_t *p)
{
    p->integral = 0.0f;
    p->d_onceki = 0.0f;
    p->olcum_onceki = 0.0f;
    p->ilk = 1;
}

float pid_guncelle(pid_denetci_t *p, float hedef, float olcum)
{
    const float e = hedef - olcum;
    const float P = p->kp * e;

    float d_ham = 0.0f;
    if (!p->ilk) {
        d_ham = -p->kd * (olcum - p->olcum_onceki) / p->dt;
    }
    const float D = p->d_alfa * p->d_onceki + (1.0f - p->d_alfa) * d_ham;
    p->d_onceki = D;
    p->olcum_onceki = olcum;
    p->ilk = 0;

    const float aday = sinirla(p->integral + p->ki * e * p->dt, p->cikis_min, p->cikis_max);
    const float u_aday = P + aday + D;
    const int ust_doyum = (u_aday > p->cikis_max) && (e > 0.0f);
    const int alt_doyum = (u_aday < p->cikis_min) && (e < 0.0f);
    if (!ust_doyum && !alt_doyum) {
        p->integral = aday;
    }
    return sinirla(P + p->integral + D, p->cikis_min, p->cikis_max);
}
