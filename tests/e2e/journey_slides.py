"""The slides by hand, a control at a time; what was made is read in the saved file."""

from __future__ import annotations

import re

import pptx
import pytest
from playwright.sync_api import Locator, expect
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE

from .person import Person
from .server import Cocoon


def part(person: Person, key: str, **values: object) -> Locator:
    return person.work.get_by_role("textbox", name=person.t(f"slides.{key}", **values), exact=True)


def strip(person: Person) -> Locator:
    return person.page.get_by_role("navigation", name=person.t("slides.strip"))


def thumbs(person: Person) -> Locator:
    return strip(person).locator("button.cv-thumb")


def begin(person: Person, *titles: str) -> None:
    """New slides, one a title; the first is a cover."""
    person.begin_work("Slides")
    for number, title in enumerate(titles, 1):
        person.button("slides.add", person.work).first.click()
        expect(thumbs(person)).to_have_count(number)
        expect(thumbs(person).nth(number - 1)).to_have_attribute("aria-current", "true")
        write(person, part(person, "title"), title)


def write(person: Person, field: Locator, words: str) -> None:
    field.click()
    person.page.keyboard.press("ControlOrMeta+a")
    person.page.keyboard.type(words)


def act(person: Person, n: int, key: str) -> None:
    thumbs(person).nth(n - 1).hover()
    person.button("slides.more", strip(person), n=n).click()
    name = re.compile(f"^{re.escape(person.t(f'slides.{key}'))}")
    items = person.page.get_by_role("menuitem", name=name)
    items.or_(person.page.get_by_role("menuitemradio", name=name)).or_(person.page.get_by_role("menuitemcheckbox", name=name)).first.click()


def order(person: Person, *titles: str) -> None:
    for number, title in enumerate(titles, 1):
        expect(thumbs(person).nth(number - 1)).to_have_accessible_name(person.t("slides.slideNamed", n=number, title=title))
    expect(thumbs(person)).to_have_count(len(titles))


def saved(person: Person, cocoon: Cocoon) -> list:
    person.save_copy()
    return list(pptx.Presentation(str(cocoon.saved(".pptx"))).slides)


def words(slide) -> list[str]:
    return [line.text for shape in slide.shapes if shape.has_text_frame for line in shape.text_frame.paragraphs if line.text]


