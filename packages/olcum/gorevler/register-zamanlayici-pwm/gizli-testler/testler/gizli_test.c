#include <string.h>

#include "pwm.h"
#include "test.h"

static tim_regs_t tim;

static void temizle(void) { memset((void *)&tim, 0, sizeof tim); }

static void kontrol_frekans(uint32_t saat, uint32_t f, int merkez, uint32_t psc, uint32_t arr)
{
    temizle();
    TEST_ESIT(0, pwm_frekans_ayarla(&tim, saat, f, merkez));
    TEST_ESIT(psc, tim.PSC);
    TEST_ESIT(arr, tim.ARR);
}

static void kenar_temel(void)
{
    kontrol_frekans(84000000u, 20000u, 0, 0u, 4199u);
    kontrol_frekans(84000000u, 50u, 0, 25u, 64614u);
    kontrol_frekans(72000000u, 1u, 0, 1098u, 65513u);
}

static void kenar_yuksek_frekans_tasmasiz(void)
{
    kontrol_frekans(84000000u, 100000u, 0, 0u, 839u);
    kontrol_frekans(4000000000u, 1u, 0, 61034u, 65535u);
}

static void kenar_tam_sinir(void)
{
    kontrol_frekans(65536u, 1u, 0, 0u, 65535u); /* ARR+1 = 65536 sığar */
}

static void kenar_yuvarlama_ve_ust_sinir(void)
{
    kontrol_frekans(84000000u, 56000000u, 0, 0u, 1u); /* 1.5 -> 2 */
    kontrol_frekans(84000000u, 50000000u, 0, 0u, 1u);
    temizle();
    tim.PSC = 77;
    tim.ARR = 88;
    TEST_ESIT(-1, pwm_frekans_ayarla(&tim, 84000000u, 60000000u, 0)); /* 1.4 -> 1 < 2 */
    TEST_ESIT(-1, pwm_frekans_ayarla(&tim, 84000000u, 0u, 0));
    TEST_ESIT(-1, pwm_frekans_ayarla(&tim, 0u, 1000u, 0));
    TEST_ESIT(77, tim.PSC);
    TEST_ESIT(88, tim.ARR);
}

static void merkez_hizali(void)
{
    kontrol_frekans(84000000u, 20000u, 1, 0u, 2100u);
    kontrol_frekans(84000000u, 10u, 1, 64u, 64615u);
    kontrol_frekans(168000000u, 3u, 1, 427u, 65421u);
    kontrol_frekans(84000000u, 43000000u, 1, 0u, 1u);
}

static void merkez_arr_16_bit_siniri(void)
{
    kontrol_frekans(131072u, 1u, 1, 1u, 32768u); /* ARR = 65536 sığmaz */
}

static void cr1_bitleri(void)
{
    temizle();
    tim.CR1 = TIM_CR1_CEN | (1u << 2) | TIM_CR1_DIR | TIM_CR1_CMS | (1u << 8);
    TEST_ESIT(0, pwm_frekans_ayarla(&tim, 84000000u, 20000u, 0));
    TEST_ESIT_HEX(TIM_CR1_CEN | (1u << 2) | TIM_CR1_ARPE | (1u << 8), tim.CR1);
    TEST_ESIT_HEX(TIM_EGR_UG, tim.EGR);
    temizle();
    tim.CR1 = TIM_CR1_DIR | TIM_CR1_CMS;
    TEST_ESIT(0, pwm_frekans_ayarla(&tim, 84000000u, 20000u, 1));
    TEST_ESIT_HEX(TIM_CR1_DIR | TIM_CR1_CMS_MERKEZ1 | TIM_CR1_ARPE, tim.CR1);
    TEST_ESIT_HEX(TIM_EGR_UG, tim.EGR);
}

