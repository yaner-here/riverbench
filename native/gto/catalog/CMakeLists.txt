if(NOT EMSCRIPTEN)
  find_package(Threads REQUIRED)
endif()

set(exact_archive "${CMAKE_CURRENT_SOURCE_DIR}/third_party/boost-exact-1.89.0.tar.gz")
set(exact_headers "${CMAKE_CURRENT_BINARY_DIR}/exact-headers")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${exact_archive}")
if(NOT EXISTS "${exact_headers}/boost/multiprecision/cpp_int.hpp"
   OR "${exact_archive}" IS_NEWER_THAN "${exact_headers}/archive.stamp")
  file(MAKE_DIRECTORY "${exact_headers}")
  execute_process(COMMAND "${CMAKE_COMMAND}" -E tar xzf "${exact_archive}"
    WORKING_DIRECTORY "${exact_headers}" RESULT_VARIABLE exact_unpack_status)
  if(NOT exact_unpack_status EQUAL 0)
    message(FATAL_ERROR "Could not extract the bundled headers for exact regret arithmetic")
  endif()
  file(TOUCH "${exact_headers}/archive.stamp")
endif()

add_library(catalog_engine STATIC
  src/solver.cpp
  src/exact_regret.cpp
  src/cards.cpp
  src/abstraction.cpp
  src/poker.cpp
  src/profiles.cpp
  src/compact_river.cpp
)
target_link_libraries(catalog_engine PUBLIC cfr_algorithms)
target_compile_features(catalog_engine PUBLIC cxx_std_17)
target_include_directories(catalog_engine PUBLIC include)
target_include_directories(catalog_engine SYSTEM PRIVATE "${exact_headers}")
if(NOT EMSCRIPTEN)
  target_link_libraries(catalog_engine PUBLIC Threads::Threads)
endif()
set_target_properties(catalog_engine PROPERTIES CXX_EXTENSIONS OFF)

if(EMSCRIPTEN)
  target_compile_options(catalog_engine PRIVATE -fwasm-exceptions -msimd128)
else()
  add_executable(river-gto-catalog src/main.cpp)
  target_link_libraries(river-gto-catalog PRIVATE catalog_engine)
endif()
