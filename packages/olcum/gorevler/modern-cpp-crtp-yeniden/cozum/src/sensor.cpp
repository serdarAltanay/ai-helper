#include "sensor.hpp"

#include <cmath>

std::int32_t NtcSensoru::ham_oku()
{
    return adc_.oku() & 0x0FFF;
}

bool NtcSensoru::gecerli_mi(std::int32_t ham) const
{
    return (ham > 0) && (ham < 4095);
}

float NtcSensoru::donustur(std::int32_t ham) const
{
    const float r = 10000.0f * static_cast<float>(ham) / static_cast<float>(4095 - ham);
    const float ters_t = 1.0f / 298.15f + std::log(r / 10000.0f) / 3950.0f;
    return 1.0f / ters_t - 273.15f;
}

std::int32_t BasincSensoru::ham_oku()
{
    std::int32_t v = adc_.oku() & 0x00FFFFFF;
    if ((v & 0x00800000) != 0) {
        v -= 0x01000000;
    }
    return v;
}

bool BasincSensoru::gecerli_mi(std::int32_t ham) const
{
    return ham != -8388608;
}

float BasincSensoru::donustur(std::int32_t ham) const
{
    return static_cast<float>(ham) / 4096.0f;
}

std::int32_t AkimSensoru::ham_oku()
{
    return static_cast<std::int16_t>(adc_.oku() & 0xFFFF);
}

float AkimSensoru::donustur(std::int32_t ham) const
{
    return static_cast<float>(ham) * 0.5f;
}