def test_slides_are_copied_and_moved(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    begin(person, "Un", "Deux", "Trois")
    thumbs(person).first.click()
    expect(part(person, "title")).to_have_text("Un")
    page.keyboard.press("End")
    expect(part(person, "title")).to_have_text("Trois")
    page.keyboard.press("Home")
    expect(part(person, "title")).to_have_text("Un")
    act(person, 1, "duplicate")
    order(person, "Un", "Un", "Deux", "Trois")
    act(person, 2, "later")
    order(person, "Un", "Deux", "Un", "Trois")
    act(person, 4, "earlier")
    order(person, "Un", "Deux", "Trois", "Un")
    # The last one is drawn with the mouse to the upper half of the first.
    box = thumbs(person).first.bounding_box()
    assert box
    thumbs(person).nth(2).drag_to(thumbs(person).first, target_position={"x": box["width"] / 2, "y": 4})
    order(person, "Trois", "Un", "Deux", "Un")
    assert [words(slide)[0] for slide in saved(person, cocoon)] == ["Trois", "Un", "Deux", "Un"]


def test_each_layout_is_in_the_file(person: Person, cocoon: Cocoon) -> None:
    keys = person.page.keyboard
    begin(person, "Couverture", "Points", "Colonnes")
    thumbs(person).first.click()
    part(person, "title").click()
    keys.press("End")
    # The new line has the caret before anything else can be typed.
    there = person.page.evaluate("""() => { document.activeElement.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); return document.activeElement.dataset.part; }""")
    assert there == "left-0"
    keys.type("Sous-titre")
    expect(part(person, "subtitle", n=1)).to_have_text("Sous-titre")
    thumbs(person).nth(1).click()
    write(person, part(person, "point", n=1), "Un point")
    note = part(person, "notes")
    note.fill("À dire lentement")
    thumbs(person).nth(2).click()
    act(person, 3, "layout_two_columns")
    points = part(person, "point", n=1)
    expect(points).to_have_count(2)
    write(person, points.first, "Gauche")
    write(person, points.last, "Droite")
    cover, second, third = saved(person, cocoon)
    assert words(cover) == ["Couverture", "Sous-titre"]
    assert words(second) == ["Points", "Un point"]
    assert second.notes_slide.notes_text_frame.text == "À dire lentement"
    assert words(third) == ["Colonnes", "Gauche", "Droite"]


def test_what_is_typed_follows_what_is_pasted(person: Person) -> None:
    """Within a line the spaces and the dashes count; at its start, a bullet and blanks do not."""
    if person.engine == "firefox":
        pytest.skip("Firefox empties the clipboard of a paste made by a script")
    begin(person, "Titre")
    title = part(person, "title")
    for before, pasted, after in (
        ("Titre", " collé", "Titre collé"),
        ("Il fait ", "- 5 degrés", "Il fait - 5 degrés"),
        ("Lundi", " - mardi", "Lundi - mardi"),
        ("Un ", "mot\n", "Un mot"),
        ("", "\n\nTitre", "Titre"),
        ("", "• Un point", "Un point"),
    ):
        title.click()
        person.page.keyboard.press("ControlOrMeta+a")
        person.page.keyboard.press("Backspace")
        person.page.keyboard.type(before)
        expect(title).to_have_text(before, use_inner_text=True)
        there = title.evaluate("""(el, words) => { const data = new DataTransfer(); data.setData("text/plain", words);
            el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
            return [el.textContent, getSelection().anchorOffset]; }""", pasted)
        assert there == [after, len(after)]
        person.page.keyboard.type("!")
        expect(title).to_have_text(f"{after}!")


def test_a_table_on_a_slide(person: Person, cocoon: Cocoon) -> None:
    begin(person, "Tableau")
    act(person, 1, "layout_table")
    table = person.work.locator(".cv-stage-slide").get_by_role("table")
    rows, cols = table.get_by_role("row").count(), table.get_by_role("columnheader").count()

    def change(key: str) -> None:
        person.button("slides.layout_table", person.work).click()
        person.page.get_by_role("menuitem", name=person.t(f"slides.{key}"), exact=True).click()

    write(person, part(person, "header", col=1), "Jour")
    write(person, part(person, "cell", row=1, col=1), "Lundi")
    change("addRow")
    expect(table.get_by_role("row")).to_have_count(rows + 1)
    write(person, part(person, "cell", row=2, col=1), "Mardi")
    change("addColumn")
    expect(table.get_by_role("columnheader")).to_have_count(cols + 1)
    write(person, part(person, "header", col=2), "Heure")
    write(person, part(person, "header", col=cols + 1), "À enlever")
    change("deleteColumn")
    expect(table.get_by_role("columnheader")).to_have_count(cols)
    part(person, "cell", row=1, col=1).click()
    change("deleteRow")
    expect(table.get_by_role("row")).to_have_count(rows)
    [slide] = saved(person, cocoon)
    [grid] = [shape.table for shape in slide.shapes if shape.has_table]
    found = [[one.text for one in row.cells] for row in grid.rows]
    assert found[0][:2] == ["Jour", "Heure"] and found[1][0] == "Mardi"
    assert (len(found), len(found[0])) == (rows, cols) and "À enlever" not in found[0]


def test_a_chart_on_a_slide(person: Person, cocoon: Cocoon) -> None:
    begin(person, "Graphique")
    act(person, 1, "layout_chart")
    data = person.work.get_by_role("region", name=person.t("slides.chartData"))
    expect(data).to_be_visible()
    field = lambda key, n: data.get_by_role("textbox", name=person.t(f"slides.{key}", n=n), exact=True)  # noqa: E731
    items = data.locator("tbody tr")
    while items.count() > 1:
        many = items.count()
        person.button("slides.deleteItem", data, n=many).click()
        expect(items).to_have_count(many - 1)
    person.button("slides.addItem", data).click()
    person.button("slides.addSeries", data).click()
    person.button("slides.addSeries", data).click()
    person.button("slides.deleteSeries", data, n=3).click()
    field("labelOf", 1).fill("Mai")
    field("labelOf", 2).fill("Juin")
    field("seriesOf", 1).fill("Prêts")
    field("seriesOf", 2).fill("Retours")
    for number, value in enumerate(("12", "8,5" if person.locale == "fr" else "8.5", "20", "18")):
        data.locator(".cv-chartdata-number").nth(number).fill(value)
    data.get_by_role("radio", name=person.t("slides.line"), exact=True).check(force=True)
    [slide] = saved(person, cocoon)
    [chart] = [shape.chart for shape in slide.shapes if shape.has_chart]
    assert "LINE" in str(chart.chart_type)
    assert list(chart.plots[0].categories) == ["Mai", "Juin"]
    assert [(one.name, list(one.values)) for one in chart.series] == [("Prêts", [12, 20]), ("Retours", [8.5, 18])]


def test_a_full_slide_is_cut_in_two(person: Person, cocoon: Cocoon) -> None:
    begin(person, "Couverture", "Plein")
    keys = person.page.keyboard
    part(person, "point", n=1).click()
    lines = [f"Point numéro {n}, assez long pour tenir toute une ligne de la diapositive et un peu plus" for n in range(1, 11)]
    for number, line in enumerate(lines, 1):
        if number > 1:
            keys.press("Enter")
            expect(part(person, "point", n=number)).to_be_focused()
        keys.type(line)
    person.see(person.t("slides.full"))
    person.button("slides.split", person.work).click()
    expect(thumbs(person)).to_have_count(3)
    expect(person.page.get_by_text(person.t("slides.full"))).to_have_count(0)
    _, first, second = saved(person, cocoon)
    assert [one for one in words(first) + words(second) if one.startswith("Point")] == lines


def test_a_long_table_is_cut_where_every_line_is_read(person: Person, cocoon: Cocoon, tmp_path) -> None:
    """Forty lines, a name on two of them, points above: one press, and nothing is cut off anywhere."""
    page = person.page
    deck = pptx.Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[1])
    slide.shapes.title.text = "Dépenses par poste"
    slide.placeholders[1].text_frame.text = "Trois postes dépassent le budget prévu"
    rows = [["Poste", "Responsable du dossier", "Prévu", "Dépensé"]] + [
        [f"Réparation {n}", "Marie-Hélène Tremblay-Gagnon" if n % 2 else "Luc Roy", f"{n * 1250} $", f"{n * 990} $"] for n in range(1, 41)]
    table = slide.shapes.add_table(41, 4, 457200, 1500000, 8000000, 6000000).table
    for at, line in enumerate(rows):
        for col, text in enumerate(line):
            table.cell(at, col).text = text
    file = tmp_path / "poste.pptx"
    deck.save(str(file))
    person.open_file(file)
    person.see(person.t("slides.full"))
    person.button("slides.split", person.work).focus()
    page.keyboard.press("Enter")
    expect(thumbs(person)).not_to_have_count(1)
    # The word is gone: the keyboard goes on from the slide, among the new ones.
    expect(thumbs(person).first).to_be_focused()
    many = thumbs(person).count()
    assert many > 2
    expect(page.get_by_text(person.t("slides.splitDone", n=many))).to_have_count(1)
    for at in range(many):
        thumbs(person).nth(at).click()
        expect(person.work.locator(".cv-stage-slide tbody tr").first).to_be_visible()
        page.wait_for_timeout(200)
        expect(page.get_by_text(person.t("slides.full"))).to_have_count(0)
    found = [[[cell.text for cell in row.cells] for row in shape.table.rows] for one in saved(person, cocoon) for shape in one.shapes if shape.has_table]
    assert len(found) == many and all(one[0] == rows[0] for one in found)
    assert [row for one in found for row in one[1:]] == rows[1:]
    # One press made them, one takes them back.
    person.button("canvas.undo", person.work).click()
    expect(thumbs(person)).to_have_count(1)


