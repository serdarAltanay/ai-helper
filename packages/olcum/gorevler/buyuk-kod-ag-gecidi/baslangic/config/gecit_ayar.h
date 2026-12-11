#ifndef GECIT_AYAR_H
#define GECIT_AYAR_H

/* Derleme zamanı yapılandırması (bütün modüller için ortak). */

#define GECIT_TIK_MS 10u                     /* zamanlayıcı tik süresi */
#define GECIT_ORNEK_PERIYOT_MS 100u          /* sensör örnekleme aralığı */
#define GECIT_VARSAYILAN_TELEMETRI_MS 1000u  /* telemetri aralığı (ayarlarda değiştirilebilir) */
#define GECIT_TELEMETRI_MIN_MS 100u
#define GECIT_TELEMETRI_MAX_MS 60000u
#define GECIT_VARSAYILAN_KIMLIK 0x2Au
#define GECIT_VARSAYILAN_PIL_BOLUCU_X100 200u /* pil gerilim bölücüsü: 2,00 */
#define GECIT_UART_KUYRUK_BAYT 512u
#define GECIT_GUNLUK_KAYIT 32u
#define GECIT_SENSOR_I2C_ADRES 0x48u
#define GECIT_PIL_ADC_KANALI 0u

#endif
