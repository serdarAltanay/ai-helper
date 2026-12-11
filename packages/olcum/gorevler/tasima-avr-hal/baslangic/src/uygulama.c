/*
 * Durum LED'i ve mod düğmesi — ATmega328P (Arduino Uno benzeri kart), avr-gcc.
 *
 * LED PB5'te, düğme PD2'de (basılıyken toprağa çeker). Timer0 CTC modunda 1 ms tik üretir.
 * Düğmeye her basışta normal (500 ms) ile hızlı (100 ms) yanıp sönme arasında geçilir ve
 * USART0 üzerinden mod bilgisi gönderilir.
 */

#include <avr/interrupt.h>
#include <avr/io.h>
#include <stdbool.h>
#include <stdint.h>

#define F_CPU_HZ 16000000UL
#define BAUD 9600UL
#define UBRR_DEGERI ((F_CPU_HZ / (16UL * BAUD)) - 1UL)

#define LED_BIT PB5
#define DUGME_BIT PD2

#define NORMAL_YARIM_PERIYOT_MS 500u
#define HIZLI_YARIM_PERIYOT_MS 100u
#define KARARLILIK_MS 20u

static volatile uint16_t bekleyen_tik;

ISR(TIMER0_COMPA_vect)
{
    bekleyen_tik++;
}

static void uart_baslat(void)
{
    UBRR0H = (uint8_t)(UBRR_DEGERI >> 8);
    UBRR0L = (uint8_t)UBRR_DEGERI;
    UCSR0B = (1 << TXEN0);
    UCSR0C = (1 << UCSZ01) | (1 << UCSZ00); /* 8N1 */
}

static void uart_yaz(const char *s)
{
    while (*s != '\0') {
        while ((UCSR0A & (1 << UDRE0)) == 0) {
        }
        UDR0 = (uint8_t)*s++;
    }
}

static void zamanlayici_baslat(void)
{
    TCCR0A = (1 << WGM01);              /* CTC */
    OCR0A = 249;                        /* 16 MHz / 64 / (249 + 1) */
    TIMSK0 = (1 << OCIE0A);
    TCCR0B = (1 << CS01) | (1 << CS00); /* bölücü 64 */
}

int main(void)
{
    bool hizli = false;
    bool led = false;
    uint16_t led_sayac = 0;
    bool kararli_basili = false;
    bool son_ham = false;
    uint8_t kararlilik = 0;

    DDRB |= (1 << LED_BIT);
    PORTB &= ~(1 << LED_BIT);
    DDRD &= ~(1 << DUGME_BIT);
    PORTD |= (1 << DUGME_BIT); /* iç çekme direnci */

    uart_baslat();
    zamanlayici_baslat();
    sei();
    uart_yaz("basladi\r\n");

    for (;;) {
        uint16_t n;

        cli();
        n = bekleyen_tik;
        bekleyen_tik = 0;
        sei();

        while (n-- > 0) {
            const bool ham = (PIND & (1 << DUGME_BIT)) == 0;

            if (ham != son_ham) {
                son_ham = ham;
                kararlilik = 0;
            } else if (kararlilik < KARARLILIK_MS) {
                kararlilik++;
                if (kararlilik == KARARLILIK_MS && ham != kararli_basili) {
                    kararli_basili = ham;
                    if (kararli_basili) {
                        hizli = !hizli;
                        led_sayac = 0;
                        uart_yaz(hizli ? "mod:hizli\r\n" : "mod:normal\r\n");
                    }
                }
            }

            led_sayac++;
            if (led_sayac >= (hizli ? HIZLI_YARIM_PERIYOT_MS : NORMAL_YARIM_PERIYOT_MS)) {
                led_sayac = 0;
                led = !led;
                if (led) {
                    PORTB |= (1 << LED_BIT);
                } else {
                    PORTB &= ~(1 << LED_BIT);
                }
            }
        }
    }
}
