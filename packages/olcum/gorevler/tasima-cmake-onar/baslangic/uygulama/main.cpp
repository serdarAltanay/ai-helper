#include <cstdio>
#include <cstring>

#include <ayar/ayar.hpp>

#include "surum.h"

int main(int argc, char** argv)
{
    if (argc > 1 && std::strcmp(argv[1], "--surum") == 0) {
        std::printf("gecit %s\n", GECIT_SURUM);
        return 0;
    }
    ayar::Depo d;
    (void)d.ayarla("ornekleme_hz", 1000);
    (void)d.ayarla("esik_ust", 1200);
    (void)d.ayarla("esik_alt", -40);
    const auto c = d.cerceveye_yaz();
    if (!c) {
        std::printf("hata: ayarlar cerceveye sigmadi\n");
        return 1;
    }
    std::uint8_t kablo[4 + PROTOKOL_AZAMI_YUK];
    const std::size_t n = protokol_kodla(&c.deger(), kablo, sizeof kablo);
    std::printf("cerceve (%zu bayt):", n);
    for (std::size_t i = 0; i < n; ++i) {
        std::printf(" %02X", kablo[i]);
    }
    std::printf("\n");
    return n > 0 ? 0 : 1;
}
