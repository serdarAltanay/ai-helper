#include "telemetri.hpp"

Telemetri::Telemetri(int azami_oturum) : azami_oturum_(azami_oturum)
{
    olaylar_.reserve(1024);
}

void Telemetri::paket_say(std::size_t bayt)
{
    ++paket_;
    bayt_ += bayt;
}

std::uint64_t Telemetri::paket_sayisi() const
{
    return paket_;
}

std::uint64_t Telemetri::bayt_sayisi() const
{
    return bayt_;
}

// Sıra kilidi (seqlock): yazarken sürüm tek, bitince çift olur.
void Telemetri::ornek_yaz(const Ornek& o)
{
    ++surum_;
    ornek_ = o;
    ++surum_;
}

Ornek Telemetri::ornek_oku() const
{
    Ornek o;
    std::uint32_t once = 0;
    std::uint32_t sonra = 0;
    do {
        once = surum_;
        o = ornek_;
        sonra = surum_;
    } while (once != sonra);
    return o;
}

void Telemetri::olay_ekle(int kod)
{
    olaylar_.push_back(kod);
}

std::vector<int> Telemetri::olaylar() const
{
    return olaylar_;
}

bool Telemetri::oturum_ac()
{
    if (aktif_.load() < azami_oturum_) {
        son_acilis_ = std::chrono::steady_clock::now();
        aktif_.fetch_add(1);
        return true;
    }
    return false;
}

void Telemetri::oturum_kapat()
{
    aktif_.fetch_sub(1);
}

int Telemetri::aktif_oturum() const
{
    return aktif_.load();
}
