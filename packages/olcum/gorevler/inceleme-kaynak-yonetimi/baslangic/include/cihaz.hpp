#pragma once

#include <memory>
#include <string>
#include <vector>

#include "kanal.hpp"
#include "tampon.hpp"

class Cihaz;

// Bir istemcinin cihaza açtığı oturum. Oturum cihazın ömrünü uzatmaz: cihazın sahipleri onu
// bıraktığında cihaz, açık oturumları olsa bile yok edilir.
class Oturum {
public:
    Oturum(std::shared_ptr<Cihaz> cihaz, std::string istemci) : cihaz_(std::move(cihaz)), istemci_(std::move(istemci)) {}

    const std::string& istemci() const noexcept { return istemci_; }
    // Cihaz hâlâ yaşıyorsa onu, yok edildiyse boş gösterici döner.
    std::shared_ptr<Cihaz> cihaz() const { return cihaz_; }

private:
    std::shared_ptr<Cihaz> cihaz_;
    std::string istemci_;
};

// Cihaz yalnızca std::make_shared ile oluşturulur.
class Cihaz : public std::enable_shared_from_this<Cihaz> {
public:
    Cihaz(std::string ad, std::size_t kanal_derinligi) : ad_(std::move(ad)), derinlik_(kanal_derinligi) {}

    const std::string& ad() const noexcept { return ad_; }

    std::shared_ptr<Oturum> oturum_ac(std::string istemci);
    void oturum_kapat(const std::shared_ptr<Oturum>& oturum);
    std::size_t oturum_sayisi() const noexcept { return oturumlar_.size(); }

    // Yeni kanal açar. Dönen başvuru bir sonraki kanal_ac çağrısına kadar geçerlidir.
    Kanal& kanal_ac(int no);
    // İlk açılan kanal (hiç kanal yoksa nullptr). Cihaz yaşadıkça her zaman kullanılabilir.
    Kanal* varsayilan_kanal() noexcept { return varsayilan_; }

    void paket_al(HamTampon paket) { son_paket_ = std::move(paket); }
    const HamTampon& son_paket() const noexcept { return son_paket_; }

private:
    std::string ad_;
    std::size_t derinlik_;
    std::vector<std::shared_ptr<Oturum>> oturumlar_;
    std::vector<Kanal> kanallar_;
    Kanal* varsayilan_ = nullptr;
    HamTampon son_paket_{0};
};
