# Ölçüm düzeneğinin araç zinciri dosyası — değiştirme.
# Derleyiciler komut satırından verilir (-DCMAKE_C_COMPILER=... -DCMAKE_CXX_COMPILER=...).
# Windows'ta clang ile kaynak (.rc) derleyicisi olarak aynı klasördeki llvm-rc kullanılır.
if(CMAKE_C_COMPILER AND NOT CMAKE_RC_COMPILER)
  get_filename_component(_arac_bin "${CMAKE_C_COMPILER}" DIRECTORY)
  find_program(CMAKE_RC_COMPILER NAMES llvm-rc rc HINTS "${_arac_bin}" NO_DEFAULT_PATH)
endif()
