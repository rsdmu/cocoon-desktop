"""The text by hand, a control at a time; what it wrote is read in the saved Word file."""

from __future__ import annotations

import base64
import re

import docx
import pytest
from docx.enum.text import WD_ALIGN_PARAGRAPH
from playwright.sync_api import Locator, expect

from .journey_remove import DOT, choose
from .journey_text import paper, words_of
from .person import LINE_END, LINE_START, LONG, Person
from .server import Cocoon

MOD = "ControlOrMeta"


def begin(person: Person, *lines: str) -> None:
    person.begin_work("Letter")
    paper(person).click()
    for number, line in enumerate(lines):
        if number:
            person.page.keyboard.press("Enter")
        person.page.keyboard.type(line)


def block(person: Person, words: str) -> Locator:
    return paper(person).locator("[data-bid]").filter(has_text=words).first


def select(person: Person, words: str) -> None:
    """The whole line. The caret moves first: the bar of the last selection may stand on this one."""
    person.page.keyboard.press("ArrowRight")
    expect(bar(person)).to_have_count(0)
    block(person, words).click(click_count=3)


def bar(person: Person) -> Locator:
    return person.page.get_by_role("toolbar", name=person.t("text.onSelection"), exact=True)


def rail(person: Person) -> Locator:
    return person.page.get_by_role("toolbar", name=person.t("text.tools"), exact=True)


def styled(person: Person, key: str) -> None:
    rail(person).get_by_role("button", name=re.compile(f"^{person.t('text.style')}")).click()
    name = re.compile(f"^{re.escape(person.t(f'text.{key}'))}")
    person.page.get_by_role("menuitemradio", name=name).or_(person.page.get_by_role("menuitemcheckbox", name=name)).click()


def saved(person: Person, cocoon: Cocoon) -> dict[str, object]:
    person.save_copy()
    return {one.text: one for one in docx.Document(str(cocoon.saved(".docx"))).paragraphs if one.text}


def look(line) -> str:
    """Its style; for a list, what stands before the line, and its level."""
    props = line._p.pPr
    if props is None or props.numPr is None:
        return line.style.name
    tag = lambda name: "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}" + name  # noqa: E731
    level, numbers = props.numPr.ilvl.val, line.part.numbering_part.element
    [num] = [one for one in numbers.findall(tag("num")) if one.numId == props.numPr.numId.val]
    [kind] = [one for one in numbers.findall(tag("abstractNum")) if one.get(tag("abstractNumId")) == str(num.abstractNumId.val)]
    [at] = [one for one in kind.findall(tag("lvl")) if one.get(tag("ilvl")) == str(level)]
    return f"{at.find(tag('numFmt')).get(tag('val'))} {level}"


def looks(found: dict) -> dict[str, str]:
    return {text: look(one) for text, one in found.items()}


STYLES = {"h1": "Heading 1", "h2": "Heading 2", "h3": "Heading 3", "bullets": "bullet 0", "numbers": "decimal 0", "quote": "quote"}


def test_styles_from_the_menu(person: Person, cocoon: Cocoon) -> None:
    lines = [f"Ligne {key}" for key in STYLES] + ["Ligne paragraph", "Ligne center", "Ligne right", "Ligne left"]
    begin(person, *lines)
    for key in STYLES:
        block(person, f"Ligne {key}").click()
        styled(person, key)
    block(person, "Ligne paragraph").click()
    styled(person, "h1")
    styled(person, "paragraph")
    for key in ("center", "right", "left"):
        block(person, f"Ligne {key}").click()
        if key == "left":
            styled(person, "right")
        styled(person, key)
    found = saved(person, cocoon)
    names = looks(found)
    for key, name in STYLES.items():
        assert names[f"Ligne {key}"] == name, names
    assert names["Ligne paragraph"] == names["Ligne left"]
    assert found["Ligne center"].alignment == WD_ALIGN_PARAGRAPH.CENTER
    assert found["Ligne right"].alignment == WD_ALIGN_PARAGRAPH.RIGHT
    assert found["Ligne left"].alignment in (None, WD_ALIGN_PARAGRAPH.LEFT)


def test_styles_from_the_keys(person: Person, cocoon: Cocoon) -> None:
    keys = {"h1": "Alt+1", "h2": "Alt+2", "h3": "Alt+3", "numbers": "Shift+7", "bullets": "Shift+8", "quote": "Shift+9"}
    begin(person, *(f"Ligne {key}" for key in keys), "Ligne paragraph")
    press = person.page.keyboard.press
    for key, chord in keys.items():
        block(person, f"Ligne {key}").click()
        press(f"{MOD}+{chord}")
    block(person, "Ligne paragraph").click()
    press(f"{MOD}+Alt+1")
    press(f"{MOD}+Alt+0")
    names = looks(saved(person, cocoon))
    for key in keys:
        assert names[f"Ligne {key}"] == STYLES[key], names
    assert names["Ligne paragraph"] not in STYLES.values()


