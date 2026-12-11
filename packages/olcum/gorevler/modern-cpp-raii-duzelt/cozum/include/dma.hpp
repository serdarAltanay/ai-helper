#pragma once

#include <cstddef>
#include <span>
#include <stdexcept>

#include "dma_api.h"

class DmaHatasi : public std::runtime_error {
public:
    using std::runtime_error::runtime_error;
};

// Bir DMA kanalının tek sahibi. Varsayılan yapılmış ya da taşınmış nesne geçersizdir.
class DmaKanali {
public:
    DmaKanali() noexcept = default;
    explicit DmaKanali(int istek); // açılamazsa DmaHatasi
    ~DmaKanali();

    DmaKanali(const DmaKanali&) = delete;
    DmaKanali& operator=(const DmaKanali&) = delete;
    DmaKanali(DmaKanali&& o) noexcept;
    DmaKanali& operator=(DmaKanali&& o) noexcept;

    bool gecerli() const noexcept { return k_ != DMA_GECERSIZ; }
    dma_kanal_t tutamak() const noexcept { return k_; }

    // Sahipliği bırakır (kapatmaz): tutamağı döndürür, nesne geçersiz olur.
    dma_kanal_t birak() noexcept;

private:
    dma_kanal_t k_ = DMA_GECERSIZ;
};

// Kilitli bir tampon alanının tek sahibi. Taşınmış nesne kilit tutmaz (jeton -1).
class KilitliTampon {
public:
    explicit KilitliTampon(std::span<std::byte> alan); // kilitlenemezse DmaHatasi
    ~KilitliTampon();

    KilitliTampon(const KilitliTampon&) = delete;
    KilitliTampon& operator=(const KilitliTampon&) = delete;
    KilitliTampon(KilitliTampon&& o) noexcept;
    KilitliTampon& operator=(KilitliTampon&& o) noexcept;

    int jeton() const noexcept { return jeton_; }
    std::span<std::byte> alan() const noexcept { return alan_; }

private:
    void serbest_birak() noexcept;

    int jeton_;
    std::span<std::byte> alan_;
};

// Bir kanal + kaynak ve hedef tampon kilitlerinden oluşan aktarım.
class DmaAktarim {
public:
    DmaAktarim(int istek, std::span<std::byte> kaynak, std::span<std::byte> hedef);

    DmaAktarim(DmaAktarim&&) noexcept = default;
    DmaAktarim& operator=(DmaAktarim&&) noexcept = default;

    // min(kaynak, hedef) bayt aktarır; başarısızsa DmaHatasi.
    void baslat();

private:
    // Bildirim sırası = edinme sırası; yıkım bunun tersiyle yapılır.
    DmaKanali kanal_;
    KilitliTampon kaynak_;
    KilitliTampon hedef_;
    std::size_t boyut_;
};
