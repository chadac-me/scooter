# A contrib outside Scooter

A deployment flake with a contrib of its own, `contribs/acme`, that never goes
upstream. The contrib has the same layout as one under `contrib/` in Scooter; see
[Writing a contrib](../../docs/tutorial/writing-a-contrib/index.md).

- `flake.nix` adds it with `scooter.lib.contrib ./contribs/acme`, which imports its
  declaration and deployment half and builds it into this deployment's images.
- `scooter.nix` enables and configures it. The images that carry it are built by
  this deployment, not pulled: here `images.agent-broker.local.build`.
- `nix flake check` (or `nix build .#checks.<system>.contrib-acme-broker`) builds the
  contrib against the pinned Scooter, which runs `contribs/acme/tests/`.

Scooter's CI builds the same checks (`example-custom-contrib`), so a change to the
extension surface that breaks this example fails there first.
