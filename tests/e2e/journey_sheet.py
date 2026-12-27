"""The sheet by hand, a control at a time; what it wrote is read in the saved file."""

from __future__ import annotations

import re

import openpyxl
from playwright.sync_api import Locator, expect

from .journey_remove import cell, choose
from .person import Person
from .server import Cocoon


def fill(person: Person, *rows: str) -> None:
    """Writes rows from A1, a word a cell, with Tab and Enter as one does."""
    person.begin_work("Sheet")
    keys = person.page.keyboard
    for number, row in enumerate(rows, 1):
        cell(person, f"A{number}").click()
        for word in row.split():
            keys.type(word)
            keys.press("Tab")


def name_box(person: Person) -> Locator:
    return person.page.get_by_role("textbox", name=person.t("sheet.cellName"), exact=True)


def content(person: Person, name: str) -> Locator:
    return person.page.get_by_label(person.t("sheet.content", name=name), exact=True).first


def chosen(person: Person, where: str | re.Pattern[str]) -> None:
    """The name box holds the active cell; a range is said."""
    if isinstance(where, str) and ":" not in where:
        expect(name_box(person), where).to_have_value(where)
        return
    said = person.t("sheet.selected", range="@")
    text = said.replace("@", where) if isinstance(where, str) else re.compile(f"^{said.replace('@', where.pattern)}$")
    expect(person.page.get_by_text(text, exact=True).first, str(text)).to_be_attached()


def go(person: Person, where: str) -> None:
    name_box(person).fill(where)
    name_box(person).press("Enter")
    chosen(person, where)


def tools(person: Person) -> Locator:
    return person.page.get_by_role("toolbar", name=person.t("sheet.tools"))


def act(person: Person, key: str) -> None:
    person.button("sheet.more", tools(person)).click()
    person.page.get_by_role("menuitem", name=re.compile(f"^{re.escape(person.t(key))}")).click()


def drag(person: Person, start: tuple[float, float], end: tuple[float, float]) -> None:
    mouse = person.page.mouse
    mouse.move(*start)
    mouse.down()
    mouse.move((start[0] + end[0]) / 2, (start[1] + end[1]) / 2)
    mouse.move(*end)
    mouse.up()


def middle(part: Locator) -> tuple[float, float]:
    box = part.bounding_box()
    assert box
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def saved(person: Person, cocoon: Cocoon) -> openpyxl.Workbook:
    person.save_copy()
    return openpyxl.load_workbook(cocoon.saved(".xlsx"))


def rows_of(book: openpyxl.Workbook, sheet: int = 0) -> list[list[object]]:
    return [[one.value for one in row] for row in book.worksheets[sheet].iter_rows()]


def test_keys_move_and_select(person: Person) -> None:
    fill(person, "1 2 3", "4 5 6", "7 8 9")
    press, box = person.page.keyboard.press, name_box(person)
    cell(person, "B2").click()
    for key, there in (
        ("Tab", "C2"), ("Shift+Tab", "B2"), ("Home", "A2"), ("End", "C2"), ("ControlOrMeta+ArrowDown", "C3"),
        ("ControlOrMeta+ArrowLeft", "A3"), ("ControlOrMeta+Home", "A1"), ("ControlOrMeta+End", "C3"), ("ControlOrMeta+a", "A1:C3"),
    ):
        press(key)
        chosen(person, there)
    cell(person, "B2").click()
    press("PageDown")
    expect(box).not_to_have_value("B2")
    press("PageUp")
    expect(box).to_have_value("B2")
    press("Shift+Space")
    chosen(person, re.compile(r"A2:[A-Z]+2"))
    cell(person, "B2").click()
    press("Control+Space")
    chosen(person, re.compile(r"B1:B\d+"))


