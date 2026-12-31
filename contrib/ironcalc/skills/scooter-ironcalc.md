---
name: scooter-ironcalc
description: >-
  Spreadsheets in this workspace: the `sheets` web service (IronCalc, with this
  conversation beside it) and the `ironcalc` CLI you read and edit its workbooks with.
  Use when the user wants a spreadsheet, a table they can edit, a budget or model with
  formulas, or an .xlsx made or changed, or asks about the sheet they have open.
  Workbooks are /workspace/sheets/<name>.xlsx; change them only through `ironcalc`,
  and give the user `ironcalc link` URLs to open them.
---

# Spreadsheets in Scooter

The **Sheets** service is a spreadsheet the user works in, with this conversation in
a pane beside it. Its workbooks are `.xlsx` files in `/workspace/sheets/`. You read and
edit the same workbooks with the `ironcalc` CLI. When the service is running, your edits
go through it and appear in the user's open tabs at once, and theirs reach you.

Reach for it when the user should see and edit a table. For a one-off calculation,
answer in chat.

## 1. Start it and link the workbook

```bash
ironcalc new Budget                         # creates /workspace/sheets/Budget.xlsx
ironcalc import ~/reports/q4.xlsx Q4        # or bring in an existing .xlsx as "Q4"
scooter-service start sheets                # start it before linking
ironcalc link Budget                        # the URL that opens Budget
ironcalc link Budget 'Q1!B2:D9'             # ...with that range selected and in view
```

Send the user the URL `ironcalc link` prints. It checks the workbook and range first,
so a link it prints opens. Point at a range when your reply is about one ("the totals
are in B9:D9"). A link without `?book=` opens the most recently changed workbook.

`import` copies the file, so later edits go to the copy in `/workspace/sheets/`. To
hand the user an `.xlsx` elsewhere, they can use the page's "Download .xlsx" link.
`import --force` replaces a workbook unless the user has it open in a tab.

## 2. Read before you edit

```bash
ironcalc list                    # workbooks, newest first
ironcalc sheets Budget           # sheet names and used ranges
ironcalc read Budget             # the selected sheet's used range, as displayed (TSV)
ironcalc read Budget 'Q1!A1:F20' --inputs   # what was typed: formulas, not results
```

The user may have changed the workbook since you last looked, so read it again
before editing, and check your result afterwards with `read`.

## 3. Edit

```bash
ironcalc set Budget A1 Item Cost                       # one row from A1
ironcalc set Budget A2 --json '[["Rent",1200],["Food",450],["Total","=SUM(B2:B3)"]]'
ironcalc set Budget A2 --tsv < rows.tsv                # many rows
ironcalc set Budget 'Q1!A2:D99' --replace --tsv < rows.tsv   # clear the range, then write
ironcalc style Budget A1:B1 font.b true
ironcalc style Budget B2:B4 num_fmt '$#,##0.00'
ironcalc style Budget A1:B1 fill.color '#FFF2CC'
ironcalc width Budget A1:B1 160                        # column widths in px
ironcalc freeze Budget Sheet1 1                        # keep the header row visible
ironcalc add-sheet Budget Q2
ironcalc apply Budget < ops.json                       # several edits at once
```

- A value starting with `=` is a formula. Write formulas rather than computed numbers,
  so the sheet stays live when the user changes an input.
- `set` reads each value as if the user typed it: `01/15/2026` becomes a date and `15%`
  becomes 0.15. Start a value with `'` to keep it as text (`'00123`).
- A written cell keeps that cell's number format. New cells show raw numbers
  (`671908.556685934`), so style them with `num_fmt` in the same `apply`.
- To rewrite a block, use `set --replace`, or `clear` and `set` together in one `apply`.
  As separate commands, the user's tab shows the empty range until the `set` lands.
- Each command is one edit, which recalculates the workbook once and saves it. On a
  big workbook that is a second or more, so send many cells or edits as one `set` or
  one `apply`, not one command per row.
- If `ironcalc` warns that it is still applying, or your command times out, the edit
  still lands. Run `read` before retrying, or you may apply it twice.
- A range without `Sheet!` means the sheet the workbook has selected. Name the sheet
  whenever there is more than one.
- Other style paths: `font.i`, `font.u`, `font.strike`, `font.color`, `font.size`,
  `alignment.horizontal` (`left|center|right`), `alignment.vertical` (`top|center|bottom`)
  and `alignment.wrap_text`.
- Never rewrite the `.xlsx` with another tool while the service runs: the server holds
  the open workbook and would overwrite your change on its next save.

`ops.json` is a JSON array, applied in order as one edit:

```json
[{"op": "clear", "range": "Q1!A2:D99"},
 {"op": "set", "range": "Q1!A2", "values": [["Rent", 1200], ["Food", 450]]},
 {"op": "style", "range": "Q1!B2:B3", "path": "num_fmt", "value": "$#,##0.00"}]
```

The other ops are `width` (`range`, `value`), `freeze` (`sheet`, `rows`, `columns`),
`addSheet` (`name`), `renameSheet` (`sheet`, `name`) and `deleteSheet` (`sheet`).

## 4. Files the user brings

An `.xlsx` copied into `/workspace/sheets/` shows up in the workbook list. Names may
hold letters, digits, spaces and `. ( ) - _`. The user downloads the current version
with **Download .xlsx** in the page's bar.
