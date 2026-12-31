"""Converts between .xlsx files and IronCalc's bytes, which the Node engine can't."""

import sys

import ironcalc

USAGE = "usage: ironcalc-xlsx load FILE.xlsx > bytes | ironcalc-xlsx save FILE.xlsx < bytes"


def main(argv):
    if len(argv) != 3 or argv[1] not in ("load", "save"):
        sys.exit(USAGE)
    _, cmd, path = argv
    if cmd == "load":
        try:
            model = ironcalc.create_user_model_from_xlsx(path, "en", "UTC", "en")
        except ironcalc.WorkbookError as e:
            sys.exit(f"ironcalc-xlsx: {path}: {e}")
        sys.stdout.buffer.write(bytes(model.to_bytes()))
    else:
        model = ironcalc.create_user_model_from_bytes(sys.stdin.buffer.read(), "en")
        model.save_to_xlsx(path)


if __name__ == "__main__":
    main(sys.argv)