def test_the_mouse_selects(person: Person) -> None:
    fill(person, "1 2 3", "4 5 6", "7 8 9")
    page = person.page
    drag(person, middle(cell(person, "A1")), middle(cell(person, "B3")))
    chosen(person, "A1:B3")
    page.get_by_role("columnheader", name=person.t("sheet.column", name="B"), exact=True).click()
    chosen(person, re.compile(r"B1:B\d+"))
    x = middle(page.get_by_role("columnheader", name=person.t("sheet.selectAll")))[0]
    page.mouse.click(x, middle(cell(person, "A2"))[1])
    chosen(person, re.compile(r"A2:[A-Z]+2"))
    page.get_by_role("columnheader", name=person.t("sheet.selectAll")).click()
    chosen(person, re.compile(r"A1:[A-Z]+\d+"))


def test_a_column_is_made_wider(person: Person) -> None:
    fill(person, "1 2")
    head = person.page.get_by_role("columnheader", name=person.t("sheet.column", name="A"), exact=True)
    before = head.bounding_box()["width"]
    x, y = middle(head.locator("[data-grab]"))
    drag(person, (x, y), (x + 60, y))
    person.until("(least) => document.querySelector('.csh-colhead').getBoundingClientRect().width > least", before + 50)


def test_a_place_is_reached_by_its_name(person: Person) -> None:
    fill(person, "1 2")
    box = name_box(person)
    go(person, "B1:C4")
    person.see(person.t("composer.aboutRange", range="B1:C4"))
    box.fill("nowhere")
    box.press("Enter")
    expect(box).to_have_attribute("aria-invalid", "true")
    expect(person.page.get_by_text(person.t("sheet.rangeBad"))).to_be_visible()
    # Past the end of every sheet: it is said, and nobody types where nothing is kept.
    for past in ("XFE1", "ALM1", "A50001", "A1:A1048577"):
        box.fill(past)
        box.press("Enter")
        expect(person.page.locator(".csh-lost")).to_have_text(person.t("sheet.cellPast", cell="ALL50000"))
        expect(box).to_be_focused()
    box.press("Escape")
    expect(box).to_have_value("B1")
    # The last cell itself is reached, and keeps what is typed.
    go(person, "ALL50000")
    person.page.keyboard.type("7")
    person.page.keyboard.press("Enter")
    expect(cell(person, "ALL50000")).to_have_text("7")
    # The whole name is read in the box.
    assert box.evaluate("(el) => el.scrollWidth <= el.clientWidth")
    # A block that would run over it is not pasted, and one is told why.
    go(person, "A1:B1")
    person.page.keyboard.press("ControlOrMeta+c")
    go(person, "ALL50000")
    person.page.keyboard.press("ControlOrMeta+v")
    expect(person.page.locator(".ct-toast")).to_contain_text(person.t("sheet.cellPast", cell="ALL50000"))
    expect(cell(person, "ALL50000")).to_have_text("7")
    # Nothing comes after it: Enter and the arrows stay.
    for key in ("ArrowDown", "ArrowRight"):
        person.page.keyboard.press(key)
        expect(box).to_have_value("ALL50000")
    go(person, "C2")
    person.see(person.t("composer.aboutCell", range="C2"))
    expect(box).not_to_have_attribute("aria-invalid", "true")


def test_the_field_keeps_or_gives_up(person: Person, cocoon: Cocoon) -> None:
    fill(person, "10 20")
    cell(person, "A1").click()
    content(person, "A1").click()
    content(person, "A1").fill("99")
    person.button("sheet.cancel").last.click()
    expect(cell(person, "A1")).to_contain_text("10")
    content(person, "A1").click()
    content(person, "A1").fill("30")
    person.button("sheet.accept").click()
    expect(cell(person, "A1")).to_contain_text("30")

    cell(person, "B1").dblclick()
    person.page.keyboard.type("5")
    person.page.keyboard.press("Enter")
    expect(cell(person, "B1")).to_contain_text("205")

    # A function is chosen in the list, its cells are drawn with the mouse.
    cell(person, "C1").click()
    person.page.keyboard.type("=AVER")
    person.page.get_by_role("listbox", name=person.t("sheet.functions")).get_by_role("option").first.click()
    drag(person, middle(cell(person, "A1")), middle(cell(person, "B1")))
    person.page.keyboard.press("Enter")
    expect(cell(person, "C1")).to_contain_text(re.compile("117[.,]5"))
    assert rows_of(saved(person, cocoon)) == [[30, 205, "=AVERAGE(A1:B1)"]]


