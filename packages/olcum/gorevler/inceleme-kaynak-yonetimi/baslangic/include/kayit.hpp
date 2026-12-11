#pragma once

#include <condition_variable>
#include <cstddef>
#include <deque>
#include <functional>
#include <mutex>
#include <string>
#include <thread>

// Kayıt satırlarını arka plandaki bir yazıcı iş parçacığıyla hedefe aktaran servis.
// ekle() birden çok iş parçacığından aynı anda çağrılabilir. Nesne yok edilirken kuyrukta kalan
// satırlar yazılır, sonra iş parçacığı durdurulur.
class KayitServisi {
public:
    using Hedef = std::function<void(const std::string&)>;

    explicit KayitServisi(Hedef hedef);
    ~KayitServisi();

    KayitServisi(const KayitServisi&) = delete;
    KayitServisi& operator=(const KayitServisi&) = delete;

    void ekle(std::string satir);
    std::size_t yazilan() const;

private:
    void calis();

    Hedef hedef_;
    mutable std::mutex kilit_;
    std::condition_variable kosul_;
    std::deque<std::string> kuyruk_;
    std::size_t yazilan_ = 0;
    bool dur_ = false;
    std::thread yazici_; // en son üye: diğer üyeler hazır olduktan sonra başlar
};
