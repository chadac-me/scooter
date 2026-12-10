# contribs.github.permissions with a `work` GHES profile beside the root on github.com,
# per shipped stack, as the broker loads it. Regenerate profiles-catalog.json with
#   nix eval --json --impure --expr 'import ./contrib/github/tests/profiles-catalog.nix {}' | jq -S . > contrib/github/tests/profiles-catalog.json
# (examples/check.nix fails while it is stale).
{ lib ? (builtins.getFlake (toString ../../..)).inputs.nixpkgs.lib }:

let
  perms = import ../../permissions.nix { inherit lib; };
  github = import ../permissions.nix {
    inherit lib;
    host = "github.com";
    profiles.work = { host = "ghe.example.com"; };
  };
  render = stack: perms.render "github" (lib.evalModules {
    modules = [ { inherit (perms) options; } { inherit (github) capabilities profiles; profile = stack; } ];
  }).config [ ];
in
{
  standard = render [ "standard" ];
  "standard+read-only" = render [ "standard" "read-only" ];
}
