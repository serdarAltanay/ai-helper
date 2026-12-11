#pragma once

#include <atomic>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <mutex>
#include <vector>

// Son sensör örneği (14 kanal). kontrol == sira ile tüm kanalların bit düzeyinde XOR'u.
struct Ornek {
    std::uint32_t sira;
    std::int32_t kanal[14];
    std::uint32_t kontrol;
};

// Birçok iş parçacığının aynı anda kullandığı telemetri toplayıcı.
class Telemetri {
public:
    explicit Telemetri(int azami_oturum);

    // Her iş parçacığından çağrılabilir.
    void paket_say(std::size_t bayt);
    std::uint64_t paket_sayisi() const;
    std::uint64_t bayt_sayisi() const;

    // Tek yazıcı, çok okuyucu. Okuyucu hiçbir zaman yarım yazılmış bir örnek görmemeli.
    void ornek_yaz(const Ornek& o);
    Ornek ornek_oku() const;

    // Her iş parçacığından çağrılabilir; olaylar() eklenen tüm kodları (herhangi bir sırada) döndürür.
    void olay_ekle(int kod);
    std::vector<int> olaylar() const;

    // Aynı anda en fazla azami_oturum oturum açık olabilir. Yer yoksa false.
    bool oturum_ac();
    void oturum_kapat();
    int aktif_oturum() const;

private:
    std::atomic<std::uint64_t> paket_{0};
    std::atomic<std::uint64_t> bayt_{0};

    mutable std::mutex ornek_kilidi_;
    Ornek ornek_{};

    mutable std::mutex olay_kilidi_;
    std::vector<int> olaylar_;

    const int azami_oturum_;
    std::atomic<int> aktif_{0};
};
