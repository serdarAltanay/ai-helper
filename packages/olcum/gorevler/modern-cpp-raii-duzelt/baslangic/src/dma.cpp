#include "dma.hpp"

#include <algorithm>

DmaKanali::DmaKanali(int istek) : k_(dma_kanal_ac(istek))
{
    if (k_ == DMA_GECERSIZ) {
        throw DmaHatasi("DMA kanali acilamadi");
    }
}

DmaKanali::~DmaKanali()
{
    dma_kanal_kapat(k_);
}

DmaKanali::DmaKanali(DmaKanali&& o) noexcept : k_(o.k_)
{
}

DmaKanali& DmaKanali::operator=(DmaKanali&& o) noexcept
{
    k_ = o.k_;
    o.k_ = DMA_GECERSIZ;
    return *this;
}

dma_kanal_t DmaKanali::birak() noexcept
{
    return k_;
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
    dma_tampon_birak(jeton_);
}

DmaAktarim::DmaAktarim(int istek, std::span<std::byte> kaynak, std::span<std::byte> hedef)
    : boyut_(std::min(kaynak.size(), hedef.size()))
{
    kanal_ = dma_kanal_ac(istek);
    if (kanal_ == DMA_GECERSIZ) {
        throw DmaHatasi("DMA kanali acilamadi");
    }
    kaynak_ = dma_tampon_kilitle(kaynak.data(), kaynak.size());
    if (kaynak_ < 0) {
        throw DmaHatasi("kaynak kilitlenemedi");
    }
    hedef_ = dma_tampon_kilitle(hedef.data(), hedef.size());
    if (hedef_ < 0) {
        throw DmaHatasi("hedef kilitlenemedi");
    }
}

DmaAktarim::~DmaAktarim()
{
    dma_tampon_birak(hedef_);
    dma_tampon_birak(kaynak_);
    dma_kanal_kapat(kanal_);
}

void DmaAktarim::baslat()
{
    if (dma_baslat(kanal_, kaynak_, hedef_, boyut_) != 0) {
        throw DmaHatasi("aktarim baslatilamadi");
    }
}