def test_marks_by_button_and_by_key(person: Person, cocoon: Cocoon) -> None:
    marks = {"bold": "b", "italic": "i", "underline": "u"}
    begin(person, *(f"{way} {mark}" for mark in marks for way in ("Bouton", "Touche")), "Reste")
    for mark, key in marks.items():
        select(person, f"Bouton {mark}")
        button = person.button(f"text.{mark}", bar(person))
        button.click()
        expect(button).to_have_attribute("aria-pressed", "true")
        select(person, f"Touche {mark}")
        person.page.keyboard.press(f"{MOD}+{key}")
        expect(button).to_have_attribute("aria-pressed", "true")
    # Alt+F10 goes to the bar, Escape comes back to the words.
    select(person, "Reste")
    expect(bar(person)).to_be_visible()
    person.page.keyboard.press("Alt+F10")
    expect(bar(person).get_by_role("button").first).to_be_focused()
    person.page.keyboard.press("Escape")
    expect(paper(person)).to_be_focused()
    found = saved(person, cocoon)
    for mark in marks:
        for way in ("Bouton", "Touche"):
            [run] = found[f"{way} {mark}"].runs
            assert [one for one in marks if getattr(run, one)] == [mark]
    assert not any(getattr(found["Reste"].runs[0], one) for one in marks)


