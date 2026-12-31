# IronCalc's Python bindings at the npm engine's version (package.json).
# Bytes from the browser's engine only load in the same version.
{ python3Packages, fetchFromGitHub, rustPlatform }:

python3Packages.ironcalc.overridePythonAttrs (old: rec {
  version = "0.10.0";
  src = fetchFromGitHub {
    owner = "ironcalc";
    repo = "ironcalc";
    tag = "v${version}";
    hash = "sha256-zpSuiZ7GpcVT7fEHZhypXn8wPBUHnY/Ej4u8vYQpoos=";
  };
  cargoDeps = rustPlatform.fetchCargoVendor {
    inherit src;
    hash = "sha256-flbFywLgh+zI6oJytNJaUvR8HFvIIrTkKVovOsUJyaI=";
  };
})