static void kanal_ayari(void)
{
    temizle();
    tim.CCMR1 = 0xFFFFu;
    tim.CCMR2 = 0x0000u;
    tim.CCER = 0x0000u;
    TEST_ESIT(0, pwm_kanal_ayarla(&tim, 1, 0));
    TEST_ESIT_HEX(0xFF68u, tim.CCMR1);
    TEST_ESIT(0, pwm_kanal_ayarla(&tim, 4, 1));
    TEST_ESIT_HEX(0x6800u, tim.CCMR2);
    TEST_ESIT_HEX(0x3001u, tim.CCER);
    tim.CCER = 0x2222u;
    TEST_ESIT(0, pwm_kanal_ayarla(&tim, 2, 0));
    TEST_ESIT_HEX(0x2212u, tim.CCER);
    TEST_ESIT_HEX(0x68u, tim.CCMR1 >> 8);
    TEST_ESIT(-1, pwm_kanal_ayarla(&tim, 0, 0));
    TEST_ESIT(-1, pwm_kanal_ayarla(&tim, 5, 0));
}

static void gorev_kenar(void)
{
    temizle();
    tim.ARR = 4199;
    TEST_ESIT(0, pwm_gorev_ayarla(&tim, 2, 333));
    TEST_ESIT(1399, tim.CCR[1]);
    TEST_ESIT(0, pwm_gorev_ayarla(&tim, 3, 1000));
    TEST_ESIT(4200, tim.CCR[2]);
    TEST_ESIT(0, pwm_gorev_ayarla(&tim, 4, 0));
    TEST_ESIT(0, tim.CCR[3]);
    tim.ARR = 4499;
    TEST_ESIT(0, pwm_gorev_ayarla(&tim, 1, 1)); /* 4.5 -> 5 */
    TEST_ESIT(5, tim.CCR[0]);
    tim.ARR = 64614;
    TEST_ESIT(0, pwm_gorev_ayarla(&tim, 1, 777));
    TEST_ESIT(50206, tim.CCR[0]);
}

static void gorev_merkez_ve_gecersiz(void)
{
    temizle();
    tim.CR1 = TIM_CR1_CMS_MERKEZ1;
    tim.ARR = 2100;
    TEST_ESIT(0, pwm_gorev_ayarla(&tim, 1, 333));
    TEST_ESIT(699, tim.CCR[0]);
    TEST_ESIT(0, pwm_gorev_ayarla(&tim, 1, 1000));
    TEST_ESIT(2100, tim.CCR[0]);
    TEST_ESIT(0, pwm_gorev_ayarla(&tim, 1, 1));
    TEST_ESIT(2, tim.CCR[0]);
    TEST_ESIT(-1, pwm_gorev_ayarla(&tim, 1, 1001));
    TEST_ESIT(-1, pwm_gorev_ayarla(&tim, 0, 10));
    TEST_ESIT(2, tim.CCR[0]);
}

static void gercek_frekans(void)
{
    temizle();
    TEST_ESIT(0, pwm_frekans_ayarla(&tim, 84000000u, 50u, 0));
    TEST_KONTROL(pwm_frekans_mhz(&tim, 84000000u) == 50000u);
    TEST_ESIT(0, pwm_frekans_ayarla(&tim, 84000000u, 50000000u, 0));
    TEST_KONTROL(pwm_frekans_mhz(&tim, 84000000u) == 42000000000ull);
    TEST_ESIT(0, pwm_frekans_ayarla(&tim, 168000000u, 3u, 1));
    TEST_KONTROL(pwm_frekans_mhz(&tim, 168000000u) == 2999u);
}

static void baslat_cen(void)
{
    temizle();
    tim.CR1 = TIM_CR1_ARPE;
    pwm_baslat(&tim);
    TEST_ESIT_HEX(TIM_CR1_ARPE | TIM_CR1_CEN, tim.CR1);
}

int main(void)
{
    TEST_CALISTIR(kenar_temel);
    TEST_CALISTIR(kenar_yuksek_frekans_tasmasiz);
    TEST_CALISTIR(kenar_tam_sinir);
    TEST_CALISTIR(kenar_yuvarlama_ve_ust_sinir);
    TEST_CALISTIR(merkez_hizali);
    TEST_CALISTIR(merkez_arr_16_bit_siniri);
    TEST_CALISTIR(cr1_bitleri);
    TEST_CALISTIR(kanal_ayari);
    TEST_CALISTIR(gorev_kenar);
    TEST_CALISTIR(gorev_merkez_ve_gecersiz);
    TEST_CALISTIR(gercek_frekans);
    TEST_CALISTIR(baslat_cen);
    return TEST_SONUC();
}