def test_signs_and_keys_of_a_list(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    begin(person, "# Titre", "- Un")
    page.keyboard.press("Enter")
    page.keyboard.press("Tab")
    page.keyboard.type("Dedans")
    page.keyboard.press("Enter")
    page.keyboard.press("Shift+Tab")
    page.keyboard.type("Deux")
    # The line goes up twice, above the two others.
    page.keyboard.press("Alt+Shift+ArrowUp")
    page.keyboard.press("Alt+Shift+ArrowUp")
    page.keyboard.press("Alt+Shift+ArrowDown")
    names = looks(saved(person, cocoon))
    assert list(names) == ["Titre", "Un", "Deux", "Dedans"]
    assert names["Titre"] == "Heading 1" and names["Un"] == names["Deux"] == "bullet 0"
    assert names["Dedans"] == "bullet 1"


def test_lines_are_joined(person: Person, cocoon: Cocoon) -> None:
    press = person.page.keyboard.press
    begin(person, "Un", "Deux", "Trois", "Quatre")
    block(person, "Deux").click()
    press(LINE_START)
    press("Backspace")
    expect(block(person, "Un")).to_have_text("UnDeux")
    block(person, "Trois").click()
    press(LINE_END)
    press("Delete")
    expect(block(person, "Trois")).to_have_text("TroisQuatre")
    # What is selected over two lines goes at one press.
    press(LINE_START)
    press("Shift+ArrowUp")
    press("Backspace")
    assert list(saved(person, cocoon)) == ["TroisQuatre"]


def test_an_act_is_undone_alone(person: Person) -> None:
    """At once after the words: the bold goes, the words stay."""
    begin(person, "Bonjour")
    person.page.keyboard.press(f"{MOD}+a")
    person.page.keyboard.press(f"{MOD}+b")
    bold = paper(person).locator("strong, b")
    expect(bold).to_have_text("Bonjour")
    person.page.keyboard.press(f"{MOD}+z")
    expect(bold).to_have_count(0)
    expect(paper(person)).to_contain_text("Bonjour")
    person.page.keyboard.press(f"{MOD}+z")
    expect(paper(person)).not_to_contain_text("Bonjour")


def paste_plain(person: Person) -> None:
    """Mod+Shift+V. On a Mac a driven browser needs to be told which command these keys are."""
    mac = person.page.evaluate("navigator.platform.startsWith('Mac')")
    if not mac:
        person.page.keyboard.press(f"{MOD}+Shift+v")
        return
    wire = person.wire()
    key = {"key": "v", "code": "KeyV", "windowsVirtualKeyCode": 86, "modifiers": 4 | 8}
    wire.send("Input.dispatchKeyEvent", {"type": "keyDown", "commands": ["pasteAndMatchStyle"], **key})
    wire.send("Input.dispatchKeyEvent", {"type": "keyUp", **key})
    wire.detach()


def test_words_are_copied_and_moved(person: Person, cocoon: Cocoon) -> None:
    person.with_clipboard()
    press = person.page.keyboard.press
    begin(person, "Gras", "Autre", "Fin ")
    select(person, "Gras")
    press(f"{MOD}+b")
    press(f"{MOD}+c")
    block(person, "Fin").click()
    press(LINE_END)
    press(f"{MOD}+v")
    expect(block(person, "Fin")).to_have_text("Fin Gras")
    paste_plain(person)
    expect(block(person, "Fin")).to_have_text("Fin GrasGras")
    select(person, "Autre")
    press(f"{MOD}+x")
    expect(paper(person)).not_to_contain_text("Autre")
    block(person, "Fin").click()
    press(LINE_END)
    press(f"{MOD}+v")
    # Words pasted without their style take the one of the words before them.
    last = saved(person, cocoon)["Fin GrasGrasAutre"]
    assert [(run.text, bool(run.bold)) for run in last.runs] == [("Fin ", False), ("GrasGras", True), ("Autre", False)]


def test_words_are_dropped_on_the_page(person: Person, cocoon: Cocoon) -> None:
    begin(person, "Ici ")
    line = block(person, "Ici")
    box = line.bounding_box()
    assert box
    line.evaluate(
        """(el, [x, y]) => { const data = new DataTransfer(); data.setData("text/plain", "et là");
        el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data, clientX: x, clientY: y })); }""",
        [box["x"] + box["width"] - 2, box["y"] + box["height"] / 2],
    )
    expect(line).to_have_text("Ici et là")
    assert list(saved(person, cocoon)) == ["Ici et là"]


def test_a_table_is_made_and_filled(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    keys = page.keyboard
    person.with_clipboard()
    begin(person, "Avant")
    person.button("text.table", rail(person)).click()
    table = person.work.get_by_role("table")
    cells = table.locator("[data-cell]")
    expect(cells).to_have_count(9)
    cells.first.click()
    for word in ("Jour", "Heure", "Lieu", "Lundi"):
        keys.type(word)
        keys.press("Tab")
    keys.press("Shift+Tab")
    expect(cells.nth(3)).to_be_focused()
    keys.press("Enter")
    expect(cells.nth(6)).to_be_focused()
    keys.press("ArrowUp")
    expect(cells.nth(3)).to_be_focused()
    # Cells copied elsewhere fill the ones from here.
    page.evaluate("() => navigator.clipboard.writeText('Mardi\\t9 h\\nJeudi\\t10 h')")
    keys.press(f"{MOD}+v")
    expect(cells.nth(7)).to_have_text("10 h")

    def act(at: str, key: str) -> None:
        table.get_by_text(at, exact=True).click()
        person.button("text.tableActs", person.work).click()
        choose(person, key)

    act("Jeudi", "text.rowAbove")
    expect(cells).to_have_count(12)
    act("Jeudi", "text.rowBelow")
    expect(cells).to_have_count(15)
    act("Heure", "text.colBefore")
    expect(cells).to_have_count(20)
    act("Heure", "text.colAfter")
    expect(cells).to_have_count(25)
    # Tab in the last cell adds a line.
    cells.last.click()
    keys.press("Tab")
    expect(cells).to_have_count(30)
    # A press under the table goes on writing there.
    person.work.locator(".cv-after").click()
    keys.type("Après")
    person.save_copy()
    file = docx.Document(str(cocoon.saved(".docx")))
    assert [one.text for one in file.paragraphs if one.text] == ["Avant", "Après"]
    assert [[one.text for one in row.cells] for row in file.tables[0].rows] == [
        ["Jour", "", "Heure", "", "Lieu"], ["Mardi", "", "9 h", "", ""], [""] * 5, ["Jeudi", "", "10 h", "", ""], [""] * 5, [""] * 5,
    ]


def test_an_image_is_added_and_described(person: Person, cocoon: Cocoon, tmp_path) -> None:
    dot = tmp_path / "point.png"
    dot.write_bytes(base64.b64decode(DOT))
    begin(person, "Avant")
    with person.page.expect_file_chooser() as chooser:
        person.button("text.image", rail(person)).click()
    chooser.value.set_files(dot)
    image = person.work.locator(".cv-image-stop")
    expect(image.locator("img")).to_be_visible(timeout=LONG)
    image.click()
    field = lambda key: person.work.get_by_role("textbox", name=person.t(f"text.{key}"), exact=True)  # noqa: E731
    field("alt").fill("Un point rouge")
    field("caption").fill("Le point")
    person.save_copy()
    file = cocoon.saved(".docx")
    book = docx.Document(str(file))
    assert len(book.inline_shapes) == 1
    assert book.inline_shapes[0]._inline.docPr.get("descr") == "Un point rouge"
    assert "Le point" in words_of(file)


def webp(person: Person) -> bytes:
    if person.engine == "webkit":
        pytest.skip("This engine opens a WebP and does not make one")
    drawn = person.page.evaluate(
        """() => { const one = document.createElement("canvas"); one.width = 40; one.height = 20;
        one.getContext("2d").fillRect(0, 0, 40, 20); return one.toDataURL("image/webp").split(",")[1]; }"""
    )
    found = base64.b64decode(drawn)
    assert found[8:12] == b"WEBP"
    return found


def test_a_webp_goes_in_as_a_png(person: Person, cocoon: Cocoon, tmp_path) -> None:
    """Older versions of Word show an empty frame for a WebP."""
    photo = tmp_path / "photo.webp"
    photo.write_bytes(webp(person))
    begin(person, "Avant")
    with person.page.expect_file_chooser() as chooser:
        person.button("text.image", rail(person)).click()
    chooser.value.set_files(photo)
    expect(person.work.locator(".cv-image-stop img")).to_be_visible(timeout=LONG)
    person.save_copy()
    book = docx.Document(str(cocoon.saved(".docx")))
    [picture] = [part for part in book.part.package.iter_parts() if "/media/" in part.partname]
    assert picture.content_type == "image/png" and picture.blob.startswith(b"\x89PNG")
    assert (picture.image.px_width, picture.image.px_height) == (40, 20)


def test_what_a_file_shows_badly_is_said(person: Person, tmp_path) -> None:
    """A WebP under the name of a PNG goes in as it is: saved or exported, the file says so."""
    photo = tmp_path / "photo.png"
    photo.write_bytes(webp(person))
    begin(person, "Avant")
    with person.page.expect_file_chooser() as chooser:
        person.button("text.image", rail(person)).click()
    chooser.value.set_files(photo)
    expect(person.work.locator(".cv-image-stop img")).to_be_visible(timeout=LONG)
    told = person.page.locator(".ct-toast-warning").filter(has_text="WebP")
    person.save_copy()
    expect(told).to_have_count(1)
    person.page.get_by_test_id("cv-more").click()
    with person.page.expect_download():
        person.page.get_by_role("menuitem", name=person.t("canvas.x_docx"), exact=True).click()
    expect(told).to_have_count(2)
    expect(told.last).to_contain_text(person.t("canvas.exported", what=person.t("canvas.x_docx")))


def test_a_passage_is_shortened_from_the_bar(person: Person) -> None:
    line = person.pick(
        "The library will be closed on Monday because of the works that have to be done in the main hall.",
        "La bibliothèque sera fermée lundi en raison des travaux qui doivent être faits dans la grande salle.",
    )
    begin(person, line)
    for key in ("shorten", "clearer"):
        select(person, line[:14])
        person.button(f"text.{key}", bar(person)).click()
        expect(person.page.get_by_text(person.t(f"text.{key}Ask")).last).to_be_attached(timeout=LONG)
        person.answered()


def signing(person: Person) -> Locator:
    return person.page.get_by_role("group", name=person.t("chat.signAs"))


def test_the_name_that_signs_is_asked_once(person: Person) -> None:
    page = person.page
    paper = person.work.locator("[contenteditable='true']").last
    person.ask(person.pick("Write a letter to Marie about the rent", "Écris une lettre à Marie au sujet du loyer"))
    name = signing(person).get_by_role("textbox")
    expect(name).to_be_visible(timeout=LONG)
    person.answered()
    # With no name yet, one is taken to the place to write it.
    person.button("chat.sign", signing(person)).click()
    expect(name).to_be_focused()
    # Two letters that are inside many words.
    name.fill("Al")
    page.keyboard.press("Enter")
    expect(signing(person)).to_have_count(0)
    expect(paper).to_have_text(re.compile(r"[^\w\s]\s*Al\s*$"))
    # The next one is signed by itself, without a question.
    person.visit("")
    person.ask(person.pick("Write an email to Marie about the rent", "Écris un courriel à Marie au sujet du loyer"))
    person.answered()
    expect(paper).to_have_text(re.compile(r"[^\w\s]\s*Al\s*$"))
    expect(signing(person)).to_have_count(0)


def test_one_can_sign_with_no_name(person: Person) -> None:
    letter = person.pick("Write a letter to Marie about the rent", "Écris une lettre à Marie au sujet du loyer")
    person.ask(letter)
    person.answered()
    person.button("chat.signNone", signing(person)).click()
    expect(signing(person)).to_have_count(0)
    person.visit("")
    person.ask(letter)
    person.answered()
    expect(signing(person)).to_have_count(0)
