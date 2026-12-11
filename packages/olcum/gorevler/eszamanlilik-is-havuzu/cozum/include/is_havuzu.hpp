#pragma once

#include <condition_variable>
#include <cstddef>
#include <deque>
#include <exception>
#include <functional>
#include <future>
#include <memory>
#include <mutex>
#include <optional>
#include <stdexcept>
#include <thread>
#include <type_traits>
#include <utility>
#include <vector>

class HavuzKapali : public std::runtime_error {
public:
    HavuzKapali() : std::runtime_error("is havuzu kapali") {}
};

// Sabit sayıda iş parçacığı ve sınırlı kapasiteli bir iş kuyruğu.
class IsHavuzu {
public:
    IsHavuzu(std::size_t is_parcacigi, std::size_t kuyruk_kapasitesi)
        : kapasite_(kuyruk_kapasitesi == 0u ? 1u : kuyruk_kapasitesi)
    {
        const std::size_t n = (is_parcacigi == 0u) ? 1u : is_parcacigi;
        calisanlar_.reserve(n);
        for (std::size_t i = 0; i < n; ++i) {
            calisanlar_.emplace_back([this] { calis(); });
        }
    }

    ~IsHavuzu() { kapat(); }

    IsHavuzu(const IsHavuzu&) = delete;
    IsHavuzu& operator=(const IsHavuzu&) = delete;

    // Kuyruk doluysa yer açılana kadar bekler. Havuz kapalıysa (ya da beklerken kapanırsa) HavuzKapali.
    template <class F>
    std::future<std::invoke_result_t<std::decay_t<F>>> gonder(F&& f)
    {
        auto [is, gelecek] = hazirla(std::forward<F>(f));
        {
            std::unique_lock<std::mutex> kilit(kilit_);
            yer_var_.wait(kilit, [this] { return kapali_ || kuyruk_.size() < kapasite_; });
            if (kapali_) {
                throw HavuzKapali();
            }
            kuyruk_.push_back(std::move(is));
        }
        is_var_.notify_one();
        return std::move(gelecek);
    }

    // Kuyruk doluysa ya da havuz kapalıysa beklemeden boş döner.
    template <class F>
    std::optional<std::future<std::invoke_result_t<std::decay_t<F>>>> dene_gonder(F&& f)
    {
        auto [is, gelecek] = hazirla(std::forward<F>(f));
        {
            std::lock_guard<std::mutex> kilit(kilit_);
            if (kapali_ || kuyruk_.size() >= kapasite_) {
                return std::nullopt;
            }
            kuyruk_.push_back(std::move(is));
        }
        is_var_.notify_one();
        return std::optional<std::future<std::invoke_result_t<std::decay_t<F>>>>(std::move(gelecek));
    }

    // Yeni iş almaz; kuyruktaki işler bitirilir, sonra iş parçacıkları beklenir.
    void kapat()
    {
        {
            std::lock_guard<std::mutex> kilit(kilit_);
            kapali_ = true;
        }
        is_var_.notify_all();
        yer_var_.notify_all();
        birlestir();
    }

    // Yeni iş almaz; kuyrukta bekleyen işler çalıştırılmaz, gelecekleri HavuzKapali ile tamamlanır.
    // Çalışmakta olan işler bitirilir.
    void iptal_et()
    {
        std::deque<Is> atilan;
        {
            std::lock_guard<std::mutex> kilit(kilit_);
            kapali_ = true;
            atilan.swap(kuyruk_);
        }
        is_var_.notify_all();
        yer_var_.notify_all();
        for (Is& is : atilan) {
            is.iptal();
        }
        birlestir();
    }

    std::size_t bekleyen() const
    {
        std::lock_guard<std::mutex> kilit(kilit_);
        return kuyruk_.size();
    }

private:
    struct Is {
        std::function<void()> calistir;
        std::function<void()> iptal;
    };

    template <class F>
    static std::pair<Is, std::future<std::invoke_result_t<std::decay_t<F>>>> hazirla(F&& f)
    {
        using Fn = std::decay_t<F>;
        using R = std::invoke_result_t<Fn>;
        auto soz = std::make_shared<std::promise<R>>();
        auto fn = std::make_shared<Fn>(std::forward<F>(f));
        std::future<R> gelecek = soz->get_future();
        Is is{[soz, fn] {
                  try {
                      if constexpr (std::is_void_v<R>) {
                          (*fn)();
                          soz->set_value();
                      } else {
                          soz->set_value((*fn)());
                      }
                  } catch (...) {
                      soz->set_exception(std::current_exception());
                  }
              },
              [soz] { soz->set_exception(std::make_exception_ptr(HavuzKapali())); }};
        return {std::move(is), std::move(gelecek)};
    }

    void calis()
    {
        for (;;) {
            Is is;
            {
                std::unique_lock<std::mutex> kilit(kilit_);
                is_var_.wait(kilit, [this] { return kapali_ || !kuyruk_.empty(); });
                if (kuyruk_.empty()) {
                    return;
                }
                is = std::move(kuyruk_.front());
                kuyruk_.pop_front();
            }
            yer_var_.notify_one();
            is.calistir();
        }
    }

    void birlestir()
    {
        std::lock_guard<std::mutex> kilit(birlestirme_kilidi_);
        for (std::thread& t : calisanlar_) {
            if (t.joinable()) {
                t.join();
            }
        }
    }

    const std::size_t kapasite_;
    mutable std::mutex kilit_;
    std::condition_variable is_var_;
    std::condition_variable yer_var_;
    std::deque<Is> kuyruk_;
    bool kapali_ = false;
    std::mutex birlestirme_kilidi_;
    std::vector<std::thread> calisanlar_;
};
