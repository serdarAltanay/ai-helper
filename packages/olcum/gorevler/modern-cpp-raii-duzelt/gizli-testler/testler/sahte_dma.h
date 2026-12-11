#pragma once

#include <string>

// Testler için sahte DMA sürücüsünün durum sorguları.
void sahte_sifirla(int kanal_kapasitesi);
int sahte_acik_kanal();
int sahte_kilitli_tampon();
int sahte_hata();               // geçersiz/çift kapatma ve bırakma sayısı
int sahte_baslatilan();
int sahte_kilit_denemesi();
void sahte_kilit_hatasi(int n); // n. kilitleme denemesi (1'den sayılır) başarısız olur; 0: kapalı
const std::string& sahte_gunluk();
