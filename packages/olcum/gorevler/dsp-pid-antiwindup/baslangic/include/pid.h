/* pid.h - ayrık zamanlı PID denetleyici (ölçüm üzerinden türev, koşullu integral ile anti-windup). */
#ifndef PID_H
#define PID_H

typedef struct {
    float kp, ki, kd;
    float dt;           /* örnekleme aralığı, s (> 0) */
    float cikis_min;
    float cikis_max;    /* cikis_min < cikis_max */
    float d_alfa;       /* türev süzgeci: d = d_alfa·d_önceki + (1 − d_alfa)·d_ham; 0 = süzgeç yok, [0, 1) */
    /* durum (pid_sifirla ile sıfırlanır) */
    float integral;
    float d_onceki;
    float olcum_onceki;
    int ilk;
} pid_denetci_t;

/* Parametreleri yükler ve durumu sıfırlar. Geçersiz parametrede -1, değilse 0. */
int pid_baslat(pid_denetci_t *p, float kp, float ki, float kd, float dt, float cikis_min, float cikis_max, float d_alfa);

/* Durumu sıfırlar (parametreler kalır). */
void pid_sifirla(pid_denetci_t *p);

/* Bir denetim adımı: sınırlanmış çıkışı döndürür. */
float pid_guncelle(pid_denetci_t *p, float hedef, float olcum);

#endif
