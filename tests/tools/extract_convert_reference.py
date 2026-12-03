# /// script
# requires-python = ">=3.10"
# ///
"""Answers Excel gave for CONVERT, read from IronCalc's test workbooks.

IronCalc (MIT OR Apache-2.0) keeps xlsx/tests/calc_tests/ENGINEERING/CONVERT.xlsx and
CONVERT_issue_1725.xlsx, saved by Microsoft Excel with its cached answers. This reads every CONVERT
formula and its cached answer, writes each cell the formula reads into it, and writes
tests/engine/fixtures/convert-reference.json, which tests/engine/test_convert.ts compares the engine
against.
Regenerate with:  uv run tests/tools/extract_convert_reference.py CONVERT.xlsx CONVERT_issue_1725.xlsx
"""

import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS = {"m": MAIN}
CELL_REF = re.compile(r'("[^"]*")|(?:([A-Za-z_][A-Za-z0-9_]*)!)?(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(])')


def column_number(letters):
    number = 0
    for letter in letters:
        number = number * 26 + ord(letter) - 64
    return number


def column_letters(number):
    letters = ""
    while number:
        number, rest = divmod(number - 1, 26)
        letters = chr(65 + rest) + letters
    return letters


def split_ref(ref):
    match = re.match(r"([A-Z]+)(\d+)", ref)
    return column_number(match.group(1)), int(match.group(2))


def shifted(formula, columns, rows):
    """A shared formula as written in a cell `columns` and `rows` away from its first cell."""

    def move(match):
        if match.group(1):
            return match.group(0)
        sheet, col_fixed, col, row_fixed, row = match.group(2, 3, 4, 5, 6)
        new_col = col if col_fixed else column_letters(column_number(col) + columns)
        new_row = row if row_fixed else str(int(row) + rows)
        return (sheet + "!" if sheet else "") + col_fixed + new_col + row_fixed + new_row

    return CELL_REF.sub(move, formula)


def shared_strings(book):
    if "xl/sharedStrings.xml" not in book.namelist():
        return []
    root = ET.fromstring(book.read("xl/sharedStrings.xml"))
    return ["".join(t.text or "" for t in item.iter(f"{{{MAIN}}}t")) for item in root.findall("m:si", NS)]


def sheet_paths(book):
    targets = {rel.get("Id"): rel.get("Target") for rel in ET.fromstring(book.read("xl/_rels/workbook.xml.rels"))}
    for sheet in ET.fromstring(book.read("xl/workbook.xml")).find("m:sheets", NS):
        target = targets[sheet.get(f"{{{RELS}}}id")].lstrip("/")
        yield sheet.get("name"), target if target.startswith("xl/") else "xl/" + target


def cells(path):
    """Every cell: (sheet, ref) -> {formula, type, value}, shared formulas written out."""
    book = zipfile.ZipFile(path)
    strings = shared_strings(book)
    found = {}
    for name, target in sheet_paths(book):
        firsts = {}
        for cell in ET.fromstring(book.read(target)).iter(f"{{{MAIN}}}c"):
            ref, kind = cell.get("r"), cell.get("t")
            value_node, formula_node = cell.find("m:v", NS), cell.find("m:f", NS)
            value = None if value_node is None else value_node.text
            if kind == "s" and value is not None:
                value = strings[int(value)]
            formula = None
            if formula_node is not None:
                group = formula_node.get("si")
                if formula_node.get("t") == "shared" and not formula_node.text:
                    first_ref, first_formula = firsts[group]
                    (first_col, first_row), (col, row) = split_ref(first_ref), split_ref(ref)
                    formula = shifted(first_formula, col - first_col, row - first_row)
                else:
                    formula = formula_node.text
                    if formula_node.get("t") == "shared":
                        firsts[group] = (ref, formula)
            found[(name, ref)] = {"formula": formula, "type": kind, "value": value}
    return found


def written_in(formula, sheet, found):
    """The formula with each cell it reads replaced by that cell's value."""

    def value_of(match):
        if match.group(1):
            return match.group(1)
        source = found.get((match.group(2) or sheet, match.group(4) + match.group(6)))
        if source is None or source["value"] is None:
            return '""'
        if source["type"] in ("s", "str"):
            return json.dumps(source["value"])
        return source["value"]

    return "=" + CELL_REF.sub(value_of, formula)


def answer(entry):
    return entry["value"] if entry["type"] == "e" else float(entry["value"])


def main(paths):
    rows = []
    for path in paths:
        found = cells(path)
        for (sheet, _ref), entry in found.items():
            if entry["formula"] and "CONVERT" in entry["formula"]:
                rows.append([written_in(entry["formula"], sheet, found), answer(entry)])
    out = Path(__file__).resolve().parent.parent / "engine" / "fixtures" / "convert-reference.json"
    out.write_text(json.dumps(rows, indent=0, ensure_ascii=False) + "\n")
    print(f"{len(rows)} rows -> {out}")


main(sys.argv[1:])
