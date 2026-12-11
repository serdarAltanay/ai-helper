#include "olay_kuyrugu.hpp"

bool OlayKuyrugu::gonder(int olay)
{
    {
        std::lock_guard<std::mutex> kilit(kilit_);
        if (kapali_) {
            return false;
        }
        kuyruk_.push_back(olay);
    }
    cv_.notify_one();
    return true;
}

std::optional<int> OlayKuyrugu::al()
{
    std::unique_lock<std::mutex> kilit(kilit_);
    cv_.wait(kilit, [this] { return !kuyruk_.empty() || kapali_; });
    if (kuyruk_.empty()) {
        return std::nullopt; // kapalı ve boş
    }
    const int olay = kuyruk_.front();
    kuyruk_.pop_front();
    return olay;
}

void OlayKuyrugu::kapat()
{
    {
        std::lock_guard<std::mutex> kilit(kilit_);
        kapali_ = true;
    }
    cv_.notify_all();
}

std::size_t OlayKuyrugu::boyut() const
{
    std::lock_guard<std::mutex> kilit(kilit_);
    return kuyruk_.size();
}
