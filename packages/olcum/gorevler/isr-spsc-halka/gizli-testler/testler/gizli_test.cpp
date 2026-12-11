#include <atomic>
#include <chrono>
#include <cstdint>
#include <thread>

#include "halka.hpp"
#include "test.h"

static void tam_kapasite(void)
{
    SpscHalka<int, 8> h;
    for (int i = 0; i < 8; i++) {
        TEST_KONTROL(h.it(i));
    }
    TEST_KONTROL(h.dolu());
    TEST_ESIT(8, h.boyut());
    TEST_KONTROL(!h.it(99));
    int v = -1;
    TEST_KONTROL(h.al(v));
    TEST_ESIT(0, v);
    TEST_KONTROL(h.it(8));
    TEST_ESIT(8, h.boyut());
}

static void fifo_sirasi(void)
{
    SpscHalka<std::uint16_t, 4> h;
    std::uint16_t v = 0;
    std::uint16_t beklenen = 0;
    std::uint16_t sonraki = 0;
    for (int tur = 0; tur < 1000; tur++) {
        int adet = (tur % 4) + 1;
        for (int i = 0; i < adet; i++) {
            TEST_KONTROL(h.it(sonraki++));
        }
        for (int i = 0; i < adet; i++) {
            TEST_KONTROL(h.al(v));
            TEST_ESIT(beklenen, v);
            beklenen++;
        }
        TEST_KONTROL(h.bos());
    }
}

static void bos_iken_al_degeri_bozmaz(void)
{
    SpscHalka<int, 2> h;
    int v = 1234;
    TEST_KONTROL(!h.al(v));
    TEST_ESIT(1234, v);
    TEST_ESIT(0, h.boyut());
    TEST_KONTROL(!h.dolu());
}

static void dar_indeks_sarmasi(void)
{
    // uint8_t indeksler 256'da sarar; kapasite ve boyut yine doğru olmalı.
    SpscHalka<int, 16, std::uint8_t> h;
    int sonraki = 0;
    int beklenen = 0;
    int v = 0;
    for (int tur = 0; tur < 300; tur++) {
        for (int i = 0; i < 16; i++) {
            if (!h.it(sonraki)) {
                TEST_KONTROL(!"tam kapasiteye kadar it basarili olmali");
                return;
            }
            sonraki++;
        }
        TEST_KONTROL(!h.it(-1));
        TEST_ESIT(16, h.boyut());
        TEST_KONTROL(h.dolu());
        for (int i = 0; i < 9; i++) {
            TEST_KONTROL(h.al(v));
            TEST_ESIT(beklenen, v);
            beklenen++;
        }
        TEST_ESIT(7, h.boyut());
        while (h.al(v)) {
            TEST_ESIT(beklenen, v);
            beklenen++;
        }
        TEST_KONTROL(h.bos());
    }
}

static void dar_indeks_kismi(void)
{
    // N, uint8_t aralığının tam yarısı: sarma sırasında dolu/boş ayrımı yine doğru olmalı.
    SpscHalka<int, 128, std::uint8_t> h;
    int v = 0;
    for (int i = 0; i < 1000; i++) {
        TEST_KONTROL(h.it(i));
        TEST_KONTROL(h.al(v));
        TEST_ESIT(i, v);
    }
    for (int i = 0; i < 128; i++) {
        TEST_KONTROL(h.it(i));
    }
    TEST_ESIT(128, h.boyut());
    TEST_KONTROL(h.dolu());
    TEST_KONTROL(!h.it(0));
    for (int i = 0; i < 128; i++) {
        TEST_KONTROL(h.al(v));
        TEST_ESIT(i, v);
    }
    TEST_KONTROL(h.bos());
}

static void iki_is_parcacigi(void)
{
    static SpscHalka<std::uint32_t, 64> h;
    const std::uint32_t adet = 2000000u;
    std::uint32_t hata = 0;
    std::uint32_t alinan = 0;
    std::atomic<bool> dur{false};
    const auto son = std::chrono::steady_clock::now() + std::chrono::seconds(8);
    std::thread tuketici([&] {
        std::uint32_t beklenen = 0;
        std::uint32_t v = 0;
        std::uint32_t k = 0;
        while (beklenen < adet && !dur.load()) {
            if (h.al(v)) {
                if (v != beklenen) {
                    hata++;
                }
                beklenen++;
                alinan++;
            } else {
                std::this_thread::yield();
                if ((++k & 0xFFFu) == 0u && std::chrono::steady_clock::now() > son) {
                    dur.store(true);
                }
            }
        }
    });
    std::uint32_t bekleme = 0;
    for (std::uint32_t i = 0; i < adet && !dur.load();) {
        if (h.it(i)) {
            i++;
        } else {
            std::this_thread::yield();
            if ((++bekleme & 0xFFFu) == 0u && std::chrono::steady_clock::now() > son) {
                dur.store(true);
            }
        }
    }
    tuketici.join();
    TEST_KONTROL(!dur.load());
    TEST_ESIT(0, hata);
    TEST_ESIT(adet, alinan);
    TEST_KONTROL(h.bos());
}

static void kapasite_derleme_zamaninda(void)
{
    static_assert(SpscHalka<char, 32>::kapasite() == 32);
    TEST_ESIT(32, (SpscHalka<char, 32>::kapasite()));
}

int main()
{
    TEST_CALISTIR(tam_kapasite);
    TEST_CALISTIR(fifo_sirasi);
    TEST_CALISTIR(bos_iken_al_degeri_bozmaz);
    TEST_CALISTIR(dar_indeks_sarmasi);
    TEST_CALISTIR(dar_indeks_kismi);
    TEST_CALISTIR(iki_is_parcacigi);
    TEST_CALISTIR(kapasite_derleme_zamaninda);
    return TEST_SONUC();
}