def test_how_a_number_is_shown(person: Person, cocoon: Cocoon) -> None:
    fill(person, "0.5 0.5 0.5 0.5 45000" if person.locale == "en" else "0,5 0,5 0,5 0,5 45000")
    ways = {"A1": "number", "B1": "currency", "C1": "percent", "E1": "date", "D1": "general"}
    shown = {}
    for name, way in ways.items():
        cell(person, name).click()
        person.button("sheet.format", tools(person)).click()
        line = person.page.get_by_role("menuitemradio", name=re.compile(f"^{person.t(f'sheet.{way}')}"))
        line.or_(person.page.get_by_role("menuitemcheckbox", name=re.compile(f"^{person.t(f'sheet.{way}')}"))).click()
        shown[way] = cell(person, name).inner_text()
    assert "$" in shown["currency"] and "50" in shown["percent"] and "%" in shown["percent"] and "2023" in shown["date"], shown
    bold = person.button("sheet.bold", tools(person))
    cell(person, "A1").click()
    bold.click()
    expect(bold).to_have_attribute("aria-pressed", "true")
    cell(person, "B1").click()
    person.page.keyboard.press("ControlOrMeta+b")
    expect(bold).to_have_attribute("aria-pressed", "true")
    [row] = saved(person, cocoon).worksheets[0].iter_rows()
    assert [one.font.b for one in row] == [True, True, False, False, False]
    assert "$" in row[1].number_format and "%" in row[2].number_format and row[4].is_date


def test_each_entry_is_undone_alone(person: Person) -> None:
    person.begin_work("Sheet")
    page = person.page
    page.get_by_role("grid").focus()
    page.keyboard.type("4")
    page.keyboard.press("Enter")
    page.keyboard.type("5")
    page.keyboard.press("Enter")
    expect(cell(person, "A2")).to_have_text("5")
    page.keyboard.press("ControlOrMeta+z")
    expect(cell(person, "A2")).to_have_text("")
    expect(cell(person, "A1")).to_have_text("4")


def test_sum_and_fill(person: Person, cocoon: Cocoon) -> None:
    fill(person, "1 2 3", "4 5 6")
    cell(person, "A3").click()
    person.button("sheet.sum", tools(person)).click()
    if person.button("sheet.accept").count():
        person.button("sheet.accept").click()
    expect(cell(person, "A3")).to_contain_text("5")
    # The small square carries the sum to the right; the menu does the same, and downwards.
    cell(person, "A3").click()
    drag(person, middle(person.page.locator("[data-grab=fill]")), middle(cell(person, "B3")))
    expect(cell(person, "B3")).to_contain_text("7")
    go(person, "B3:C3")
    act(person, "sheet.fillRight")
    expect(cell(person, "C3")).to_contain_text("9")
    go(person, "A3:A4")
    act(person, "sheet.fillDown")
    expect(cell(person, "A4")).to_contain_text("9")
    cell(person, "C1").click()
    act(person, "sheet.clear")
    expect(cell(person, "C3")).to_contain_text("6")
    assert rows_of(saved(person, cocoon)) == [
        [1, 2, None], [4, 5, 6], ["=SUM(A1:A2)", "=SUM(B1:B2)", "=SUM(C1:C2)"], ["=SUM(A2:A3)", None, None],
    ]


def test_cells_are_copied_and_moved(person: Person, cocoon: Cocoon) -> None:
    person.with_clipboard()
    fill(person, "1 2")
    press = person.page.keyboard.press
    cell(person, "A1").click()
    act(person, "sheet.copy")
    cell(person, "A2").click()
    act(person, "sheet.paste")
    expect(cell(person, "A2")).to_contain_text("1")
    cell(person, "B1").click()
    act(person, "sheet.cut")
    cell(person, "C2").click()
    act(person, "sheet.paste")
    expect(cell(person, "C2")).to_contain_text("2")
    # The same with the keys.
    cell(person, "A1").click()
    press("ControlOrMeta+c")
    cell(person, "A3").click()
    press("ControlOrMeta+v")
    expect(cell(person, "A3")).to_contain_text("1")
    press("ControlOrMeta+x")
    cell(person, "C3").click()
    press("ControlOrMeta+v")
    expect(cell(person, "C3")).to_contain_text("1")
    assert rows_of(saved(person, cocoon)) == [[1, None, None], [1, None, 2], [None, None, 1]]


