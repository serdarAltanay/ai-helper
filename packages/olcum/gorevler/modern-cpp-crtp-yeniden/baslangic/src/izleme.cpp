#include "izleme.hpp"

#include <cmath>

IzlemeSonucu izle(NtcSensoru& ntc, BasincSensoru& basinc, AkimSensoru& akim, int tur, float akim_siniri)
{
    Sensor* const sensorler[] = {&ntc, &basinc, &akim};
    IzlemeSonucu s{-1000.0f, 0.0f, 0u, 0u};
    float basinc_toplam = 0.0f;
    int basinc_adet = 0;

    for (int i = 0; i < tur; ++i) {
        Olcum o[3];
        tumunu_olc(sensorler, 3, o);
        for (const Olcum& x : o) {
            if (!x.gecerli) {
                ++s.gecersiz;
            }
        }
        if (o[0].gecerli && (o[0].deger > s.en_yuksek_sicaklik)) {
            s.en_yuksek_sicaklik = o[0].deger;
        }
        if (o[1].gecerli) {
            basinc_toplam += o[1].deger;
            ++basinc_adet;
        }
        if (o[2].gecerli && (std::fabs(o[2].deger) > akim_siniri)) {
            ++s.akim_alarmi;
        }
    }
    if (basinc_adet > 0) {
        s.ortalama_basinc = basinc_toplam / static_cast<float>(basinc_adet);
    }
    return s;
}
