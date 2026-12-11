#include "dma.hpp"

#include <algorithm>
#include <utility>

DmaKanali::DmaKanali(int istek) : k_(dma_kanal_ac(istek))
{
    if (k_ == DMA_GECERSIZ) {
        throw DmaHatasi("DMA kanali acilamadi");
    }
}

DmaKanali::~DmaKanali()
{
    if (k_ != DMA_GECERSIZ) {
        dma_kanal_kapat(k_);
    }
}

DmaKanali::DmaKanali(DmaKanali&& o) noexcept : k_(std::exchange(o.k_, DMA_GECERSIZ))
{
}

DmaKanali& DmaKanali::operator=(DmaKanali&& o) noexcept
{
    if (this != &o) {
        if (k_ != DMA_GECERSIZ) {
            dma_kanal_kapat(k_);
        }
        k_ = std::exchange(o.k_, DMA_GECERSIZ);
    }
    return *this;
}

dma_kanal_t DmaKanali::birak() noexcept
{
    return std::exchange(k_, DMA_GECERSIZ);
}

KilitliTampon::KilitliTampon(std::span<std::byte> alan)
    : jeton_(dma_tampon_kilitle(alan.data(), alan.size())), alan_(alan)
{
    if (jeton_ < 0) {
        throw DmaHatasi("tampon kilitlenemedi");
    }
}

KilitliTampon::~KilitliTampon()
{
    serbest_birak();
}

KilitliTampon::KilitliTampon(KilitliTampon&& o) noexcept
    : jeton_(std::exchange(o.jeton_, -1)), alan_(std::exchange(o.alan_, {}))
{
}

KilitliTampon& KilitliTampon::operator=(KilitliTampon&& o) noexcept
{
    if (this != &o) {
        serbest_birak();
        jeton_ = std::exchange(o.jeton_, -1);
        alan_ = std::exchange(o.alan_, {});
    }
    return *this;
}

void KilitliTampon::serbest_birak() noexcept
{
    if (jeton_ >= 0) {
        dma_tampon_birak(jeton_);
        jeton_ = -1;
    }
}

DmaAktarim::DmaAktarim(int istek, std::span<std::byte> kaynak, std::span<std::byte> hedef)
    : kanal_(istek), kaynak_(kaynak), hedef_(hedef), boyut_(std::min(kaynak.size(), hedef.size()))
{
}

void DmaAktarim::baslat()
{
    if (dma_baslat(kanal_.tutamak(), kaynak_.jeton(), hedef_.jeton(), boyut_) != 0) {
        throw DmaHatasi("aktarim baslatilamadi");
    }
}
