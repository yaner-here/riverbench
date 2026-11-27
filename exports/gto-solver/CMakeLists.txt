cmake_minimum_required(VERSION 3.16)
project(river_workbench_gto LANGUAGES CXX)

find_package(Threads REQUIRED)

add_library(gto STATIC
  src/solver.cpp
  src/cards.cpp
  src/abstraction.cpp
  src/poker.cpp
  src/profiles.cpp
  src/compact_river.cpp
)
target_compile_features(gto PUBLIC cxx_std_17)
target_include_directories(gto PUBLIC include)
target_link_libraries(gto PUBLIC Threads::Threads)
set_target_properties(gto PROPERTIES CXX_EXTENSIONS OFF)

add_executable(river-gto src/main.cpp)
target_link_libraries(river-gto PRIVATE gto)
set_target_properties(river-gto PROPERTIES CXX_EXTENSIONS OFF)

include(CTest)
if(BUILD_TESTING AND EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/tests/CMakeLists.txt")
  add_subdirectory(tests)
endif()