def test_a_table_and_a_chart_on_one_slide(person: Person, cocoon: Cocoon, tmp_path) -> None:
    """Both are on the screen, both are written in, and both are saved; a layout that shows one leaves no other in the file."""
    page = person.page
    deck = pptx.Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[1])
    slide.shapes.title.text = "Prêts du printemps"
    slide.placeholders[1].text_frame.text = "Mai dépasse avril"
    table = slide.shapes.add_table(3, 2, 457200, 2500000, 4000000, 1200000).table
    for at, text in enumerate(["Mois", "Prêts", "Avril", "1200", "Mai", "1237"]):
        table.cell(at // 2, at % 2).text = text
    data = CategoryChartData()
    data.categories = ["Avril", "Mai"]
    data.add_series("Prêts", (1200, 1237))
    slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, 4800000, 2500000, 4000000, 3000000, data)
    file = tmp_path / "prets.pptx"
    deck.save(str(file))
    person.open_file(file)
    stage = person.work.locator(".cv-stage-slide")
    sizes = [stage.locator(one).bounding_box() for one in (".cv-points", ".cv-slide-table", ".cv-slide-chart")]
    points, left, right = sizes
    assert points["y"] + points["height"] <= left["y"] + 1 and left["x"] + left["width"] <= right["x"] + 1
    drawing = stage.locator(".csh-chart svg")
    expect(drawing).to_be_visible()
    # Drawn whole: the names under the bars are not cut.
    assert drawing.bounding_box()["y"] + drawing.bounding_box()["height"] <= right["y"] + right["height"] + 1
    expect(page.get_by_text(person.t("slides.full"))).to_have_count(0)
    # Each has its own acts.
    expect(person.button("slides.figures", person.work)).to_be_visible()
    cell = part(person, "cell", row=2, col=2)
    cell.click()
    page.keyboard.press("End")
    page.keyboard.type("0")
    [made] = saved(person, cocoon)
    assert [shape.table.cell(2, 1).text for shape in made.shapes if shape.has_table] == ["12370"]
    assert [list(shape.chart.plots[0].categories) for shape in made.shapes if shape.has_chart] == [["Avril", "Mai"]]
    act(person, 1, "layout_table")
    expect(stage.locator(".cv-slide-chart")).to_have_count(0)
    # What was said of the first saving is still on the screen: the file itself is waited for.
    person.save_copy()
    for _ in range(100):
        [made] = pptx.Presentation(str(cocoon.saved(".pptx"))).slides
        left_in = [shape.has_chart for shape in made.shapes if shape.has_chart or shape.has_table]
        if left_in == [False]:
            break
        page.wait_for_timeout(100)
    assert left_in == [False]


