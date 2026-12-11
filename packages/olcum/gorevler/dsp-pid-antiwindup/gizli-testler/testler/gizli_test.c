#include <math.h>

#include "pid.h"
#include "test.h"

/* testin bağımsız başvuru modeli (double ile) */
typedef struct {
    double kp, ki, kd, dt, mn, mx, a;
    double I, d, onceki;
    int ilk;
} ref_t;

static void ref_kur(ref_t *r, double kp, double ki, double kd, double dt, double mn, double mx, double a)
{
    r->kp = kp; r->ki = ki; r->kd = kd; r->dt = dt; r->mn = mn; r->mx = mx; r->a = a;
    r->I = 0; r->d = 0; r->onceki = 0; r->ilk = 1;
}

static double sin_(double v, double a, double b) { return v > b ? b : (v < a ? a : v); }

static double ref_adim(ref_t *r, double h, double y)
{
    double e = h - y;
    double P = r->kp * e;
    double dh = r->ilk ? 0.0 : -r->kd * (y - r->onceki) / r->dt;
    double D = r->a * r->d + (1.0 - r->a) * dh;
    r->d = D;
    r->onceki = y;
    r->ilk = 0;
    double aday = sin_(r->I + r->ki * e * r->dt, r->mn, r->mx);
    double u = P + aday + D;
    if (!((u > r->mx && e > 0) || (u < r->mn && e < 0))) {
        r->I = aday;
    }
    return sin_(P + r->I + D, r->mn, r->mx);
}

static int yakin(double a, double b) { return fabs(a - b) <= 1e-3 * (1.0 + fabs(a)); }

/* birinci dereceden tesis: y' = (K·u − y)/tau */
static void kapali_dongu(double kp, double ki, double kd, double a, double mn, double mx, const double *hedef, int n)
{
    pid_denetci_t p;
    ref_t r;
    const double dt = 0.01;
    TEST_ESIT(0, pid_baslat(&p, (float)kp, (float)ki, (float)kd, (float)dt, (float)mn, (float)mx, (float)a));
    ref_kur(&r, kp, ki, kd, dt, mn, mx, a);
    double y1 = 0;
    double y2 = 0;
    int hata = 0;
    for (int i = 0; i < n && hata < 3; i++) {
        double u1 = pid_guncelle(&p, (float)hedef[i], (float)y1);
        double u2 = ref_adim(&r, hedef[i], y2);
        if (!yakin(u2, u1)) {
            printf("  adim %d: beklenen %.6f gelen %.6f\n", i, u2, u1);
            hata++;
        }
        y1 += dt * (2.0 * u1 - y1) / 0.5;
        y2 += dt * (2.0 * u2 - y2) / 0.5;
    }
    TEST_ESIT(0, hata);
}

static void gecersiz_parametre(void)
{
    pid_denetci_t p;
    TEST_ESIT(-1, pid_baslat(&p, 1, 1, 0, 0.0f, -1, 1, 0));
    TEST_ESIT(-1, pid_baslat(&p, 1, 1, 0, 0.01f, 1, 1, 0));
    TEST_ESIT(-1, pid_baslat(&p, 1, 1, 0, 0.01f, 2, 1, 0));
    TEST_ESIT(-1, pid_baslat(&p, 1, 1, 0, 0.01f, -1, 1, 1.0f));
    TEST_ESIT(-1, pid_baslat(&p, 1, 1, 0, 0.01f, -1, 1, -0.1f));
    TEST_ESIT(-1, pid_baslat(NULL, 1, 1, 0, 0.01f, -1, 1, 0));
    TEST_ESIT(0, pid_baslat(&p, 1, 1, 0, 0.01f, -1, 1, 0.5f));
}

static void integral_birikir(void)
{
    pid_denetci_t p;
    TEST_ESIT(0, pid_baslat(&p, 0.0f, 10.0f, 0.0f, 0.1f, -100.0f, 100.0f, 0.0f));
    TEST_YAKIN(2.0, pid_guncelle(&p, 2.0f, 0.0f), 1e-4);
    TEST_YAKIN(4.0, pid_guncelle(&p, 2.0f, 0.0f), 1e-4);
    TEST_YAKIN(3.0, pid_guncelle(&p, -1.0f, 0.0f), 1e-4);
}

static void olcum_uzerinden_turev(void)
{
    /* hedef sıçrar, ölçüm sabit: türev katkısı olmamalı (türev tekmesi yok) */
    pid_denetci_t p;
    TEST_ESIT(0, pid_baslat(&p, 1.0f, 0.0f, 5.0f, 0.01f, -1000.0f, 1000.0f, 0.0f));
    TEST_YAKIN(0.0, pid_guncelle(&p, 0.0f, 0.0f), 1e-4);
    TEST_YAKIN(10.0, pid_guncelle(&p, 10.0f, 0.0f), 1e-4);
    /* ölçüm 0.1 artınca: P = 9.9, D = -5·0.1/0.01 = -50 */
    TEST_YAKIN(-40.1, pid_guncelle(&p, 10.0f, 0.1f), 1e-3);
}

