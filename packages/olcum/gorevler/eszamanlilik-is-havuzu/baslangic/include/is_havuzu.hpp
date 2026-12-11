#pragma once

#include <cstddef>
#include <future>
#include <optional>
#include <stdexcept>
#include <type_traits>

class HavuzKapali : public std::runtime_error {
public:
    HavuzKapali() : std::runtime_error("is havuzu kapali") {}
};

class IsHavuzu {
public:
    IsHavuzu(std::size_t is_parcacigi, std::size_t kuyruk_kapasitesi)
    {
        // TODO
        (void)is_parcacigi;
        (void)kuyruk_kapasitesi;
    }

    ~IsHavuzu()
    {
        // TODO
    }

    IsHavuzu(const IsHavuzu&) = delete;
    IsHavuzu& operator=(const IsHavuzu&) = delete;

    template <class F>
    std::future<std::invoke_result_t<std::decay_t<F>>> gonder(F&& f)
    {
        // TODO
        (void)f;
        return {};
    }

    template <class F>
    std::optional<std::future<std::invoke_result_t<std::decay_t<F>>>> dene_gonder(F&& f)
    {
        // TODO
        (void)f;
        return std::nullopt;
    }

    void kapat()
    {
        // TODO
    }

    void iptal_et()
    {
        // TODO
    }

    std::size_t bekleyen() const
    {
        // TODO
        return 0;
    }
};
