#include "uygulama/gecit.h"

#include <stdbool.h>
#include <stddef.h>

#include "config/gecit_ayar.h"
#include "hal/hal_saat.h"
#include "protokol/cerceve.h"
#include "protokol/komut.h"
#include "protokol/telemetri.h"
#include "surucu/adc_kanal.h"
#include "surucu/sicaklik_sensor.h"
#include "surucu/uart_surucu.h"
#include "util/gunluk.h"
#include "uygulama/ayarlar.h"
#include "uygulama/durum.h"
#include "uygulama/olcum.h"
#include "uygulama/zamanlayici.h"

enum { GOREV_ORNEK = 0, GOREV_TELEMETRI = 1 };

static olcum_toplayici_t toplayici_;
static cerceve_ayristirici_t ayristirici_;
static uint16_t sira_;
static bool sensor_hazir_;
static bool sensor_hatasi_;

static void cerceve_gonder(uint8_t tip, const uint8_t *yuk, size_t n)
{
    size_t boy = 0;
    const uint8_t *c = cerceve_olustur(tip, yuk, n, &boy);
    if (c != NULL && uart_gonder(c, boy)) {
        durum()->gonderilen++;
    } else {
        durum()->kuyruk_dolu++;
        gunluk_yaz(GUNLUK_KUYRUK_DOLU, tip);
    }
}

static void ornek_gorevi(void)
{
    sensor_olcum_t s;
    if (!sensor_hazir_) {
        sensor_hazir_ = sensor_baslat() == 0;
    }
    if (sensor_hazir_ && sensor_oku(&s) == 0) {
        const uint16_t pil = adc_mv(GECIT_PIL_ADC_KANALI, ayarlar_al()->pil_bolucu_x100);
        olcum_ekle(&toplayici_, s.sicaklik_c, s.nem_c, pil);
        return;
    }
    sensor_hazir_ = false;
    sensor_hatasi_ = true;
    durum()->sensor_hata++;
    gunluk_yaz(GUNLUK_SENSOR_HATASI, 0);
}

static void telemetri_gorevi(void)
{
    telemetri_t t = {0};
    olcum_ozet_t oz;
    t.kimlik = ayarlar_al()->kimlik;
    t.sira = sira_++;
    t.zaman_ms = hal_saat_ms();
    if (olcum_ozet(&toplayici_, &oz)) {
        t.sicaklik_ort = oz.sicaklik_ort;
        t.sicaklik_min = oz.sicaklik_min;
        t.sicaklik_max = oz.sicaklik_max;
        t.nem_ort = oz.nem_ort;
        t.pil_mv = oz.pil_ort;
        t.ornek_sayisi = (uint8_t)(oz.adet > 255u ? 255u : oz.adet);
    } else {
        t.bayraklar |= TELEMETRI_BAYRAK_ORNEK_YOK;
    }
    if (sensor_hatasi_) {
        t.bayraklar |= TELEMETRI_BAYRAK_SENSOR_HATASI;
    }
    uint8_t yuk[TELEMETRI_YUK_BOYU];
    const size_t n = telemetri_kodla(&t, yuk, sizeof yuk);
    cerceve_gonder(TELEMETRI_TIP, yuk, n);
    olcum_sifirla(&toplayici_);
    sensor_hatasi_ = false;
}

static void telemetri_zamanla(void)
{
    /* zamanlayici_kur periyodu tik (GECIT_TIK_MS) biriminde ister; ayar ms cinsinden. */
    zamanlayici_kur(GOREV_TELEMETRI, ayarlar_al()->telemetri_ms / GECIT_TIK_MS, telemetri_gorevi, hal_saat_ms());
}

void gecit_baslat(void)
{
    durum_sifirla();
    gunluk_temizle();
    zamanlayici_sifirla();
    uart_baslat();
    cerceve_ayristirici_baslat(&ayristirici_);
    olcum_sifirla(&toplayici_);
    sira_ = 0;
    sensor_hatasi_ = false;
    if (ayarlar_yukle() != 0) {
        gunluk_yaz(GUNLUK_AYAR_VARSAYILAN, 0);
    }
    sensor_hazir_ = sensor_baslat() == 0;
    zamanlayici_kur(GOREV_ORNEK, GECIT_ORNEK_PERIYOT_MS / GECIT_TIK_MS, ornek_gorevi, hal_saat_ms());
    telemetri_zamanla();
    gunluk_yaz(GUNLUK_BASLADI, 0);
}

void gecit_adim(void)
{
    uint8_t b;
    while (uart_al(&b)) {
        const int r = cerceve_bayt_isle(&ayristirici_, b);
        if (r < 0) {
            durum()->crc_hata++;
            gunluk_yaz(GUNLUK_CRC_HATASI, 0);
        } else if (r > 0) {
            uint8_t yanit[KOMUT_YANIT_AZAMI];
            const size_t n = komut_isle(ayristirici_.tip, ayristirici_.yuk, ayristirici_.uzunluk, yanit);
            gunluk_yaz(GUNLUK_KOMUT, ayristirici_.tip);
            cerceve_gonder((uint8_t)(ayristirici_.tip | KOMUT_YANIT_BITI), yanit, n);
            if (ayristirici_.tip == KOMUT_PERIYOT && yanit[0] == KOMUT_TAMAM) {
                telemetri_zamanla();
            }
        }
    }
    zamanlayici_isle(hal_saat_ms());
    uart_isle();
}
