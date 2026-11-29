CXX ?= c++
CXXFLAGS ?= -O2 -std=c++17 -Wall -Wextra -Wpedantic
CPPFLAGS += -Iinclude
.PHONY: all clean
all: build/river-gto
build/%.o: src/%.cpp include/river_gto.hpp src/internal.hpp
	@mkdir -p build
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) -c $< -o $@
build/libriver_gto.a: build/game.o build/solver.o
	$(AR) rcs $@ $^
build/gto_input.o build/cli.o: src/gto_input.hpp
build/river-gto: build/cli.o build/gto_input.o build/libriver_gto.a
	$(CXX) $(CXXFLAGS) $^ -o $@
clean:
	rm -rf build
build/river-acceptance: tests/acceptance.cpp build/libriver_gto.a
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $^ -o $@
build/river-math-cases: tests/math_cases.cpp tests/oracle_json.hpp src/gto_input.hpp build/gto_input.o build/libriver_gto.a
	$(CXX) $(CPPFLAGS) -Isrc $(CXXFLAGS) tests/math_cases.cpp build/gto_input.o build/libriver_gto.a -o $@
build/river-all-combos: tests/all_river_combos.cpp build/libriver_gto.a
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $^ -o $@
.PHONY: test native-test
native-test: build/river-acceptance build/river-math-cases build/river-all-combos
	build/river-acceptance
	build/river-math-cases --root .
	build/river-all-combos
test: native-test build/river-gto
	python3 tests/blackbox.py build/river-gto
	python3 tests/action_lines.py build/river-gto
	python3 tests/study.py build/river-gto
