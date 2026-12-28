set(VCPKG_TARGET_ARCHITECTURE arm64)
set(VCPKG_CRT_LINKAGE dynamic)
set(VCPKG_LIBRARY_LINKAGE static)
set(VCPKG_BUILD_TYPE release)
set(VCPKG_CMAKE_SYSTEM_NAME Darwin)
set(VCPKG_OSX_ARCHITECTURES arm64)
# As the engine: the oldest macOS on which Cocoon opens.
set(VCPKG_OSX_DEPLOYMENT_TARGET 13.3)
# The names of the source files stand in the program: without this, with the folder of the person who built it.
set(VCPKG_C_FLAGS "-ffile-prefix-map=${CURRENT_BUILDTREES_DIR}/=")
set(VCPKG_CXX_FLAGS "${VCPKG_C_FLAGS}")