def test_a_chart_beside_two_texts(person: Person, tmp_path) -> None:
    """Both texts and the chart are on the screen."""
    deck = pptx.Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[3])
    slide.shapes.title.text = "Prêts"
    slide.placeholders[1].text_frame.text = "Mai dépasse avril"
    slide.placeholders[2].text_frame.text = "Juillet reste haut"
    data = CategoryChartData()
    data.categories = ["Avril", "Mai"]
    data.add_series("Prêts", (1200, 1237))
    slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, 4800000, 2500000, 4000000, 3000000, data)
    file = tmp_path / "textes.pptx"
    deck.save(str(file))
    person.open_file(file)
    stage = person.work.locator(".cv-stage-slide")
    expect(stage.locator(".cv-points")).to_have_text([re.compile("Mai dépasse avril"), re.compile("Juillet reste haut")])
    page, chart = stage.bounding_box(), stage.locator(".csh-chart svg").bounding_box()
    assert chart["height"] > page["height"] / 3 and chart["y"] + chart["height"] <= page["y"] + page["height"]


def test_a_table_takes_smaller_text_before_it_is_too_full(person: Person, tmp_path) -> None:
    """Fourteen rows are read on one slide, on a screen and on a phone, no smaller than twelve points; more are offered « Split »."""
    page = person.page
    deck = pptx.Presentation()
    for rows in (4, 14, 17):
        slide = deck.slides.add_slide(deck.slide_layouts[5])
        slide.shapes.title.text = f"{rows} postes"
        table = slide.shapes.add_table(rows + 1, 3, 457200, 1500000, 8000000, 3000000).table
        for row in range(rows + 1):
            table.cell(row, 0).text = f"Poste {row}"
    file = tmp_path / "postes.pptx"
    deck.save(str(file))
    person.open_file(file)
    full = page.get_by_text(person.t("slides.full"))
    stage = person.work.locator(".cv-stage-slide")
    for width, height in ((1440, 900), (390, 844)):
        page.set_viewport_size({"width": width, "height": height})
        sizes = []
        for at, fits in enumerate((True, True, False)):
            thumbs(person).nth(at).click()
            expect(stage.locator(".cv-slide-title")).to_have_text(re.compile("postes"))
            expect(full).to_have_count(0 if fits else 1)
            cell = stage.locator(".cv-slide-table td").first
            points = cell.evaluate("(td) => parseFloat(getComputedStyle(td).fontSize) * 960 / td.closest('.cv-slide').getBoundingClientRect().width")
            sizes.append(points)
        assert sizes[0] > 20 and all(size > 11.9 for size in sizes), sizes


