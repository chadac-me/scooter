# `scooter.lib.contrib <dir>`: a contrib from outside this repo, as a platform module.
# It imports the declaration and its deployment and package halves, as
# modules/platform.nix does for the in-tree ones, and lists the declaration in
# `extraContribs` so the images build it too. `<dir>` has the layout of a contrib
# here (contrib/README.md); `contribs.<name>.enable` still decides whether it ships.
dir:

let
  decl = dir + "/contrib.nix";
  halves = builtins.filter builtins.pathExists [ (dir + "/deployment.nix") (dir + "/module.nix") ];
in
assert builtins.pathExists decl || throw "scooter.lib.contrib: ${toString dir} has no contrib.nix";
{
  imports = [ decl ] ++ halves;
  scooter.config.extraContribs = [ decl ];
}
