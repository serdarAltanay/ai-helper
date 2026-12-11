#ifndef UYGULAMA_H
#define UYGULAMA_H

/* Donanımı (HAL üzerinden) kurar, açılış mesajını gönderir ve kesmeleri açar. */
void uygulama_baslat(void);

/* Ana döngünün bir turu: o ana kadar biriken tüm zamanlayıcı tiklerini işler. Bloklamaz. */
void uygulama_adim(void);

#endif