def test_a_long_table_beside_a_chart_is_cut_where_it_fits(person: Person, tmp_path) -> None:
    """Every row is read, the chart stays with the first slide, and none is still said to be too full."""
    deck = pptx.Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[1])
    slide.shapes.title.text = "Prêts"
    slide.placeholders[1].text_frame.text = "Mai dépasse avril"
    table = slide.shapes.add_table(13, 2, 457200, 2500000, 4000000, 1200000).table
    for row in range(13):
        table.cell(row, 0).text = f"Ligne {row}"
    data = CategoryChartData()
    data.categories = ["Avril", "Mai"]
    data.add_series("Prêts", (4, 9))
    slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, 4800000, 2500000, 4000000, 3000000, data)
    file = tmp_path / "longue.pptx"
    deck.save(str(file))
    person.open_file(file)
    full = person.work.get_by_text(person.t("slides.full"))
    expect(full).to_be_visible()
    person.button("slides.split", person.work).click()
    expect(thumbs(person)).not_to_have_count(1)
    rows = 0
    for n in range(thumbs(person).count()):
        thumbs(person).nth(n).click()
        expect(thumbs(person).nth(n)).to_have_attribute("aria-current", re.compile("."))
        expect(full).to_have_count(0)
        stage = person.work.locator(".cv-stage-slide")
        expect(stage.locator(".cv-slide-chart")).to_have_count(1 if n == 0 else 0)
        rows += stage.locator(".cv-slide-table > tbody > tr").count()
    assert rows == 12


def test_another_layout_is_tried_and_left(person: Person, cocoon: Cocoon, tmp_path) -> None:
    """A chart shown as a table, then as points, comes back with its figures; so says the file."""
    deck = pptx.Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[5])
    slide.shapes.title.text = "Prêts"
    data = CategoryChartData()
    data.categories = ["Avril", "Mai"]
    data.add_series("Prêts", (4.5, 9))
    slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, 900000, 1800000, 7000000, 4000000, data)
    file = tmp_path / "essai.pptx"
    deck.save(str(file))
    person.open_file(file)
    stage = person.work.locator(".cv-stage-slide")
    act(person, 1, "layout_table")
    expect(stage.locator("tbody tr")).to_have_count(2)
    act(person, 1, "layout_content")
    act(person, 1, "layout_chart")
    expect(stage.locator(".cv-slide-chart")).to_be_visible()
    act(person, 1, "layout_content")
    expect(part(person, "point", n=1)).to_have_text("Avril · 4,5" if person.locale == "fr" else "Avril · 4.5")
    act(person, 1, "layout_chart")
    expect(stage.locator(".cv-points")).to_have_count(0)
    [made] = saved(person, cocoon)
    [chart] = [shape.chart for shape in made.shapes if shape.has_chart]
    assert list(chart.plots[0].categories) == ["Avril", "Mai"]
    assert [(one.name, list(one.values)) for one in chart.series] == [("Prêts", [4.5, 9])]
    assert not [shape for shape in made.shapes if shape.has_table]


