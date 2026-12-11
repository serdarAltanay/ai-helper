#include "sensor.hpp"

#include <cmath>

Olcum Sensor::olc()
{
    ++olcum_sayisi_;
    const std::int32_t ham = ham_oku();
    if (!gecerli_mi(ham)) {
        ++hata_sayisi_;
        return {0.0f, false};
    }
    return {(donustur(ham) - ofset_) * kazanc_, true};
}

void Sensor::kalibre_et(float ofset, float kazanc)
{
    ofset_ = ofset;
    kazanc_ = kazanc;
}

bool Sensor::gecerli_mi(std::int32_t) const
{
    return true;
}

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

std::optional<float> ortalama(Sensor& s, int n)
{
    float toplam = 0.0f;
    int gecerli = 0;
    for (int i = 0; i < n; ++i) {
        const Olcum o = s.olc();
        if (o.gecerli) {
            toplam += o.deger;
            ++gecerli;
        }
    }
    if (gecerli == 0) {
        return std::nullopt;
    }
    return toplam / static_cast<float>(gecerli);
}

void tumunu_olc(Sensor* const* sensorler, std::size_t adet, Olcum* sonuclar)
{
    for (std::size_t i = 0; i < adet; ++i) {
        sonuclar[i] = sensorler[i]->olc();
    }
}
