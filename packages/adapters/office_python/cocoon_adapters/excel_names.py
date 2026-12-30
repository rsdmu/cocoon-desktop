"""A sheet got another name, or was taken out: whatever reads it by its name follows."""

from __future__ import annotations

import re

import openpyxl
from openpyxl.worksheet.worksheet import Worksheet

_WORDS = r"\"(?:[^\"]|\"\")*\""


def rename_in_formula(formula: str, renamed: dict[str, str]) -> str:
    for old, new in renamed.items():
        quoted = "'" + new.replace("'", "''") + "'!"
        formula = formula.replace("'" + old.replace("'", "''") + "'!", quoted)
        formula = re.sub(rf"(?<![\w'.\]]){re.escape(old)}!", lambda _m: quoted, formula)
    return formula


def reads_one_of(formula: str, gone: set[str]) -> bool:
    """« Cities!$A$1:$A$3 », when « Cities » is no longer in the workbook."""
    bare = re.sub(_WORDS, "", formula)
    return any(re.search(rf"(?:(?<![\w'.\]]){re.escape(name)}|'{re.escape(name.replace(chr(39), chr(39) * 2))}')!", bare, re.IGNORECASE) for name in gone)


def rename_in_charts(workbook: openpyxl.Workbook, renamed: dict[str, str]) -> None:
    for ws in workbook.worksheets:
        for chart in ws._charts:
            for ser in chart.series:
                holders = [ser.tx and ser.tx.strRef, ser.val and ser.val.numRef]
                holders += [ser.cat.strRef, ser.cat.numRef] if ser.cat else []
                for ref in holders:
                    if ref is not None and ref.f:
                        ref.f = rename_in_formula(ref.f, renamed)


def follow_names(workbook: openpyxl.Workbook, sheets: list[Worksheet], renamed: dict[str, str], gone: set[str]) -> None:
    """Lists of choices, rules of colour, links and names of cells. One that reads a sheet taken out can say nothing any more."""
    for names in [workbook.defined_names, *(ws.defined_names for ws in workbook.worksheets)]:
        for key, name in list(names.items()):
            text = name.attr_text or ""
            if reads_one_of(text, gone):
                del names[key]
            elif text:
                name.attr_text = rename_in_formula(text, renamed)
    for ws in sheets:
        kept = []
        for rule in ws.data_validations.dataValidation:
            if not reads_one_of(f"{rule.formula1 or ''} {rule.formula2 or ''}", gone):
                rule.formula1, rule.formula2 = (text and rename_in_formula(text, renamed) for text in (rule.formula1, rule.formula2))
                kept.append(rule)
        ws.data_validations.dataValidation = kept
        for group in list(ws.conditional_formatting):
            for rule in group.rules:
                rule.formula = [rename_in_formula(text, renamed) for text in rule.formula]
        for cell in ws._cells.values():
            link = getattr(cell, "hyperlink", None)
            if link is not None and link.location:
                link.location = rename_in_formula(link.location, renamed)