def test_rows_and_columns_are_added(person: Person, cocoon: Cocoon) -> None:
    fill(person, "1 2", "=A1+B1")
    for at, key, then in (("A1", "rowAbove", "A2"), ("A2", "rowBelow", "A2"), ("A2", "colLeft", "B2"), ("B2", "colRight", "B2")):
        cell(person, at).click()
        act(person, f"sheet.{key}")
        expect(cell(person, then)).to_contain_text("1")
    assert rows_of(saved(person, cocoon))[1:] == [[None, 1, None, 2], [None] * 4, [None, "=B2+D2", None, None]]


def test_a_chart_is_changed(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    fill(person, "a 1 4", "b 2 5", "c 3 6")
    go(person, "A1:B3")
    act(person, "sheet.addChart")
    person.button("sheet.insert", person.dialog).click()
    charts = page.get_by_role("list", name=person.t("sheet.charts"))
    edit = charts.get_by_role("listitem").get_by_role("button").last
    edit.click()
    field = lambda key: person.dialog.get_by_role("textbox", name=person.t(f"sheet.{key}"), exact=True)  # noqa: E731
    person.dialog.get_by_role("radio", name=person.t("sheet.line"), exact=True).check(force=True)
    field("chartTitle").fill("Visites")
    field("labels").fill("A1:A2")
    field("values").fill("wrong")
    expect(person.dialog.get_by_text(person.t("sheet.rangeBad")).first).to_be_visible()
    field("values").fill("C1:C2")
    person.button("sheet.save", person.dialog).click()
    expect(person.button("sheet.editChart", title="Visites")).to_be_visible()
    person.button("sheet.hideCharts").click()
    expect(charts).to_have_count(0)
    person.button("sheet.showCharts").click()
    expect(charts).to_be_visible()
    [chart] = saved(person, cocoon).worksheets[0]._charts
    [series] = chart.series
    assert type(chart).__name__ == "LineChart"
    assert series.val.numRef.f.replace("$", "").endswith("!C1:C2")
    assert (series.cat.strRef or series.cat.numRef).f.replace("$", "").endswith("!A1:A2")


def test_sheets_are_named_and_changed(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    fill(person, "1")
    tabs = page.get_by_role("tablist", name=person.t("sheet.sheets")).get_by_role("tab")
    first = tabs.first.inner_text()
    person.button("sheet.addSheet").click()
    expect(tabs.nth(1)).to_have_attribute("aria-selected", "true")
    cell(person, "A1").click()
    page.keyboard.type("2")
    page.keyboard.press("Enter")
    person.button("sheet.sheetMenu", name=tabs.nth(1).inner_text()).click()
    choose(person, "sheet.rename")
    name = person.dialog.get_by_role("textbox")
    name.fill(first)
    expect(person.dialog).to_contain_text(person.t("sheet.nameTaken"))
    name.fill("Été 2026")
    person.button("sheet.save", person.dialog).click()
    expect(tabs.nth(1)).to_have_text("Été 2026")
    tabs.first.click()
    expect(cell(person, "A1")).to_contain_text("1")
    page.keyboard.press("ArrowRight")
    expect(cell(person, "A1")).to_contain_text("2")
    tabs.first.dblclick()
    person.dialog.get_by_role("textbox").fill("Hiver")
    page.keyboard.press("Enter")
    expect(tabs.first).to_have_text("Hiver")
    book = saved(person, cocoon)
    assert book.sheetnames == ["Hiver", "Été 2026"]
    assert rows_of(book) == [[1]] and rows_of(book, 1) == [[2]]
