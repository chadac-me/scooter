# ironcalc's declaration: "Sheets", IronCalc spreadsheets served in the workspace with
# this conversation beside them, and the `ironcalc` CLI plus its skill, which the agent
# edits the same workbooks with. Workspace-only, plus the skill. `enable` stays opt-in
# like every other contrib; this repo's own builds turn it on in
# .github/deployment/config.nix.
{
  contribs.ironcalc = {
    src = ./.;
    workspace.module = ./workspace.nix;
    skills."scooter-ironcalc.md" = ./skills/scooter-ironcalc.md;
  };
}
