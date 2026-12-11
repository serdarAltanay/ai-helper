#ifndef PORT_SAHTE_H
#define PORT_SAHTE_H

/* Masaüstü port katmanı: kritik bölge çağrılarını sayar ve kural ihlallerini kaydeder. */

extern int port_derinlik;              /* şu anki kritik bölge derinliği (0 ya da 1 olmalı) */
extern unsigned long port_giris;       /* toplam giriş sayısı */
extern unsigned long port_ic_ice;      /* kritik bölge içindeyken yeniden giriş */
extern unsigned long port_dengesiz;    /* girmeden çıkış */

void port_sifirla(void);

#endif
