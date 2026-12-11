#include "telemetri.hpp"

Telemetri::Telemetri(int azami_oturum) : azami_oturum_(azami_oturum)
{
    olaylar_.reserve(1024);
}

void Telemetri::paket_say(std::size_t bayt)
{
    paket_.fetch_add(1, std::memory_order_relaxed);
    bayt_.fetch_add(bayt, std::memory_order_relaxed);
}

std::uint64_t Telemetri::paket_sayisi() const
{
    return paket_.load(std::memory_order_relaxed);
}

std::uint64_t Telemetri::bayt_sayisi() const
{
    return bayt_.load(std::memory_order_relaxed);
}

void Telemetri::ornek_yaz(const Ornek& o)
{
    std::lock_guard<std::mutex> kilit(ornek_kilidi_);
    ornek_ = o;
}

Ornek Telemetri::ornek_oku() const
{
    std::lock_guard<std::mutex> kilit(ornek_kilidi_);
    return ornek_;
}

void Telemetri::olay_ekle(int kod)
{
    std::lock_guard<std::mutex> kilit(olay_kilidi_);
    olaylar_.push_back(kod);
}

std::vector<int> Telemetri::olaylar() const
{
    std::lock_guard<std::mutex> kilit(olay_kilidi_);
    return olaylar_;
}

// Denetim ve artırma tek bir atomik adımda yapılır (karşılaştır-ve-değiştir döngüsü).
bool Telemetri::oturum_ac()
{
    int mevcut = aktif_.load();
    while (mevcut < azami_oturum_) {
        if (aktif_.compare_exchange_weak(mevcut, mevcut + 1)) {
            return true;
        }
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