def test_nothing_is_left_out_of_what_is_shown(person: Person, tmp_path) -> None:
    """A slide that is too full in the editor is shown whole to the room: rows, points, and both beside a chart."""
    page = person.page
    deck = pptx.Presentation()
    data = CategoryChartData()
    data.categories = ["Avril", "Mai"]
    data.add_series("Prêts", (4, 9))
    long = "Un point assez long pour prendre deux lignes entières sur la diapositive, même en petit"
    for rows, points, chart in ((12, 3, True), (25, 0, False), (0, 14, False), (3, 1, False)):
        slide = deck.slides.add_slide(deck.slide_layouts[1])
        slide.shapes.title.text = f"{rows} lignes, {points} points"
        slide.placeholders[1].text_frame.text = "\n".join([long] * points)
        if rows:
            table = slide.shapes.add_table(rows + 1, 2, 457200, 2500000, 4000000, 1200000).table
            for row in range(rows + 1):
                table.cell(row, 0).text = f"Ligne {row}"
        if chart:
            slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, 4800000, 2500000, 4000000, 3000000, data)
    file = tmp_path / "pleines.pptx"
    deck.save(str(file))
    person.open_file(file)
    for width, height in ((1440, 900), (844, 390)):
        page.set_viewport_size({"width": width, "height": height})
        thumbs(person).first.click()
        expect(person.work.get_by_text(person.t("slides.full"))).to_be_visible()
        person.button("slides.present").click()
        show = page.get_by_role("dialog", name=person.t("slides.presentation"))
        for number, lines in enumerate((12 + 3, 25, 14, 3 + 1), 1):
            expect(show.locator(".cv-present-count")).to_have_text(f"{number} / 4")
            foot = show.locator(".cv-slide-body").bounding_box()
            parts = show.locator(".cv-slide-table > tbody > tr, .cv-points > li").all()
            assert len(parts) == lines
            assert all(box["y"] + box["height"] <= foot["y"] + foot["height"] + 1.5 for box in (part.bounding_box() for part in parts)), number
            page.keyboard.press("ArrowRight")
        # One that fits is not made smaller.
        assert show.locator(".cv-slide").evaluate("(slide) => slide.style.getPropertyValue('--squeeze')") == ""
        page.keyboard.press("Escape")
        expect(show).to_have_count(0)


def two_fingers(person: Person, x: float, y: float) -> float:
    """Two fingers go apart round a point. How much larger the page is then: it follows a little after the fingers."""
    page, touch = person.page, person.wire()
    for step in range(13):
        apart = 20 + 10 * step
        points = [{"x": x - apart, "y": y, "id": 0}, {"x": x + apart, "y": y, "id": 1}]
        touch.send("Input.dispatchTouchEvent", {"type": "touchMove" if step else "touchStart", "touchPoints": points})
        page.wait_for_timeout(20)
    touch.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    for _ in range(50):
        if page.evaluate("window.visualViewport.scale") > 2:
            break
        page.wait_for_timeout(100)
    return page.evaluate("window.visualViewport.scale")


