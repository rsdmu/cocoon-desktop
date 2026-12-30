"""PDF forms: what each field asks, whose part it stands in, and the values written as a browser would."""

from __future__ import annotations

from pathlib import Path

import pytest
from pypdf import PdfReader
from pypdf.constants import UserAccessPermissions

from cocoon_adapters.docs_ocr import extract_document
from cocoon_adapters.pdf_form import PdfFormError, pdf_form_read, pdf_form_write
from cocoon_adapters.pdf_text import open_pdf
from cocoon_policy.paths import PathPolicy
from pdf_files import PdfMaker, stacked
from pdf_forms import COMB, HEIGHT, PASSWORD, READ_ONLY, SEVERAL_LINES, WIDTH, FormMaker, kept


@pytest.fixture
def policy(tmp_path: Path) -> PathPolicy:
    made = PathPolicy()
    made.grant(tmp_path, kind="directory")
    return made


def card(rotation: int = 0) -> FormMaker:
    """One field of each kind."""
    made = FormMaker(rotation)
    made.say(50, 60, "Library card", 18)
    made.say(50, 100, "Full name").text("Text1", 50, 104)
    made.say(300, 100, "Postal code").text("Text2", 300, 104, 120, flags=COMB, most=6)
    made.say(50, 154, "Phone:").text("Text3", 90, 142, 150)
    made.text("Text4", 300, 142, 150).say(300, 172, "(date of birth)", 9)
    made.say(50, 200, "Remarks").text("Text5", 50, 204, 400, 60, flags=SEVERAL_LINES)
    made.check("Check Box6", 50, 290).say(68, 300, "I want the newsletter")
    made.say(50, 330, "Member already?").radio("Group7", {"0": (150, 320), "1": (210, 320)}).say(166, 330, "Yes").say(226, 330, "No")
    made.say(50, 360, "Province").choice("Dropdown8", 110, 348, [("QC", "Quebec"), ("ON", "Ontario")])
    made.say(300, 360, "Card number").text("Text9", 375, 348, 100, flags=READ_ONLY, value="A-204")
    return made.say(50, 400, "Signature").signature("Signature10", 50, 404)


def read(path: Path, policy: PathPolicy) -> dict[str, dict]:
    found = pdf_form_read(path, policy=policy)
    assert found["why"] is None
    return {one["id"]: one for one in found["fields"]}


@pytest.mark.parametrize("rotation", [0, 90, 180, 270])
def test_each_field_has_the_words_printed_near_it_and_its_place(tmp_path: Path, policy: PathPolicy, rotation: int) -> None:
    fields = read(card(rotation).save(tmp_path / "card.pdf"), policy)
    assert [(one["label"], one["type"], one["value"]) for one in fields.values()] == [
        ("Full name", "text", ""),
        ("Postal code", "text", ""),
        ("Phone", "text", ""),
        ("(date of birth)", "text", ""),
        ("Remarks", "text", ""),
        ("I want the newsletter", "check", ""),
        ("Member already?", "choice", ""),
        ("Province", "choice", ""),
        ("Card number", "text", "A-204"),
        ("Signature", "signature", ""),
    ]
    assert fields["Text1"]["box"] == [round(v, 4) for v in (50 / WIDTH, 104 / HEIGHT, 200 / WIDTH, 18 / HEIGHT)]
    assert (fields["Text2"]["most"], fields["Text5"]["lines"], fields["Text9"]["locked"]) == (6, True, True)
    assert fields["Group7"]["options"] == ["Yes", "No"]
    assert [box[0] for box in fields["Group7"]["boxes"]] == [round(150 / WIDTH, 4), round(210 / WIDTH, 4)]
    assert fields["Dropdown8"]["options"] == ["Quebec", "Ontario"]
    assert {one.get("title") for one in fields.values()} == {"Library card"}


