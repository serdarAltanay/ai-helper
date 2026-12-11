add_executable(birim_testler birim_test.cpp)
target_link_libraries(birim_testler PRIVATE ayar)
target_include_directories(birim_testler PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})

add_executable(gizli_testler gizli_test.cpp gizli_c_tarafi.c)
target_link_libraries(gizli_testler PRIVATE ayar)
target_include_directories(gizli_testler PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