def test_a_full_table_is_read_on_a_phone(people, cocoon: Cocoon, locale: str, tmp_path) -> None:
    """Too small as it stands: one act makes it readable, it is moved with a finger, one act puts it back. Two fingers do it too."""
    person: Person = people(locale, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    person.begin(cocoon.url)
    page = person.page
    deck = pptx.Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[5])
    slide.shapes.title.text = "Postes"
    table = slide.shapes.add_table(15, 3, 457200, 1500000, 8000000, 3000000).table
    for row in range(15):
        table.cell(row, 2).text = f"Poste {row}"
    file = tmp_path / "postes.pptx"
    deck.save(str(file))
    person.open_file(file)
    cell = person.work.locator(".cv-stage-slide .cv-slide-table td").last
    height = "(td) => parseFloat(getComputedStyle(td).fontSize)"
    assert cell.evaluate(height) < 6
    person.button("canvas.more").click()
    page.get_by_role("menuitem", name=person.t("canvas.zoom")).click()
    pane = page.get_by_role("group", name=person.t("canvas.zoom"))
    expect(pane).to_be_visible()
    assert cell.evaluate(height) >= 13.5
    # Nothing of the page itself is pushed out: only the slide moves in its room.
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    # The small slides stay in reach under the pane.
    assert pane.bounding_box()["y"] + pane.bounding_box()["height"] <= thumbs(person).first.bounding_box()["y"]
    cell.tap()
    expect(cell.get_by_role("textbox")).to_be_focused()
    expect(cell).to_be_in_viewport()
    # A letter opened beside it has its own size; the slide keeps the one it was given.
    person.button("canvas.more").click()
    page.get_by_role("menuitem", name=person.t("canvas.newOrOpen")).click()
    person.dialog.get_by_role("button", name=re.compile(f"^{re.escape(person.t('canvas.kind_text'))}")).first.click()
    expect(person.work.locator(".cv-slides")).to_have_count(0)
    expect(pane).to_have_count(0)
    person.button("canvas.works").click()
    page.get_by_role("menuitemradio", name=re.compile("postes")).or_(page.get_by_role("menuitemcheckbox", name=re.compile("postes"))).first.click()
    expect(pane).to_be_visible()
    assert cell.evaluate(height) >= 13.5
    pane.get_by_role("button", name=re.compile(re.escape(person.t("canvas.zoomReset")))).tap()
    expect(pane).to_have_count(0)
    assert cell.evaluate(height) < 6
    box = person.work.locator(".cv-stage-slide").bounding_box()
    assert two_fingers(person, box["x"] + box["width"] / 2, box["y"] + box["height"] / 2) > 2, page.evaluate(
        """() => { const chain = []; for (let el = document.querySelector(".cv-stage-slide"); el; el = el.parentElement) chain.push(getComputedStyle(el).touchAction);
        return [document.querySelector("meta[name=viewport]").content, chain.join(" "), innerWidth, visualViewport.width].join(" | "); }""")


def test_shown_with_the_mouse(person: Person) -> None:
    page = person.page
    begin(person, "Un", "Deux", "Trois")
    thumbs(person).first.click()
    person.button("slides.present").click()
    show = page.get_by_role("dialog", name=person.t("slides.presentation"))
    at = show.locator(".cv-present-count")
    expect(at).to_have_text("1 / 3")
    person.button("slides.next", show).click()
    expect(at).to_have_text("2 / 3")
    person.button("slides.previous", show).click()
    expect(at).to_have_text("1 / 3")
    # A press on the slide goes on, one at its left goes back; so does drawing it sideways.
    page.mouse.click(1000, 300)
    expect(at).to_have_text("2 / 3")
    page.mouse.click(100, 300)
    expect(at).to_have_text("1 / 3")
    for start, end, there in ((900, 500, "2 / 3"), (500, 900, "1 / 3")):
        page.mouse.move(start, 300)
        page.mouse.down()
        page.mouse.move(end, 310)
        page.mouse.up()
        expect(at).to_have_text(there)
    person.button("slides.next", show).click()
    person.button("slides.close", show).click()
    expect(show).to_have_count(0)
    # The page comes back on the slide that was shown.
    expect(thumbs(person).nth(1)).to_have_attribute("aria-current", "true")
