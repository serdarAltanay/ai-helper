#pragma once

#include <condition_variable>
#include <cstddef>
#include <deque>
#include <mutex>
#include <optional>

// Çok üreticili, çok tüketicili olay kuyruğu.
class OlayKuyrugu {
public:
    // Kuyruk kapalıysa olay alınmaz ve false döner.
    bool gonder(int olay);

    // Bir olay gelene ya da kuyruk kapanana kadar bekler. Kapanmış kuyrukta kalan olaylar yine
    // sırayla verilir; kuyruk kapalı ve boşsa std::nullopt döner.
    std::optional<int> al();

    // Kuyruğu kapatır; bekleyen bütün al() çağrıları uyanır.
    void kapat();

    std::size_t boyut() const;

private:
    mutable std::mutex kilit_;
    std::condition_variable cv_;
    std::deque<int> kuyruk_;
    bool kapali_ = false;
};
