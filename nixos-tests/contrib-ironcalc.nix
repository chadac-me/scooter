# nixosTest: contrib/ironcalc's workspace half, booted. Sheets is listed and frames
# sheets-app, which is not; starting Sheets starts the app; the `ironcalc` CLI edits
# .xlsx files with the service stopped, and through it when running, where an edit
# reaches an open tab (tests/sync.mjs) and a tab's edit is saved.

{ pkgs, lib, ... }:

let
  ironcalc = pkgs.callPackage ../contrib/ironcalc/app { };
  wasm = "${ironcalc}/lib/scooter-ironcalc/node_modules/@ironcalc/wasm";
in
pkgs.testers.runNixOSTest {
  name = "dev-env-contrib-ironcalc";

  nodes.machine = {
    imports = [ ../modules/workspace-os ../contrib/ironcalc/workspace.nix ];
    boot.kernelParams = [ "CONVERSATION_ID=conv-sheets" ];
    systemd.tmpfiles.rules = [ "d /workspace 0755 root root -" ];
    environment.systemPackages = [ pkgs.curl pkgs.nodejs ];
  };

  testScript = ''
    import json

    base = "/c/conv-sheets"

    def read(cell):
        return machine.succeed(f"ironcalc read Book {cell} | tail -1").strip()

    machine.wait_for_unit("default.target")
    data = {s["name"]: s for s in json.loads(machine.succeed("cat /run/scooter/web-services.json"))["services"]}
    assert data["sheets-app"]["visibleInMenu"] is False, data["sheets-app"]
    listing = machine.succeed("scooter-service list")
    assert "sheets " in listing and "sheets-app" not in listing, listing

    # Stopped: the CLI writes the .xlsx itself.
    machine.succeed("ironcalc new Book")
    out = machine.succeed("ironcalc set Book A1 --json '[[7, 5, \"=A1+B1\"]]'")
    assert "not running" in out, out
    machine.succeed("ironcalc style Book C1 num_fmt '$#,##0.00'")
    machine.succeed("test -s /workspace/sheets/Book.xlsx")
    assert read("C1") == "$12.00", read("C1")
    assert machine.succeed("ironcalc read Book C1 --inputs | tail -1").strip() == "=A1+B1"
    assert "bad workbook name" in machine.fail("ironcalc new ../escape 2>&1")
    machine.succeed("ironcalc set Book D1 --json '[[1],[2]]' && ironcalc set Book D1:D2 --replace 9")
    assert (read("D1"), read("D2")) == ("9", ""), (read("D1"), read("D2"))
    machine.succeed("ironcalc clear Book D1")
    machine.succeed("bash -o pipefail -c 'ironcalc help | true'")

    # import checks the file reads before it lands; link checks the book and the range.
    machine.succeed("cp /workspace/sheets/Book.xlsx /tmp/Copy.xlsx && echo junk > /tmp/bad.xlsx")
    assert machine.succeed("ironcalc import /tmp/Copy.xlsx").strip() == "Copy"
    assert "exists" in machine.fail("ironcalc import /tmp/Copy.xlsx 2>&1")
    assert "can't read" in machine.fail("ironcalc import /tmp/bad.xlsx Bad 2>&1")
    machine.fail("ls /workspace/sheets/Bad.xlsx /workspace/sheets/.import.*")
    link = machine.succeed("SCOOTER_SERVICES_ORIGIN=https://ws.example ironcalc link Book 'Sheet1!A1:C1'").strip()
    assert link == "https://ws.example/sheets/?book=Book&range=Sheet1!A1:C1", link
    assert "no sheet" in machine.fail("SCOOTER_SERVICES_ORIGIN=https://ws.example ironcalc link Book Nope!A1 2>&1")
    machine.succeed("rm /workspace/sheets/Copy.xlsx")

    # Starting Sheets starts the app, served under its base path either way.
    machine.succeed("scooter-service start sheets")
    machine.wait_for_unit("webservice-sheets-app.service")
    machine.wait_until_succeeds("curl -fsS http://localhost:2742/api/health")
    page = machine.succeed(f"curl -fsS http://localhost:2742{base}/sheets-app/?book=Book")
    assert 'id="app"' in page, page[:500]
    books = json.loads(machine.succeed(f"curl -fsS http://localhost:2742{base}/sheets-app/api/books"))
    assert [b["name"] for b in books] == ["Book"], books
    shell = machine.succeed("curl -fsS http://localhost:2741/")
    assert "../sheets-app/" in shell, shell[:600]

    # Running: the CLI goes through the server, and edits flow both ways with a tab.
    machine.succeed("IRONCALC_PORT=2742 node ${../contrib/ironcalc/tests/sync.mjs} 2742 ${wasm} ${../contrib/ironcalc/app/src/remote.js} >&2")

    # Stopping saves what the tab wrote.
    machine.succeed("scooter-service stop sheets")
    machine.wait_until_fails("systemctl is-active webservice-sheets-app")
    assert read("A2") == "from the tab", read("A2")
  '';
}
