add_library(protokol STATIC src/cerceve.c src/crc.c)
target_include_directories(protokol PUBLIC include)
# Ürün yapılandırması: çerçeve yükü en fazla 64 bayt. Değer genel başlıktaki yapının boyutunu
# belirlediği için kitaplığı kullanan herkese de geçmeli (PUBLIC).
target_compile_definitions(protokol PUBLIC PROTOKOL_AZAMI_YUK=64)
