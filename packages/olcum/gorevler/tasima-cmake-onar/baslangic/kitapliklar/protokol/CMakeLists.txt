add_library(protokol STATIC src/cerceve.c src/crc.c)
target_include_directories(protokol PRIVATE include)
# Ürün yapılandırması: çerçeve yükü en fazla 64 bayt.
target_compile_definitions(protokol PRIVATE PROTOKOL_AZAMI_YUK=64)
