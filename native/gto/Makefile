# Convenience wrapper. CMake owns the build graph and CTest owns test discovery.
CMAKE ?= cmake
CTEST ?= ctest
BUILD_DIR ?= build
CONFIG ?= Release
JOBS ?=
parallel_build = $(if $(JOBS),--parallel $(JOBS))
parallel_test = $(if $(JOBS),-j $(JOBS))

.PHONY: all configure test native-test accuracy-test clean
all: configure
	+$(CMAKE) --build "$(BUILD_DIR)" --config "$(CONFIG)" --target river-gto $(parallel_build)

configure:
	$(CMAKE) -S . -B "$(BUILD_DIR)" -DCMAKE_BUILD_TYPE="$(CONFIG)" $(enable_tests)

test native-test accuracy-test: enable_tests = -DBUILD_TESTING=ON
test native-test accuracy-test: configure
	+$(CMAKE) --build "$(BUILD_DIR)" --config "$(CONFIG)" $(parallel_build)
	cd "$(BUILD_DIR)" && $(CTEST) -C "$(CONFIG)" $(parallel_test) --output-on-failure $(test_label)

native-test: test_label = -L native
accuracy-test: test_label = -L accuracy

clean:
	$(CMAKE) --build "$(BUILD_DIR)" --config "$(CONFIG)" --target clean
