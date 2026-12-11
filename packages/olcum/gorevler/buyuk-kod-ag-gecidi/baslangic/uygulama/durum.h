#ifndef DURUM_H
#define DURUM_H

#include <stdint.h>

typedef struct {
    uint32_t gonderilen;  /* kuyruğa alınan çerçeve sayısı */
    uint16_t crc_hata;    /* CRC/uzunluk hatalı alınan çerçeve */
    uint16_t sensor_hata; /* başarısız sensör okuması */
    uint16_t kuyruk_dolu; /* kuyruk dolu olduğu için atılan çerçeve */
} durum_t;

durum_t *durum(void);
void durum_sifirla(void);

#endif
