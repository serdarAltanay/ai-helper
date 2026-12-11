#pragma once

#include <cstdint>

#include "sensor.hpp"

struct IzlemeSonucu {
    float en_yuksek_sicaklik;
    float ortalama_basinc;
    std::uint32_t akim_alarmi;
    std::uint32_t gecersiz;
};

// tur kez üç sensörü (ntc, basinc, akim sırasıyla) ölçer ve özetler.
IzlemeSonucu izle(NtcSensoru& ntc, BasincSensoru& basinc, AkimSensoru& akim, int tur, float akim_siniri);
