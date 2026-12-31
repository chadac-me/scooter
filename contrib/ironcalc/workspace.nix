# ironcalc's workspace half: "Sheets" (webServices.sheets), the conversation beside
# webServices.sheets-app (unlisted), which serves IronCalc and holds each open
# workbook. Workbooks are .xlsx files in /workspace/sheets. The agent edits them with
# the `ironcalc` CLI, through the server when it runs, so open tabs update.
#
# Supplies mkDefault values only and must not gate on `cfg.enable` (infinite
# recursion); web-services.nix filters on `.enable` when it renders units.

{ config, lib, pkgs, ... }:

let
  app = config.webServices.sheets-app;
  ironcalc = pkgs.callPackage ./app { };
  dir = "/workspace/sheets";

  env = {
    IRONCALC_DIR = dir;
    IRONCALC_PORT = toString app.port;
    # `ironcalc link` builds the user's URL from it.
    IRONCALC_SERVICE = "sheets";
  };

  cli = pkgs.writeShellScriptBin "ironcalc" ''
    ${lib.concatStrings (lib.mapAttrsToList (k: v: "export ${k}=${lib.escapeShellArg v}\n") env)}
    exec ${lib.getExe ironcalc} "$@"
  '';

  hint = ''
    Workbooks are ${dir}/<name>.xlsx; read and edit them with `ironcalc` (see `ironcalc help`), never by rewriting the file.
    Link one with `ironcalc link <name> [range]`. More in the scooter-ironcalc skill.
  '';
in
{
  environment.systemPackages = [ cli ];

  webServices.sheets = {
    enable = lib.mkDefault true;
    port = lib.mkDefault 2741;
    displayName = lib.mkDefault "Sheets";
    hint = lib.mkDefault hint;
    chatPage.app = lib.mkDefault "../sheets-app/";
    extraConfig.wants = [ "webservice-sheets-app.service" ];
  };

  webServices.sheets-app = {
    enable = lib.mkDefault true;
    port = lib.mkDefault 2742;
    displayName = lib.mkDefault "Sheets app";
    visibleInMenu = lib.mkDefault false;
    workingDirectory = lib.mkDefault "/workspace";
    # Relative URLs, and the server ignores any prefix, so either proxy mode works.
    environment = lib.mkDefault (env // { PORT = toString app.port; });
    command = lib.mkDefault "${ironcalc}/bin/ironcalc-server";
    extraConfig.partOf = [ "webservice-sheets.service" ];
  };
}