def test_the_words_of_the_file_come_first_unless_they_say_nothing(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker().say(50, 100, "Name").text("a", 50, 104, tip="Name of the parent")
    made.say(50, 150, "Town").text("b", 50, 154, tip="Text2")
    made.say(50, 200, "Email").text("c", 50, 204, tip="Write here the address at which we may reach you, and check that it has no mistake, for we will write to it.")
    made.text("form1[0].#subform[0].HomePhone[0]", 50, 500).text("Text12", 50, 600)
    fields = read(made.save(tmp_path / "tips.pdf"), policy)
    assert [one["label"] for one in fields.values()] == ["Name of the parent", "Town", "Email", "Home Phone", ""]


def test_a_label_is_of_the_closest_field_and_not_of_the_next_one(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker()
    made.say(50, 100, "Town").text("a", 80, 88, 30).text("b", 114, 88, 60).text("unseen", 180, 88, 60, hidden=True)
    made.check("c", 50, 140).say(66, 150, "Cat").check("d", 100, 140).say(116, 150, "Dog")
    made.say(50, 200, "Phone ______").text("e", 90, 188, 100)
    made.say(50, 250, "Street").text("f", 50, 254, 200, 9).text("g", 50, 264, 200, 9)
    made.say(90, 300, "Write clearly").say(50, 316, "Email").text("h", 90, 304)
    made.say(84, 372, "Copy", sideways=True).text("i", 90, 354)
    fields = read(made.save(tmp_path / "near.pdf"), policy)
    # The second line for the street is still the street.
    assert [one["label"] for one in fields.values()] == ["Town", "", "Cat", "Dog", "Phone", "Street", "Street", "Email", ""]


def test_titles_and_the_order_one_fills_them(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker()
    # The file holds its fields in no order at all.
    made.text("p2", 90, 238, 100).text("n2", 390, 98, 100).text("n1", 90, 98, 100).text("p3", 390, 128, 100).text("p1", 90, 128, 100).text("m", 90, 308, 100)
    made.say(50, 40, "Camp registration", 20)
    made.say(50, 80, "Child", 15).say(350, 80, "Emergency contact", 15)
    made.say(50, 110, "Name").say(350, 110, "Name").say(50, 140, "Phone").say(350, 140, "Phone")
    made.say(50, 200, "DOCTOR").say(50, 220, "The one who follows the child").say(50, 250, "Phone")
    made.say(350, 250, "Cell phone").text("c", 430, 238, 100)
    made.say(50, 268, "Two contacts at most.").say(50, 280, "Please write clearly for we read every form by hand and we thank you very much for it").say(50, 320, "Allergies")
    fields = read(made.save(tmp_path / "camp.pdf"), policy)
    assert [(name, one["title"], one.get("near")) for name, one in fields.items()] == [
        ("n1", "Child", None),
        ("p1", "Child", None),
        ("n2", "Emergency contact", None),
        ("p3", "Emergency contact", None),
        ("c", "Emergency contact", None),
        ("p2", "DOCTOR", ["The one who follows the child"]),
        ("m", "DOCTOR", ["The one who follows the child"]),
    ]


def _labels(made: FormMaker, path: Path, policy: PathPolicy, key: str = "label") -> list[str]:
    return [one.get(key, "") for one in read(made.save(path), policy).values()]


@pytest.mark.parametrize("rotation", [0, 90])
def test_a_field_in_a_drawn_cell_takes_the_words_of_its_cell(tmp_path: Path, policy: PathPolicy, rotation: int) -> None:
    made = FormMaker(rotation).draw(50, 100, 250, 40).draw(300, 100, 250, 40).draw(50, 140, 250, 40).draw(300, 140, 250, 40)
    # The words of the next row stand closer to the first field than its own.
    made.say(54, 110, "Town").text("a", 54, 120, 240, 18).say(304, 110, "Postal").say(304, 119, "code").text("b", 340, 120, 200, 18)
    made.say(54, 150, "Street").text("c", 90, 142, 200, 18).say(304, 152, "Buzzer").say(304, 176, "(if any)").text("d", 350, 156, 190, 12)
    assert _labels(made, tmp_path / "cells.pdf", policy) == ["Town", "Postal code", "Street", "Buzzer (if any)"]


def test_words_that_touch_over_a_line_are_in_two_cells_and_a_white_box_draws_none(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker().draw(50, 100, 100, 30).draw(150, 100, 150, 30).say(110, 110, "Town of").say(151, 110, "Birth year").text("a", 54, 113, 90, 14).text("b", 154, 113, 140, 14)
    assert _labels(made, tmp_path / "touch.pdf", policy) == ["Town of", "Birth year"]
    hidden = FormMaker().say(50, 112, "Town").draw(90, 98, 300, 24, grey=1).text("a", 100, 100, 100).say(210, 112, "in capitals")
    assert _labels(hidden, tmp_path / "white.pdf", policy) == ["Town"]
    ticks = FormMaker().draw(40, 96, 500, 0).draw(40, 122, 500, 0).draw(86, 102, 10, 10).draw(300, 102, 10, 10)
    ticks.say(50, 112, "Town").text("a", 100, 100, 100).say(210, 112, "in capitals")
    assert _labels(ticks, tmp_path / "ticks.pdf", policy) == ["Town"]


def test_two_fields_of_one_cell_have_each_its_label(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker().draw(50, 100, 500, 40).say(54, 112, "Town").text("a", 54, 116, 200).say(300, 112, "Street").text("b", 300, 116, 200)
    assert _labels(made, tmp_path / "two.pdf", policy) == ["Town", "Street"]


def test_a_row_of_a_table_is_named_by_its_line_and_a_column_by_its_heading(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker()
    for row, name in enumerate(["Town", "Street", "Buzzer"]):
        made.draw(50, 100 + 30 * row, 100, 30).draw(150, 100 + 30 * row, 200, 30).say(54, 112 + 30 * row, name).text(name, 200, 104 + 30 * row, 140, 24)
    assert _labels(made, tmp_path / "rows.pdf", policy) == ["Town", "Street", "Buzzer"]
    made = FormMaker().draw(50, 100, 100, 24).draw(150, 100, 200, 24).say(54, 116, "Season").say(154, 116, "Winter only")
    made.draw(50, 124, 100, 24).draw(150, 124, 200, 24).say(54, 140, "Rink").text("rink", 154, 126, 190, 20)
    assert _labels(made, tmp_path / "over.pdf", policy) == ["Rink"]
    made = FormMaker()
    for at, name in enumerate(["Medicine", "How often"]):
        made.draw(50 + 200 * at, 100, 200, 20).say(54 + 200 * at, 114, name)
        for row in range(3):
            made.draw(50 + 200 * at, 120 + 24 * row, 200, 24).text(f"{name}{row}", 54 + 200 * at, 122 + 24 * row, 190, 20)
    # Far under the table, a field alone is not of its column.
    made.text("Text9", 54, 420, 190, 20)
    assert _labels(made, tmp_path / "columns.pdf", policy) == ["Medicine", "How often"] * 3 + [""]


def test_a_label_over_or_under_is_the_closer_one(tmp_path: Path, policy: PathPolicy) -> None:
    under = FormMaker().text("a", 50, 88).say(50, 118, "Town").text("b", 50, 138).say(50, 168, "Street")
    assert _labels(under, tmp_path / "under.pdf", policy) == ["Town", "Street"]
    over = FormMaker().say(50, 100, "Town").text("a", 50, 104).say(50, 134, "Street").text("b", 50, 138)
    assert _labels(over, tmp_path / "over.pdf", policy) == ["Town", "Street"]
    next_one = FormMaker().text("Text1", 50, 100).say(50, 134, "Town").text("b", 50, 138)
    assert _labels(next_one, tmp_path / "next.pdf", policy) == ["", "Town"]
    long = FormMaker().say(50, 88, "Name of the person who").say(50, 100, "picks up the child").text("a", 50, 104)
    assert _labels(long, tmp_path / "long.pdf", policy) == ["Name of the person who picks up the child"]
    money = FormMaker().say(50, 100, "Amount paid").say(180, 100, "$").text("a", 190, 88, 80).say(50, 130, "Balance due").text("b", 380, 118, 80)
    for x in range(130, 370, 20):
        money.say(x, 130, ".")
    assert _labels(money, tmp_path / "money.pdf", policy) == ["Amount paid", "Balance due"]


def test_both_names_of_a_field_are_given_when_they_differ(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker().say(50, 100, "Phone").text("a", 50, 104, tip="Enter the number of the clinic").say(50, 150, "Town").text("b", 50, 154, tip="To wn")
    fields = read(made.save(tmp_path / "both.pdf"), policy)
    assert [(one["label"], one.get("also")) for one in fields.values()] == [("Enter the number of the clinic", "Phone"), ("Town", None)]


def test_a_heading_on_a_strip_and_what_is_said_under_it(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker()
    for at, name in ((80, "Part A: Your home (write in capitals, leave no line empty, and use one sheet for each home)"), (240, "Part B: Where we write to you")):
        made.draw(40, at, 520, 18, grey=0.8).say(50, at + 13, name)
    made.say(50, 120, "Town").text("a", 50, 124).say(50, 274, "Fill in only if it is different from your home.").say(50, 300, "Town").text("b", 50, 304)
    made.say(50, 340, "ANSWER IN CAPITALS").say(50, 370, "Street").text("c", 50, 374)
    fields = read(made.save(tmp_path / "strips.pdf"), policy)
    assert [(one["title"], one.get("near")) for one in fields.values()] == [("Part A: Your home", None), ("Part B: Where we write to you", ["Fill in only if it is different from your home."]), ("Part B: Where we write to you", ["ANSWER IN CAPITALS", "Fill in only if it is different from your home."])]


def test_a_title_over_the_label_counts_though_its_field_starts_far_to_the_right(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker().say(100, 60, "Registration", 20).say(50, 90, "Child", 15).say(50, 112, "Nickname").text("a", 200, 100)
    assert _labels(made, tmp_path / "title.pdf", policy, "title") == ["Child"]


def _titles(made: FormMaker, path: Path, policy: PathPolicy) -> dict[str, str]:
    return {name: one.get("title", "") for name, one in read(made.save(path), policy).items()}


def test_what_is_over_nothing_is_no_title(tmp_path: Path, policy: PathPolicy) -> None:
    for i, line in enumerate(["Form B-12", "Formulaire 40 (rev. mai 2026)", "OMB No. 15-0074", "\u2022 BRING A PHOTO"]):
        made = FormMaker().say(50, 60, "Your boat", 16).say(50, 90, line, 16).say(50, 130, "Town").text("a", 50, 134)
        assert _titles(made, tmp_path / f"{i}.pdf", policy) == {"a": "Your boat"}, line
    kept_ones = FormMaker().say(50, 60, "Your boat", 16).say(50, 100, "Form of payment", 16).say(50, 130, "Town").text("a", 50, 134)
    assert _titles(kept_ones, tmp_path / "kept.pdf", policy) == {"a": "Form of payment"}


def test_a_note_or_a_sentence_on_a_strip_is_no_title(tmp_path: Path, policy: PathPolicy) -> None:
    def strips(second: str, size: float = 11, at: int = 98) -> FormMaker:
        made = FormMaker().draw(40, 40, 520, 18, grey=0.8).say(50, 53, "Who sails").draw(40, 80, 520, 18, grey=0.8).say(50, 93, "Where the boat sleeps")
        return made.draw(40, at, 520, 18, grey=0.9).say(50, at + 13, second, size).say(50, 150, "Town").text("a", 50, 154)

    long = "Write the town where the boat spends the winter and not the one where it was built by its first owner"
    assert _titles(strips("As written on the deed", 8), tmp_path / "note.pdf", policy) == {"a": "Where the boat sleeps"}
    assert _titles(strips(long, at=115), tmp_path / "long.pdf", policy) == {"a": "Where the boat sleeps"}
    assert _titles(strips("Its harbour"), tmp_path / "title.pdf", policy) == {"a": "Its harbour"}
    assert _titles(strips("As written on the deed", 8, at=115), tmp_path / "apart.pdf", policy) == {"a": "As written on the deed"}
    assert _titles(strips("4. " + long, at=115), tmp_path / "number.pdf", policy)["a"].startswith("4. Write the town where")


def test_a_blank_to_write_on_that_is_drawn_on_a_strip_is_no_title(tmp_path: Path, policy: PathPolicy) -> None:
    for i, blank in enumerate(["_" * 90, "3. " + "_" * 90, "-" * 85]):
        made = FormMaker().say(50, 40, "Your boat", 16).draw(40, 60, 540, 16, 0.7).say(44, 72, blank, 8).say(50, 110, "Town").text("a", 100, 98)
        assert _titles(made, tmp_path / f"{i}.pdf", policy) == {"a": "Your boat"}, blank


def test_a_page_whose_titles_cannot_be_found_is_still_given(tmp_path: Path, policy: PathPolicy, monkeypatch: pytest.MonkeyPatch) -> None:
    from cocoon_adapters import pdf_labels

    made = FormMaker().say(50, 60, "Skipper", 16).say(50, 130, "Town").text("b", 100, 118).say(50, 100, "Name").text("a", 100, 88)
    made.page().say(50, 60, "Boat", 16).say(50, 130, "Colour").text("c", 100, 118)
    path = made.save(tmp_path / "boat.pdf")
    place = pdf_labels._place

    def faulty(fields: list, *rest: object) -> list:
        if fields[0].page == 0:
            raise IndexError("no")
        return place(fields, *rest)  # type: ignore[arg-type]

    monkeypatch.setattr(pdf_labels, "_place", faulty)
    fields = read(path, policy)
    # Without « Skipper », nobody knows whose name it is: the label is not given either.
    assert [(name, one["label"], one.get("title", "")) for name, one in fields.items()] == [("a", "", ""), ("b", "", ""), ("c", "Colour", "Boat")]


def test_a_title_may_have_words_after_it_or_stand_in_the_middle(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker().say(50, 60, "BOAT").say(50, 80, "Colour").text("c", 100, 68)
    made.say(50, 130, "C. SKIPPER", 11).say(200, 130, "The skipper is:").check("owner", 300, 120).say(316, 130, "the owner").say(50, 160, "Town of birth, as it was named then").text("a", 250, 148)
    titles = _titles(made, tmp_path / "after.pdf", policy)
    assert (titles["c"], titles["a"]) == ("BOAT", "C. SKIPPER")
    made = FormMaker().say(50, 60, "BOAT").say(290, 100, "CREW").say(50, 700, "Bring this sheet to the harbour with a picture of the boat, before the end of the month of May.").say(50, 130, "Town").text("a", 100, 118, 80).say(50, 160, "Phone").text("b", 100, 148, 440)
    assert _titles(made, tmp_path / "middle.pdf", policy) == {"a": "CREW", "b": "CREW"}
    made = FormMaker().say(50, 60, "BOAT").say(420, 100, "OFFICE").say(50, 130, "Town").text("a", 100, 118, 80).say(420, 130, "File").text("b", 450, 118, 90)
    assert _titles(made, tmp_path / "side.pdf", policy) == {"a": "BOAT", "b": "OFFICE"}
    made = FormMaker().say(50, 60, "BOAT").say(200, 100, "RIGGING").say(50, 130, "Town").text("a", 100, 118, 60)
    assert _titles(made, tmp_path / "close.pdf", policy) == {"a": "RIGGING"}
    made = FormMaker().say(50, 60, "BOAT").say(50, 100, "CONTACTS (besides the owner)").say(50, 130, "Town").text("a", 100, 118, 80)
    assert _titles(made, tmp_path / "note.pdf", policy) == {"a": "CONTACTS (besides the owner)"}
    made = FormMaker().say(50, 60, "BOAT").say(50, 100, "CREW").say(50, 114, "Town").text("a", 90, 102, 100, 16).say(250, 114, "Street").text("b", 290, 98.5, 100, 19)
    assert _titles(made, tmp_path / "low.pdf", policy) == {"a": "CREW", "b": "CREW"}


def test_a_heading_under_another_one_is_given_with_it(tmp_path: Path, policy: PathPolicy) -> None:
    def over(made: FormMaker, name: str = "over") -> list[tuple[str, str]]:
        return [(one["title"], one.get("over", "")) for one in read(made.save(tmp_path / f"{name}.pdf"), policy).values()]

    under = FormMaker().say(50, 60, "Boat", 16).draw(40, 80, 520, 18, grey=0.8).say(50, 93, "THE CREW").say(50, 112, "HARBOUR").say(50, 140, "Town").text("a", 100, 128)
    assert over(under) == [("HARBOUR", "THE CREW")]
    far = FormMaker().say(50, 60, "Boat", 16).draw(40, 80, 520, 18, grey=0.8).say(50, 93, "THE CREW").say(50, 200, "HARBOUR").say(50, 230, "Town").text("a", 100, 218)
    assert over(far) == [("HARBOUR", "")]
    # The number tells, however far the first heading is, on this page or on the one before.
    made = FormMaker().say(50, 60, "Section 2. The skipper", 16).say(50, 90, "2.1 Name", 13).say(50, 120, "First name").text("a", 120, 108)
    made.say(50, 200, "2.2 Harbour", 13).say(50, 230, "Town").text("b", 100, 218).say(50, 300, "3. The boat", 16).say(50, 330, "Colour").text("c", 100, 318)
    made.say(50, 400, "5.1 Its port", 13).say(50, 430, "Town").text("p", 100, 418)
    made.page().say(50, 60, "3.1 Its harbour", 13).say(50, 90, "Town").text("d", 100, 78).say(50, 160, "4.1 Its sails", 13).say(50, 190, "Colour").text("e", 100, 178)
    assert over(made) == [("2.1 Name", "Section 2. The skipper"), ("2.2 Harbour", "Section 2. The skipper"), ("3. The boat", ""), ("5.1 Its port", ""), ("3.1 Its harbour", "3. The boat"), ("4.1 Its sails", "")]


@pytest.mark.parametrize("words", [("Part 4. Builder", "Part 5. Boat", "Mailing address", "Town"), ("Partie 4. Constructeur", "Partie 5. Bateau", "Adresse postale", "Ville")])
@pytest.mark.parametrize("look", ["strips", "sizes", "numbers"])
def test_a_part_is_over_the_headings_that_stand_farther_down_in_it(tmp_path: Path, policy: PathPolicy, words: tuple[str, ...], look: str) -> None:
    part, after, where, town = words
    if look == "sizes":
        part, after = part.split(". ")[1], after.split(". ")[1]

    def heading(made: FormMaker, y: int, text: str, size: int) -> None:
        if look == "strips":
            made.draw(40, y - 13, 520, 18, grey=0.8)
        made.say(50, y, text, 11 if look == "strips" else size if look == "sizes" else 13)

    def within(made: FormMaker) -> dict[str, str | None]:
        return {name: one.get("within") for name, one in read(made.save(tmp_path / "part.pdf"), policy).items()}

    made = FormMaker().say(50, 40, "Boat harbour", 22)
    heading(made, 90, part, 16)
    made.say(50, 120, "First name").text("name", 150, 108)
    for y, name in ((200, "a"), (290, "b")):
        heading(made, y, where, 13)
        made.say(50, y + 30, town).text(name, 150, y + 18)
    heading(made, 400, after, 16)
    made.say(50, 430, "Colour").text("c", 150, 418)
    heading(made, 500, where, 13)
    made.say(50, 530, town).text("d", 150, 518)
    # On the next page, nobody knows whether it goes on.
    heading(made.page(), 60, where, 13)
    made.say(50, 90, town).text("e", 150, 78)
    assert within(made) == {"name": None, "a": part, "b": part, "c": None, "d": after, "e": None}


def test_the_headings_that_one_follows(tmp_path: Path, policy: PathPolicy) -> None:
    def follows(made: FormMaker) -> list[list[tuple[str, bool]]]:
        return [[(one["title"], one["alone"]) for one in found.get("follows", [])] for found in read(made.save(tmp_path / "part.pdf"), policy).values()]

    def strip(made: FormMaker, y: int, text: str) -> FormMaker:
        return made.draw(40, y - 13, 520, 18, grey=0.8).say(50, y, text)

    # In the same letters: nothing is asked under « Builder », and a name under « Skipper ».
    made = strip(FormMaker().say(50, 40, "Boat harbour", 22), 90, "Skipper").say(50, 120, "First name").text("a", 150, 108)
    strip(strip(made, 170, "Builder"), 200, "Mailing address").say(50, 230, "Town").text("b", 150, 218)
    strip(made, 280, "Residence").say(50, 310, "Town").text("c", 150, 298)
    assert follows(made) == [[], [("Builder", True), ("Skipper", False)], [("Mailing address", False), ("Builder", True), ("Skipper", False)]]


@pytest.mark.parametrize("top", ["heading", "larger letters", "letters like the rest", "another part", "two columns"])
def test_a_part_that_goes_on_over_the_page(tmp_path: Path, policy: PathPolicy, top: str) -> None:
    first, second = ("Skipper", "Builder") if top == "larger letters" else ("Part 1. Skipper", "Part 2. Builder")
    made = FormMaker().say(50, 40, "Boat harbour", 22).say(50, 90, first, 15).say(50, 120, "First name").text("a", 150, 108)
    if top == "two columns":
        made.say(330, 90, second, 15).say(330, 120, "First name").text("b", 430, 108, 100)
    else:
        made.say(50, 200, second, 15).say(50, 230, "First name").text("b", 150, 218)
    made.page()
    if top == "another part":
        made.say(50, 50, "Part 3. Boat")
    made.say(50, 90, "Mailing address", {"letters like the rest": 11, "larger letters": 13}.get(top, 15)).say(50, 120, "Town").text("c", 150, 108)
    # In two columns, nobody knows which part is the last.
    goes_on = [] if top in ("another part", "two columns") else [{"title": second, "alone": True}]
    assert read(made.save(tmp_path / "part.pdf"), policy)["c"].get("follows", []) == goes_on


def test_what_is_over_no_other_heading(tmp_path: Path, policy: PathPolicy) -> None:
    def within(made: FormMaker) -> list[str]:
        return [one.get("within", "") for one in read(made.save(tmp_path / "part.pdf"), policy).values()]

    # The name of the form, a heading with a number of its own, and the part of the other column.
    assert within(FormMaker().say(50, 50, "Skipper registration", 22).say(50, 100, "Harbour", 15).say(50, 130, "Town").text("a", 150, 118)) == [""]
    assert within(FormMaker().say(50, 60, "Part 2. Skipper", 15).say(50, 100, "3. Harbour", 15).say(50, 130, "Town").text("a", 150, 118)) == [""]
    sides = FormMaker().say(50, 60, "Part 2. Skipper", 15).say(50, 100, "Name").text("n", 100, 88, 120).say(330, 160, "Harbour", 15).say(330, 190, "Town").text("a", 400, 178, 120)
    assert within(sides) == ["", ""]
    # A strip as wide as the page is over both columns, and over the next page when nothing stands there; a line in small letters is no part.
    wide = FormMaker().draw(40, 47, 520, 18, grey=0.7).say(50, 60, "Part 2. Skipper").draw(320, 147, 240, 18, grey=0.85).say(330, 160, "Harbour").say(330, 175, "Part 7 of the deed").say(330, 205, "Town").text("a", 400, 193, 120)
    wide.draw(320, 227, 240, 18, grey=0.85).say(330, 240, "Winter").say(330, 270, "Town").text("w", 400, 258, 120).page().say(330, 60, "Street").text("b", 400, 48, 120)
    assert within(wide) == ["Part 2. Skipper"] * 3


def test_a_part_goes_on_over_the_page(tmp_path: Path, policy: PathPolicy) -> None:
    first = FormMaker().say(50, 60, "Skipper", 16).say(50, 100, "Name").text("a", 100, 88)
    on = first.page().say(50, 60, "Town").text("b", 100, 48).say(50, 120, "Boat", 16).say(50, 160, "Colour").text("c", 100, 148)
    assert _titles(on, tmp_path / "on.pdf", policy) == {"a": "Skipper", "b": "Skipper", "c": "Boat"}
    both = FormMaker().say(50, 60, "Section 2. The skipper", 16).say(50, 90, "2.1 Address", 13).say(50, 120, "Street").text("a", 100, 108).page().say(50, 60, "Town").text("b", 100, 48)
    assert [one.get("over") for one in read(both.save(tmp_path / "both.pdf"), policy).values()] == ["Section 2. The skipper"] * 2
    # Something is said over it: nobody knows whether the part goes on.
    first = FormMaker().say(50, 60, "Skipper", 16).say(50, 100, "Name").text("a", 100, 88)
    said = first.page().say(50, 60, "Tell us now where we may write to you, so that the harbour can answer in time.").say(50, 120, "Town").text("b", 100, 108)
    assert _titles(said, tmp_path / "said.pdf", policy) == {"a": "Skipper", "b": ""}


def test_a_long_heading_counts_when_it_is_larger_than_the_labels(tmp_path: Path, policy: PathPolicy) -> None:
    long = "The person who looks after the boat while its owner is away for the winter, or for longer"
    for size, title in ((13, long), (10, "Boat")):
        made = FormMaker().say(50, 60, "Boat", 16).say(50, 100, long, size).say(50, 140, "Town").text("a", 100, 128)
        assert _titles(made, tmp_path / f"{size}.pdf", policy) == {"a": title}


def test_a_box_may_be_named_by_one_letter(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker().say(50, 100, "SKIPPER").check("m", 106, 90).say(122, 100, "M.").check("f", 150, 90).say(166, 100, "Mme").say(50, 130, "Town").text("a", 100, 118)
    assert _labels(made, tmp_path / "m.pdf", policy) == ["M", "Mme", "Town"]
    alone = FormMaker().say(50, 100, "Motor").check("m", 86, 90)
    assert _labels(alone, tmp_path / "alone.pdf", policy) == ["Motor"]


def test_two_titles_side_by_side_are_not_one(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker().draw(40, 60, 520, 16, grey=0.7).say(260, 72, "WHO")
    for x, name in ((40, "Tenant"), (300, "Owner (if the same as the tenant, tick here")):
        made.draw(x, 77, 260, 16, grey=0.85).say(x + 6, 89, name)
    made.check("same", 530, 79).say(544, 89, ")")
    for x in (46, 306):
        made.say(x, 112, "Name").text(f"n{x}", x + 80, 100, 140).say(x, 134, "Home harbour").text(f"t{x}", x + 80, 122, 140)
    titles = _titles(made, tmp_path / "sides.pdf", policy)
    assert {name: titles[name] for name in ("n46", "t46", "n306", "t306")} == {"n46": "Tenant", "t46": "Tenant", "n306": "Owner", "t306": "Owner"}


def test_titles_on_two_lines_are_one_only_when_one_is_over_the_other(tmp_path: Path, policy: PathPolicy) -> None:
    over = FormMaker().say(50, 60, "The person who", 16).say(50, 78, "sails the boat", 16).say(50, 110, "Town").text("a", 100, 98, 300)
    assert _titles(over, tmp_path / "over.pdf", policy) == {"a": "The person who sails the boat"}
    apart = FormMaker().say(300, 60, "Season 2026", 16).say(50, 78, "Skipper", 16).say(50, 110, "Town").text("a", 100, 98, 300)
    assert _titles(apart, tmp_path / "apart.pdf", policy) == {"a": "Skipper"}
    tick = FormMaker().draw(40, 47, 520, 18, grey=0.8).say(50, 60, "Boat").draw(40, 97, 520, 18, grey=0.8).check("m", 46, 99).say(62, 110, "Motor (if any)").say(50, 140, "Town").text("a", 100, 128)
    assert _titles(tick, tmp_path / "tick.pdf", policy)["a"] == "Boat"


def test_a_number_in_two_boxes_and_a_blank_to_write_on(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker().say(50, 100, "Phone").say(100, 100, "(").text("area", 106, 88, 30).say(138, 100, ")").text("rest", 146, 88, 90)
    made.say(50, 140, "Town").text("a", 90, 128, 60).say(156, 140, "Buzzer").text("Text9", 200, 128, 60)
    made.say(50, 220, "Home phone:").say(130, 220, "(", 8).text("one", 134, 208, 60)
    made.say(50, 180, "Boat no. ________ Harbour").text("h", 260, 168)
    assert {name: one["label"] for name, one in read(made.save(tmp_path / "two.pdf"), policy).items()} == {"area": "Phone", "rest": "Phone", "a": "Town", "Text9": "Buzzer", "h": "Harbour", "one": "Home phone"}


def test_words_that_are_not_the_label_of_a_field(tmp_path: Path, policy: PathPolicy) -> None:
    strip = FormMaker().draw(40, 80, 120, 40, grey=0.8).say(50, 104, "Harbour").text("Text1", 200, 92).say(50, 160, "Town").text("a", 100, 148)
    assert _labels(strip, tmp_path / "strip.pdf", policy) == ["", "Town"]
    near = FormMaker().draw(40, 80, 156, 40, grey=0.8).say(50, 104, "Harbour").text("Text1", 200, 92)
    assert _labels(near, tmp_path / "near.pdf", policy) == ["Harbour"]
    # « Sex: ☐ » asks for its own box, and is over the next field by chance.
    other = FormMaker().say(60, 100, "Motor").check("m", 96, 90).text("Text2", 60, 118, 90).text("Text3", 60, 140, 90)
    assert _labels(other, tmp_path / "other.pdf", policy)[1:] == ["", ""]
    code = FormMaker().say(50, 104, "Town").text("a", 100, 92).text("b", 400, 700, tip="BarCode 1")
    assert _labels(code, tmp_path / "code.pdf", policy) == ["Town", ""]


def test_an_answer_that_is_printed_in_a_table_is_no_label(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker()
    for row in range(3):
        for column in range(3):
            made.draw(50 + 160 * column, 100 + 30 * row, 160, 30)
    made.say(54, 118, "From").say(214, 118, "today").text("r0", 374, 104, 150, 22)
    made.text("x0", 100, 104, 100, 22)
    for row in (1, 2):
        for column in range(3):
            made.text(f"c{row}{column}", 54 + 160 * column, 104 + 30 * row, 150, 22)
    fields = read(made.save(tmp_path / "table.pdf"), policy)
    assert fields["r0"]["label"] != "today"


def _list(headings: list[list[str]], rows: int, printed: dict[tuple[int, int], str]) -> FormMaker:
    """A list of three columns: its headings, of one line or more, and its rows, of which some cells are printed."""
    made = FormMaker()
    for column, lines in enumerate(headings):
        for at, line in enumerate(lines):
            made.say(54 + 150 * column, 112 + 12 * at, line)
        for row in range(rows):
            top = 144 + 26 * row
            if (row, column) in printed:
                made.say(54 + 150 * column, top + 17, printed[row, column])
            else:
                made.text(f"c{row}{column}", 52 + 150 * column, top + 2, 146, 22)
    return made


def test_the_heading_of_a_column_may_take_several_lines(tmp_path: Path, policy: PathPolicy) -> None:
    long = ["Relationship to", "the first home", "Tutor 1"]
    fields = read(_list([["Skater"], long, ["Name and age of", "the coach"]], 3, {}).save(tmp_path / "long.pdf"), policy)
    assert [fields[f"c{row}1"]["label"] for row in range(3)] == [" ".join(long)] * 3
    assert fields["c02"]["label"] == "Name and age of the coach"
    # « Pay to: » has a field of its own, and « Town » says all by itself.
    for lines in [["Pay to:", "Town"], ["Harbour", "Town"], ["To", "Town"], ["Write here all that you want us to say to", "Town"], ["Where to", "tie", "Year"], ["Tell us who goes to", "The boat house", "Name of the boat"]]:
        made = FormMaker().text("a", 50, 128)
        for at, line in enumerate(lines[::-1]):
            made.say(50, 124 - 12 * at, line)
        assert _labels(made, tmp_path / "two.pdf", policy) == [lines[-1]]
    ends = FormMaker().say(50, 88, "Town or village of the").say(50, 100, "Second harbour").text("a", 50, 104)
    assert _labels(ends, tmp_path / "ends.pdf", policy) == ["Town or village of the Second harbour"]


def test_what_is_printed_in_a_row_is_about_that_row(tmp_path: Path, policy: PathPolicy) -> None:
    headings = [["Name"], ["Phone"], ["Tie to the child"]]
    fields = read(_list(headings, 5, {(0, 2): "Mother", (1, 2): "Father"}).save(tmp_path / "rows.pdf"), policy)
    assert [fields[f"c{row}2"]["label"] for row in range(2, 5)] == ["Tie to the child"] * 3
    assert [(fields[f"c{row}1"].get("near") or [""])[0] for row in range(5)] == ["Mother", "Father", "", "", ""]
    # One row is printed, and the next ones are not.
    fields = read(_list(headings, 3, {(0, 2): "Mother"}).save(tmp_path / "one.pdf"), policy)
    assert "Mother" not in [fields[f"c{row}2"]["label"] for row in (1, 2)]
    # A label over its field, though the column beside it has a field on the same line.
    made = FormMaker()
    for at, name in enumerate(["Town", "Street", "Buzzer"]):
        made.say(54, 112 + 36 * at, name).text(f"Text{at}", 50, 118 + 36 * at, 200, 14)
        made.text(f"Text{at}1", 300, 102 + 36 * at, 100, 14).text(f"Text{at}2", 300, 118 + 36 * at, 100, 14)
    fields = read(made.save(tmp_path / "beside.pdf"), policy)
    assert [fields[f"Text{at}"]["label"] for at in range(3)] == ["Town", "Street", "Buzzer"]
    # « ☐ Mother », in a row: a box to tick, and not what the form says.
    made = _list(headings, 4, {(0, 2): "", (1, 2): ""}).check("m", 352, 150).say(365, 161, "Mother").check("f", 352, 176).say(365, 187, "Father")
    fields = read(made.save(tmp_path / "ticks.pdf"), policy)
    assert [fields[f"c{row}1"].get("near") for row in range(4)] == [fields["c31"].get("near")] * 4


@pytest.mark.parametrize("lines", [["Relationship to", "Primary Home", "Parent/", "Guardian 1"], ["Relationship to the First", "Home Parent/", "Guardian 1"], ["Lien", "avec le", "parent/ tuteur 1"]])
@pytest.mark.parametrize("rows", [1, 3])
def test_a_relationship_is_asked_whole_in_every_row(tmp_path: Path, policy: PathPolicy, lines: list[str], rows: int) -> None:
    made = FormMaker()
    for at, line in enumerate(lines):
        made.say(204, 100 + 11 * at, line, 9)
    for row in range(rows):
        made.text(f"n{row}", 50, 140 + 24 * row, 146, 20).text(f"r{row}", 200, 140 + 24 * row, 120, 20)
    fields = read(made.save(tmp_path / "tie.pdf"), policy)
    assert [fields[f"r{row}"]["label"] for row in range(rows)] == [" ".join(lines)] * rows


def _callers(persons: list[str], rows: int, *, asks: bool = False, indent: int = 4, pitch: int = 26, narrower: int = 0) -> FormMaker:
    """People to call, of whom the first ones are printed. What is asked stands over the columns, or before each box."""
    made = FormMaker()
    for x, name in ((54, "Full name"), (254, "Phone"), (404, "Tie to the child")):
        if not asks:
            made.say(x, 112, name)
    for row in range(rows):
        top, less = 120 + pitch * row, narrower * (row >= len(persons))
        if row < len(persons):
            made.say(50 + indent, top + 14, persons[row])
        else:
            made.text(f"n{row}", 50 + less, top, 190 - less, 20)
        if asks:
            made.say(300, top + 14, "Tie to the child")
        else:
            made.text(f"p{row}", 250 + less, top, 140 - less, 20)
        made.text(f"t{row}", 400 + less, top, 140 - less, 20)
    return made


@pytest.mark.parametrize("more", [{}, {"indent": 60}, {"narrower": 5}, {"pitch": 36}, {"asks": True}, {"asks": True, "pitch": 44}])
@pytest.mark.parametrize("persons", [["Father", "Mother"], ["1. Père", "2. Mère"], ["Parent / guardian"]])
def test_a_person_printed_in_a_list_names_the_row_and_not_the_next_one(tmp_path: Path, policy: PathPolicy, persons: list[str], more: dict) -> None:
    fields = read(_callers(persons, 4, **more).save(tmp_path / "callers.pdf"), policy)
    for row in range(4):
        near = (fields[f"t{row}"].get("near") or [""])[0]
        if row < len(persons):
            assert near == persons[row]
            assert fields.get(f"p{row}", {"label": "Phone"})["label"] == "Phone"
        else:
            assert near not in persons and fields[f"n{row}"]["label"] not in persons
        assert fields[f"t{row}"]["label"] == "Tie to the child"


def test_other_words_printed_in_a_table_are_read_as_before(tmp_path: Path, policy: PathPolicy) -> None:
    # In a table of amounts, « Rent » says what its own box asks.
    made = _list([["Expense"], ["Amount"], ["Paid to"]], 4, {(0, 0): "Rent", (1, 0): "Food"})
    for row in range(5):
        for column in range(3):
            made.draw(50 + 150 * column, 116 + 26 * row, 150, 26)
    fields = read(made.save(tmp_path / "amounts.pdf"), policy)
    assert [fields[f"c{row}1"]["label"] for row in (0, 1)] == ["Rent", "Food"]
    for more in ({"indent": 60}, {"narrower": 5}):
        fields = read(_callers(["Harbour"], 4, **more).save(tmp_path / "other.pdf"), policy)
        assert (fields["t0"].get("near") or [""])[0] != "Harbour"
    # « Harbour » over its box, and the same question beside both.
    assert read(_callers(["Harbour"], 4, asks=True, pitch=44).save(tmp_path / "over.pdf"), policy)["n1"]["label"] == "Harbour"


def test_a_person_printed_before_the_boxes_of_a_row_is_who_they_are_about(tmp_path: Path, policy: PathPolicy) -> None:
    def rows(names: list[str], headings: list[str], tick: bool = False) -> dict[str, dict]:
        made = FormMaker()
        for column, name in enumerate(headings):
            made.say(184 + 130 * column, 112, name)
        for row, name in enumerate(names):
            top = 120 + 26 * row
            made.say(70, top + 14, name).text(f"a{row}", 180, top, 120, 20).text(f"b{row}", 310, top, 120, 20)
            if tick:
                made.check(f"c{row}", 54, top + 4)
        return read(made.save(tmp_path / "persons.pdf"), policy)

    fields = rows(["Father", "Mother"], ["Phone", "Email"])
    assert [(fields[f"{column}{row}"]["label"], fields[f"{column}{row}"]["near"][0]) for row in (0, 1) for column in "ab"] == [("Phone", "Father"), ("Email", "Father"), ("Phone", "Mother"), ("Email", "Mother")]
    # Nothing over the boxes: the first one asks for the name.
    assert [rows(["Father", "Mother"], [])[f"a{row}"]["label"] for row in (0, 1)] == ["Father", "Mother"]
    # What is not a person names its line, and so does a box to tick.
    fields = rows(["Harbour", "Lighthouse"], ["Phone", "Email"])
    assert "Harbour" not in (fields["b0"].get("near") or [])
    for names, tick in ((["Father", "Mother"], True), (["parent, or", "guardian"], False)):
        fields = rows(names, ["Phone", "Email"], tick)
        assert all((fields[f"b{row}"].get("near") or [""])[0] != names[row] for row in (0, 1))
    # Two persons on one line, or a box as high as two rows: of neither.
    made = FormMaker()
    for row in range(2):
        top = 120 + 26 * row
        made.say(50, top + 14, "Father").text(f"a{row}", 100, top, 100, 20).say(220, top + 14, "Mother").text(f"b{row}", 270, top, 100, 20)
        made.say(50, top + 114, ["Father", "Mother"][row]).text(f"c{row}", 100, top + 100, 100, 20)
    fields = read(made.text("tall", 270, 220, 100, 46).save(tmp_path / "two.pdf"), policy)
    assert all((fields[name].get("near") or [""])[0] not in ("Father", "Mother") for name in ("b0", "b1", "tall"))
    # Printed between two boxes, it is no name of the row.
    made = FormMaker()
    for row, name in enumerate(["Father", "Mother"]):
        top = 120 + 26 * row
        made.text(f"a{row}", 50, top, 100, 20).say(170, top + 14, name).text(f"b{row}", 220, top, 120, 20).text(f"c{row}", 350, top, 120, 20)
    assert (read(made.save(tmp_path / "between.pdf"), policy)["a0"].get("near") or [""])[0] != "Father"


def test_a_person_over_a_box_is_its_label(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker()
    for at, name in enumerate(["Mother", "Father"]):
        top = 116 + 40 * at
        made.say(52, top, name).text(f"n{at}", 50, top + 4, 200, 14)
        made.say(290, top - 1, "Home").text(f"h{at}", 350, top - 13, 120, 14).say(290, top + 16, "Cell").text(f"c{at}", 350, top + 4, 120, 14)
    fields = read(made.save(tmp_path / "over.pdf"), policy)
    assert [fields[f"n{at}"]["label"] for at in (0, 1)] == ["Mother", "Father"]


def test_the_second_row_of_a_list_is_not_named_by_what_comes_after_it(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker().say(50, 100, "Nicknames").text("a", 50, 104).text("b", 50, 126).say(50, 156, "Berth of the boat").text("c", 50, 160)
    labels = {key: one["label"] for key, one in read(made.save(tmp_path / "second.pdf"), policy).items()}
    assert labels["b"] != "Berth of the boat" and labels["c"] == "Berth of the boat"


def test_a_part_and_its_name_on_the_same_line_are_one_heading(tmp_path: Path, policy: PathPolicy) -> None:
    def titled(name: str, apart: int = 40) -> str:
        made = FormMaker().say(50, 80, "Part I", 14).say(90 + apart, 80, name, 14).say(50, 120, "Town").text("a", 50, 124)
        return _titles(made, tmp_path / "part.pdf", policy)["a"]

    assert titled("Where the boat is kept") == "Part I. Where the boat is kept"
    assert titled("(see the other side).") == "Part I"
    assert titled("and what comes after") == "Part I"


VALUES = {"Text1": "Zoé Côté-Œuvrard", "Text2": "J8X1A1", "Text3": "418 555-0123", "Text5": "First line\nSecond line", "Check Box6": "on", "Group7": "No", "Dropdown8": "Ontario"}


@pytest.mark.parametrize("rotation", [0, 90])
def test_what_is_written_is_kept_drawn_and_read_by_others(tmp_path: Path, policy: PathPolicy, rotation: int) -> None:
    source = card(rotation).save(tmp_path / "card.pdf")
    before = source.read_bytes()
    target = tmp_path / "filled.pdf"
    assert pdf_form_write(target, source, VALUES, policy=policy) == {"undrawn": []}
    assert source.read_bytes() == before
    fields = read(target, policy)
    assert {name: fields[name]["value"] for name in VALUES} == VALUES
    assert (fields["Text4"]["value"], fields["Text9"]["value"]) == ("", "A-204")
    others = kept(target)
    assert (others["Text1"], others["Check Box6"], others["Group7"], others["Dropdown8"]) == ("Zoé Côté-Œuvrard", "/Yes", "/1", "ON")
    text = extract_document(target, policy=policy, lang="eng")["plainText"]
    assert "Zoé Côté-Œuvrard" in text and "Second line" in text
    # Each value stands in its own box: there is ink there now, and none was before.
    for name in VALUES:
        assert _ink(target, fields[name]["box"]) > _ink(source, fields[name]["box"]), name


def _ink(path: Path, box: list[float]) -> int:
    with open_pdf(path) as document:
        image = document[0].render(scale=2, grayscale=True, may_draw_forms=True).to_pil()
    left, top, width, height = box
    part = image.crop(tuple(round(v) for v in (left * image.width, top * image.height, (left + width) * image.width, (top + height) * image.height)))
    return sum(part.histogram()[:128])


def test_a_filled_form_can_be_changed_and_emptied(tmp_path: Path, policy: PathPolicy) -> None:
    first, second = tmp_path / "first.pdf", tmp_path / "second.pdf"
    pdf_form_write(first, card().save(tmp_path / "card.pdf"), VALUES, policy=policy)
    changes = {"Text1": "Nadia Fortin", "Text3": "", "Check Box6": "", "Group7": "Yes", "Dropdown8": "Quebec"}
    pdf_form_write(second, first, changes, policy=policy)
    fields = read(second, policy)
    assert {name: fields[name]["value"] for name in VALUES} == {**VALUES, **changes}
    pdf_form_write(tmp_path / "again.pdf", first, VALUES, policy=policy)
    assert {name: one["value"] for name, one in read(tmp_path / "again.pdf", policy).items() if name in VALUES} == VALUES


def test_curly_signs_are_typed_as_a_keyboard_does_and_undrawn_letters_are_told(tmp_path: Path, policy: PathPolicy) -> None:
    source = FormMaker().say(50, 100, "Remarks").text("a", 50, 104).say(50, 150, "Name").text("b", 50, 154, value="Nguyễn", drawn="Nguyn").save(tmp_path / "form.pdf")
    out = pdf_form_write(tmp_path / "out.pdf", source, {"a": "L’été – « bien » … “oui”", "b": "Nguyễn"}, policy=policy)
    assert out == {"undrawn": ["Name"]}
    assert kept(tmp_path / "out.pdf") == {"a": "L'été - « bien » ... \"oui\"", "b": "Nguyễn"}


def test_line_breaks_count_where_a_field_has_several_lines(tmp_path: Path, policy: PathPolicy) -> None:
    source = FormMaker().text("a", 50, 104, 200, 60, flags=SEVERAL_LINES, value="One Two").text("b", 50, 204, value="One Two").save(tmp_path / "form.pdf")
    pdf_form_write(tmp_path / "out.pdf", source, {"a": "One\nTwo", "b": "One\nTwo  three"}, policy=policy)
    assert {name: one["value"] for name, one in read(tmp_path / "out.pdf", policy).items()} == {"a": "One\nTwo", "b": "One Two  three"}


def test_signs_that_would_be_drawn_wrong_are_typed_as_a_keyboard_does(tmp_path: Path, policy: PathPolicy) -> None:
    source = FormMaker().text("a", 50, 104, 300, 60, flags=SEVERAL_LINES).save(tmp_path / "form.pdf")
    out = pdf_form_write(tmp_path / "out.pdf", source, {"a": "\u2022 10\u202f000\u00a0$\tco\u2011op\nCafe\u0301\u200b"}, policy=policy)
    assert (kept(tmp_path / "out.pdf")["a"], out) == ("- 10 000 $ co-op\r\nCafé", {"undrawn": []})


def test_an_answer_cut_on_paper_is_told_and_one_that_fits_is_not(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker().say(50, 100, "Remarks").say(54, 115, "in a few words").text("a", 50, 104, 200, 40, flags=SEVERAL_LINES, size=11)
    source = made.say(50, 200, "Name").text("b", 50, 204, 100, size=11, value="Zoé Roy", drawn="Zoé Roy").save(tmp_path / "form.pdf")
    made = FormMaker().say(50, 100, "Code").say(130, 116, "abcdef").text("c", 50, 104, 70, size=11).say(50, 200, "Secret").text("d", 50, 204, flags=PASSWORD)
    other = made.say(50, 300, "Notes").say(52, 316, "abcdef").text("e", 50, 304, 60, size=11).save(tmp_path / "other.pdf")
    assert pdf_form_write(tmp_path / "out.pdf", other, {"c": "Anticonstitutionnellement", "d": "abc", "e": "mmmmm abcdef"}, policy=policy) == {"undrawn": ["Code", "Notes"]}
    for values, cut in [
        ({"a": "We come back on Monday. " * 12}, ["Remarks"]),
        ({"a": "one\ntwo\nthree\nfour\nfive"}, ["Remarks"]),
        ({"b": "Maximilienne de la Durantaye"}, ["Name"]),
        ({"a": "in a few words", "b": "Ana Diaz-Roy"}, []),
        ({"a": "one well-\nknown well-" + "known" * 5}, []),
        ({"b": ""}, []),
    ]:
        assert pdf_form_write(tmp_path / "out.pdf", source, values, policy=policy) == {"undrawn": cut}, values


def test_a_list_is_emptied_and_answered_again(tmp_path: Path, policy: PathPolicy) -> None:
    pdf_form_write(tmp_path / "one.pdf", card().save(tmp_path / "card.pdf"), {"Dropdown8": "Ontario"}, policy=policy)
    pdf_form_write(tmp_path / "two.pdf", tmp_path / "one.pdf", {"Dropdown8": "", "Text1": "Nadia"}, policy=policy)
    fields = read(tmp_path / "two.pdf", policy)
    assert (fields["Dropdown8"]["value"], fields["Text1"]["value"], kept(tmp_path / "two.pdf")["Dropdown8"]) == ("", "Nadia", "")
    assert _ink(tmp_path / "two.pdf", fields["Dropdown8"]["box"]) == _ink(tmp_path / "card.pdf", fields["Dropdown8"]["box"])
    pdf_form_write(tmp_path / "three.pdf", tmp_path / "two.pdf", {"Dropdown8": "Quebec"}, policy=policy)
    assert kept(tmp_path / "three.pdf")["Dropdown8"] == "QC"


def test_a_length_said_by_the_group_of_a_field_is_known(tmp_path: Path, policy: PathPolicy) -> None:
    source = FormMaker().grouped("a", 50, 104, 8).grouped("b", 50, 154, 400).text("c", 50, 204, most=5).save(tmp_path / "form.pdf")
    assert [one.get("most") for one in read(source, policy).values()] == [8, None, 5]
    pdf_form_write(tmp_path / "out.pdf", source, {"a": "2026/12/"}, policy=policy)
    assert [one["value"] for one in read(tmp_path / "out.pdf", policy).values()] == ["2026/12/", "", ""]


@pytest.mark.parametrize("password", ["", "owner"])
def test_the_second_copy_that_adobe_adds_does_not_hide_the_answers(tmp_path: Path, policy: PathPolicy, password: str) -> None:
    made = card().adobe()
    source = made.save(tmp_path / "tax.pdf", password, UserAccessPermissions.PRINT | UserAccessPermissions.FILL_FORM_FIELDS)
    root = PdfReader(source).trailer["/Root"]
    assert "/XFA" in root["/AcroForm"] and "/Perms" in root
    pdf_form_write(tmp_path / "out.pdf", source, VALUES, policy=policy)
    assert {name: one["value"] for name, one in read(tmp_path / "out.pdf", policy).items() if name in VALUES} == VALUES
    again = PdfReader(tmp_path / "out.pdf")
    assert "/XFA" not in again.trailer["/Root"]["/AcroForm"] and "/Perms" not in again.trailer["/Root"]
    assert again.is_encrypted == bool(password) and kept(tmp_path / "out.pdf")["Text1"] == VALUES["Text1"]
    # Nor can it be read in the raw file: it held the answers from before.
    parts = [stream for stream in map(again.get_object, range(1, len(again.xref[0]) + 1)) if hasattr(stream, "get_data")]
    assert b"<xdp>" in source_streams(source) and not [one for one in parts if b"<xdp>" in one.get_data() or b"<template/>" in one.get_data()]


def source_streams(path: Path) -> bytes:
    reader = PdfReader(path)
    return b" ".join(one.get_data() for one in map(reader.get_object, range(1, len(reader.xref[0]) + 1)) if hasattr(one, "get_data"))


def test_a_label_can_stand_far_from_its_field(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker()
    for i, label in enumerate(["Family name:", "Street and number:", "Town:"]):
        made.say(50, 100 + 30 * i, label).text(f"f{i}", 220, 88 + 30 * i)
    made.say(50, 220, "Send me the newsletter").check("news", 215, 210)
    made.say(50, 300, "Work").say(300, 282, "Cell").text("cell", 300, 288).text("last", 520, 288, 60)
    fields = read(made.save(tmp_path / "far.pdf"), policy)
    assert [one["label"] for one in fields.values()] == ["Family name", "Street and number", "Town", "Send me the newsletter", "Cell", "last"]


def test_the_reader_of_documents_gives_the_form_with_the_pages(tmp_path: Path, policy: PathPolicy, monkeypatch: pytest.MonkeyPatch) -> None:
    from types import SimpleNamespace

    from cocoon_adapters import cli

    path = str(card().save(tmp_path / "card.pdf"))
    ask = cli._build_handlers(SimpleNamespace(policy=policy, tessdata_dir=None))["docs_extract_and_ocr"]  # type: ignore[arg-type]
    assert "form" not in ask({"path": path})
    assert len(ask({"path": path, "form": True})["form"]["fields"]) == 10

    def broken(*_args: object, **_more: object) -> None:
        raise RuntimeError("no")

    monkeypatch.setattr(cli, "pdf_form_read", broken)
    out = ask({"path": path, "form": True})
    assert out["form"] == {"fields": [], "why": "unread"} and "Library card" in out["plainText"]


def test_what_cannot_be_written_is_refused_by_name(tmp_path: Path, policy: PathPolicy) -> None:
    source = card().save(tmp_path / "card.pdf")
    for name, value, said in [("Text9", "B", "Card number » cannot"), ("Signature10", "Nadia", "Signature » cannot"), ("Dropdown8", "Alberta", "Alberta"), ("Text2", "J8X 1A1 and more", "Postal code"), ("nothing", "x", "nothing"), ("nowhere", "x", "nowhere")]:
        with pytest.raises(PdfFormError, match=said):
            pdf_form_write(tmp_path / "out.pdf", source, {name: value}, policy=policy)


def test_forms_that_cannot_be_filled_without_harm_say_why(tmp_path: Path, policy: PathPolicy) -> None:
    signed = FormMaker().say(50, 100, "Name").text("a", 50, 104).signature("s", 50, 200, signed=True).save(tmp_path / "signed.pdf")
    adobe = FormMaker().text("a", 50, 104).adobe(whole=True)
    closed = card().save(tmp_path / "closed.pdf", "owner", UserAccessPermissions.PRINT)
    fillable = card().save(tmp_path / "fillable.pdf", "owner", UserAccessPermissions.PRINT | UserAccessPermissions.FILL_FORM_FIELDS)
    plain = PdfMaker().page(stacked(["No form here"])).save(tmp_path / "plain.pdf")
    whys = [pdf_form_read(path, policy=policy)["why"] for path in (signed, adobe.save(tmp_path / "adobe.pdf"), closed, fillable, plain)]
    assert whys == ["signed", "adobe", "protected", None, None]
    assert pdf_form_read(plain, policy=policy)["fields"] == []
    for path in (signed, closed, plain):
        with pytest.raises(PdfFormError):
            pdf_form_write(tmp_path / "out.pdf", path, {"a": "x"}, policy=policy)


def test_fields_on_two_pages_and_one_field_shown_twice(tmp_path: Path, policy: PathPolicy) -> None:
    made = FormMaker().say(50, 100, "Name").text("a", 50, 104).page().say(50, 100, "Town").text("b", 50, 104)
    source = made.save(tmp_path / "two.pdf")
    fields = read(source, policy)
    assert [(one["page"], one["label"]) for one in fields.values()] == [(1, "Name"), (2, "Town")]
    pdf_form_write(tmp_path / "out.pdf", source, {"a": "Nadia", "b": "Lévis"}, policy=policy)
    assert [one["value"] for one in read(tmp_path / "out.pdf", policy).values()] == ["Nadia", "Lévis"]