static void ilk_adimda_turev_yok(void)
{
    pid_denetci_t p;
    TEST_ESIT(0, pid_baslat(&p, 0.0f, 0.0f, 3.0f, 0.01f, -1000.0f, 1000.0f, 0.0f));
    TEST_YAKIN(0.0, pid_guncelle(&p, 0.0f, 50.0f), 1e-4);
    TEST_YAKIN(-300.0, pid_guncelle(&p, 0.0f, 51.0f), 1e-3);
}

static void turev_suzgeci(void)
{
    pid_denetci_t p;
    TEST_ESIT(0, pid_baslat(&p, 0.0f, 0.0f, 1.0f, 0.1f, -1000.0f, 1000.0f, 0.75f));
    TEST_YAKIN(0.0, pid_guncelle(&p, 0.0f, 0.0f), 1e-5);
    TEST_YAKIN(-2.5, pid_guncelle(&p, 0.0f, 1.0f), 1e-4);    /* d_ham = -10 */
    TEST_YAKIN(-1.875, pid_guncelle(&p, 0.0f, 1.0f), 1e-4);  /* 0.75·(-2.5) */
}

static void anti_windup(void)
{
    /* uzun süre doyumda kaldıktan sonra hedef düşünce çıkış hemen doyumdan çıkmalı */
    pid_denetci_t p;
    TEST_ESIT(0, pid_baslat(&p, 1.0f, 5.0f, 0.0f, 0.01f, 0.0f, 10.0f, 0.0f));
    for (int i = 0; i < 2000; i++) {
        (void)pid_guncelle(&p, 100.0f, 0.0f);
    }
    TEST_KONTROL(p.integral <= 10.0f);
    float u = pid_guncelle(&p, 0.0f, 5.0f); /* e = -5 */
    TEST_KONTROL(u < 10.0f);
}

static void integral_sinirlanir(void)
{
    pid_denetci_t p;
    TEST_ESIT(0, pid_baslat(&p, 0.0f, 100.0f, 0.0f, 0.1f, -5.0f, 5.0f, 0.0f));
    for (int i = 0; i < 50; i++) {
        (void)pid_guncelle(&p, -1.0f, 0.0f);
    }
    TEST_KONTROL(p.integral >= -5.0f);
    TEST_YAKIN(-5.0, pid_guncelle(&p, -1.0f, 0.0f), 1e-4);
}

static void kapali_dongu_basamak(void)
{
    double h[600];
    for (int i = 0; i < 600; i++) {
        h[i] = (i < 300) ? 1.0 : 0.25;
    }
    kapali_dongu(1.2, 3.0, 0.02, 0.5, -2.0, 2.0, h, 600);
}

static void kapali_dongu_doyumlu(void)
{
    double h[800];
    for (int i = 0; i < 800; i++) {
        h[i] = (i < 400) ? 5.0 : -1.0; /* tesisin ulaşamayacağı hedef: uzun doyum */
    }
    kapali_dongu(2.0, 4.0, 0.0, 0.0, -1.0, 1.0, h, 800);
}

static void sifirla(void)
{
    pid_denetci_t p;
    TEST_ESIT(0, pid_baslat(&p, 1.0f, 1.0f, 1.0f, 0.1f, -100.0f, 100.0f, 0.0f));
    (void)pid_guncelle(&p, 3.0f, 1.0f);
    (void)pid_guncelle(&p, 3.0f, 2.0f);
    pid_sifirla(&p);
    TEST_YAKIN(0.0, p.integral, 1e-9);
    TEST_YAKIN(2.2, pid_guncelle(&p, 3.0f, 1.0f), 1e-4); /* P=2, I=0.2, ilk adım D=0 */
    TEST_YAKIN(2.0, p.kp + p.ki, 1e-6);
}

int main(void)
{
    TEST_CALISTIR(gecersiz_parametre);
    TEST_CALISTIR(integral_birikir);
    TEST_CALISTIR(olcum_uzerinden_turev);
    TEST_CALISTIR(ilk_adimda_turev_yok);
    TEST_CALISTIR(turev_suzgeci);
    TEST_CALISTIR(anti_windup);
    TEST_CALISTIR(integral_sinirlanir);
    TEST_CALISTIR(kapali_dongu_basamak);
    TEST_CALISTIR(kapali_dongu_doyumlu);
    TEST_CALISTIR(sifirla);
    return TEST_SONUC();
}
