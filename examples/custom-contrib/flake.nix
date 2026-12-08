# A deployment with a contrib of its own, kept here rather than upstream:
#   nix build .#checks.<system>.contrib-acme-broker   # its tests, against the pinned Scooter
#   nix run . -- up                                  # scooter-local, with acme in the broker
{
  inputs = {
    scooter.url = "github:chadac-me/scooter";
    flake-parts.follows = "scooter/flake-parts";
  };

  outputs = inputs@{ flake-parts, scooter, ... }:
    flake-parts.lib.mkFlake { inherit inputs; } {
      systems = [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" ];
      perSystem = { system, ... }:
        let
          local = scooter.lib.mkLocal {
            inherit system;
            module = { imports = [ (scooter.lib.contrib ./contribs/acme) ./scooter.nix ]; };
          };
        in
        {
          packages.default = local;
          packages.manifests = local.manifests.${local.provider};
          # contrib-acme-broker (builds it and runs its tests/) and contrib-render.
          checks = scooter.lib.contribChecks { inherit system; contribs = [ ./contribs/acme ]; };
        };
    };
}
