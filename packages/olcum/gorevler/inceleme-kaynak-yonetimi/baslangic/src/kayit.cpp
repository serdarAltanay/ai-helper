#include "kayit.hpp"

#include <utility>

KayitServisi::KayitServisi(Hedef hedef) : hedef_(std::move(hedef)), yazici_([this] { calis(); }) {}

KayitServisi::~KayitServisi()
{
    {
        std::lock_guard<std::mutex> k(kilit_);
        dur_ = true;
    }
    kosul_.notify_one();
}

void KayitServisi::ekle(std::string satir)
{
    kuyruk_.push_back(std::move(satir));
    kosul_.notify_one();
}

std::size_t KayitServisi::yazilan() const
{
    std::lock_guard<std::mutex> k(kilit_);
    return yazilan_;
}

void KayitServisi::calis()
{
    std::unique_lock<std::mutex> k(kilit_);
    for (;;) {
        kosul_.wait(k, [this] { return dur_ || !kuyruk_.empty(); });
        if (kuyruk_.empty()) {
            return; // dur_ istendi ve yazılacak satır kalmadı
        }
        std::string satir = std::move(kuyruk_.front());
        kuyruk_.pop_front();
        k.unlock();
        hedef_(satir);
        k.lock();
        ++yazilan_;
    }
}
