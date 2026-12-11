// sabit_vektor.hpp - heap kullanmayan, kapasitesi derleme zamanında sabit vektör.
#pragma once

#include <cstddef>
#include <memory>
#include <new>
#include <type_traits>
#include <utility>

template <typename T, std::size_t N>
class SabitVektor {
public:
    SabitVektor() = default;

    SabitVektor(const SabitVektor& d)
    {
        for (const T& v : d) {
            ::new (static_cast<void*>(yer(boyut_))) T(v);
            ++boyut_;
        }
    }

    SabitVektor(SabitVektor&& d) noexcept(std::is_nothrow_move_constructible_v<T>)
    {
        for (T& v : d) {
            ::new (static_cast<void*>(yer(boyut_))) T(std::move(v));
            ++boyut_;
        }
        d.clear();
    }

    SabitVektor& operator=(const SabitVektor& d)
    {
        if (this != &d) {
            clear();
            for (const T& v : d) {
                ::new (static_cast<void*>(yer(boyut_))) T(v);
                ++boyut_;
            }
        }
        return *this;
    }

    SabitVektor& operator=(SabitVektor&& d) noexcept(std::is_nothrow_move_constructible_v<T>)
    {
        if (this != &d) {
            clear();
            for (T& v : d) {
                ::new (static_cast<void*>(yer(boyut_))) T(std::move(v));
                ++boyut_;
            }
            d.clear();
        }
        return *this;
    }

    ~SabitVektor() { clear(); }

    bool push_back(const T& v) { return emplace_back(v) != nullptr; }
    bool push_back(T&& v) { return emplace_back(std::move(v)) != nullptr; }

    template <typename... A>
    T* emplace_back(A&&... a)
    {
        if (boyut_ == N) {
            return nullptr;
        }
        T* p = ::new (static_cast<void*>(yer(boyut_))) T(std::forward<A>(a)...);
        ++boyut_;
        return p;
    }

    void pop_back()
    {
        if (boyut_ != 0) {
            --boyut_;
            std::destroy_at(eleman(boyut_));
        }
    }

    void clear()
    {
        while (boyut_ != 0) {
            pop_back();
        }
    }

    bool insert(std::size_t konum, const T& v)
    {
        if (boyut_ == N || konum > boyut_) {
            return false;
        }
        if (konum == boyut_) {
            return push_back(v);
        }
        T kopya(v); // v kaptaki bir elemana referans olabilir
        ::new (static_cast<void*>(yer(boyut_))) T(std::move(*eleman(boyut_ - 1)));
        for (std::size_t i = boyut_ - 1; i > konum; --i) {
            *eleman(i) = std::move(*eleman(i - 1));
        }
        *eleman(konum) = std::move(kopya);
        ++boyut_;
        return true;
    }

    bool erase(std::size_t konum)
    {
        if (konum >= boyut_) {
            return false;
        }
        for (std::size_t i = konum; i + 1 < boyut_; ++i) {
            *eleman(i) = std::move(*eleman(i + 1));
        }
        pop_back();
        return true;
    }

    std::size_t size() const { return boyut_; }
    static constexpr std::size_t capacity() { return N; }
    bool empty() const { return boyut_ == 0; }
    bool full() const { return boyut_ == N; }

    T* data() { return std::launder(reinterpret_cast<T*>(depo_)); }
    const T* data() const { return std::launder(reinterpret_cast<const T*>(depo_)); }
    T& operator[](std::size_t i) { return data()[i]; }
    const T& operator[](std::size_t i) const { return data()[i]; }
    T* begin() { return data(); }
    T* end() { return data() + boyut_; }
    const T* begin() const { return data(); }
    const T* end() const { return data() + boyut_; }

private:
    void* yer(std::size_t i) { return depo_ + i * sizeof(T); }
    T* eleman(std::size_t i) { return std::launder(reinterpret_cast<T*>(depo_ + i * sizeof(T))); }

    alignas(T) unsigned char depo_[N * sizeof(T)];
    std::size_t boyut_ = 0;
};
