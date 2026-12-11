#include "surucu/uart_surucu.h"

#include "config/gecit_ayar.h"
#include "hal/hal_uart.h"

/*
 * Sıfır kopyalı gönderim: kuyrukta çerçevelerin kendisi değil, (adres, uzunluk) tanımları tutulur.
 * Böylece çerçeve başına bellek kopyası yapılmaz; bayt sınırı yine GECIT_UART_KUYRUK_BAYT'tır.
 */

#define TANIM_ADET 16u

typedef struct {
    const uint8_t *veri;
    size_t n;
} tanim_t;

static tanim_t tanimlar_[TANIM_ADET];
static size_t tanim_bas_;
static size_t tanim_adet_;
static size_t gonderilen_; /* ilk tanımın gönderilmiş bayt sayısı */
static size_t bekleyen_bayt_;

void uart_baslat(void)
{
    tanim_bas_ = 0;
    tanim_adet_ = 0;
    gonderilen_ = 0;
    bekleyen_bayt_ = 0;
}

size_t uart_kuyruk_bos_yer(void) { return GECIT_UART_KUYRUK_BAYT - bekleyen_bayt_; }

bool uart_gonder(const uint8_t *veri, size_t n)
{
    if (n == 0u || n > uart_kuyruk_bos_yer() || tanim_adet_ == TANIM_ADET) {
        return false;
    }
    tanim_t *t = &tanimlar_[(tanim_bas_ + tanim_adet_) % TANIM_ADET];
    t->veri = veri;
    t->n = n;
    tanim_adet_++;
    bekleyen_bayt_ += n;
    return true;
}

void uart_isle(void)
{
    while (tanim_adet_ > 0u && hal_uart_hazir()) {
        const tanim_t *t = &tanimlar_[tanim_bas_];
        hal_uart_gonder(t->veri[gonderilen_]);
        gonderilen_++;
        bekleyen_bayt_--;
        if (gonderilen_ == t->n) {
            gonderilen_ = 0;
            tanim_bas_ = (tanim_bas_ + 1u) % TANIM_ADET;
            tanim_adet_--;
        }
    }
}

bool uart_al(uint8_t *bayt) { return hal_uart_al(bayt); }
