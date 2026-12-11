#ifndef SAHTE_HAL_H
#define SAHTE_HAL_H

/* Masaüstü testleri için sahte HAL: pin durumlarını, UART çıktısını ve LED geçişlerini kaydeder. */

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define SAHTE_AZAMI_GECIS 256u

typedef struct {
    uint32_t zaman; /* gecisin olduğu tik (sahte_tik sayısı) */
    bool seviye;
} sahte_gecis_t;

void sahte_sifirla(void);
/* Bir zamanlayıcı tiki üretir: kesmeler açıksa tik işlevi hemen, kapalıysa kesmeler açılınca çağrılır. */
void sahte_tik(void);
/* Düğmeyi basılı/bırakılmış yapar (basılı: pin düşük). */
void sahte_dugme(bool basili);

uint32_t sahte_zaman(void);
bool sahte_led(void);
size_t sahte_led_gecis_sayisi(void);
const sahte_gecis_t *sahte_led_gecisleri(void);
const char *sahte_uart(void);
uint32_t sahte_baud(void);
uint32_t sahte_tik_hz(void);
bool sahte_kesmeler_acik(void);
bool sahte_led_cikis_mi(void);
bool sahte_dugme_pullup_giris_mi(void);
/* Yanlış kullanım sayısı (çıkış olmayan pine yazma, giriş olmayan pinden okuma, UART açılmadan
 * yazma, zamanlayıcıyı iki kez başlatma...). Son hata metni sahte_son_hata()'da. */
unsigned sahte_hata_sayisi(void);
const char *sahte_son_hata(void);

#endif
