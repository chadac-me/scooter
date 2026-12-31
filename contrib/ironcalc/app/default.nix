# The sheets app (Vite, IronCalc's React workbook), its Node server, the `ironcalc`
# CLI, and `ironcalc-xlsx`, which converts .xlsx with IronCalc's Python bindings.
{ lib, buildNpmPackage, nodejs, python3, callPackage, makeWrapper }:

let
  # The bindings must be the npm engine's version: they read and write its bytes.
  bindings = callPackage ./python.nix { };
  xlsxPython = python3.withPackages (_: [ bindings ]);
in
buildNpmPackage {
  pname = "scooter-ironcalc";
  version = "0.10.0";

  src = lib.fileset.toSource {
    root = ./.;
    fileset = lib.fileset.unions [
      ./package.json
      ./package-lock.json
      ./index.html
      ./vite.config.js
      ./src
      ./server
    ];
  };

  npmDepsHash = "sha256-rsJT3rV2WAFqVHDToJJ5WL5V129NJms5Ap7G0uv2aHg=";

  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall
    lib=$out/lib/scooter-ironcalc
    mkdir -p $lib/node_modules/@ironcalc $out/bin
    cp -r dist $lib/static
    cp -r server $lib/server
    # The server's only runtime dependency.
    cp -r node_modules/@ironcalc/wasm $lib/node_modules/@ironcalc/wasm
    makeWrapper ${xlsxPython}/bin/python3 $out/bin/ironcalc-xlsx --add-flags $lib/server/xlsx.py
    makeWrapper ${nodejs}/bin/node $out/bin/ironcalc --add-flags $lib/server/cli.mjs \
      --set-default IRONCALC_XLSX $out/bin/ironcalc-xlsx
    makeWrapper ${nodejs}/bin/node $out/bin/ironcalc-server --add-flags $lib/server/server.mjs \
      --set-default IRONCALC_XLSX $out/bin/ironcalc-xlsx --set-default IRONCALC_STATIC $lib/static
    runHook postInstall
  '';

  passthru = { inherit bindings; };

  meta = {
    description = "IronCalc spreadsheets served in a Scooter workspace";
    mainProgram = "ironcalc";
  };
}
