"""Comprehensive round-trip, OOXML structural validity, and visual-rendering tests.

Covers all everyday document formats supported by Cocoon:
1. Word (.docx): CLI word_create -> OOXML ZIP + Pillow PNG + python-docx cross-read
   -> word_edit (tracked w:ins/w:del) -> word_compare redline -> zero XML corruption.
2. Excel (.xlsx): excel_create_or_edit (styled headers, number formats, bar/line/pie charts,
   declared formulas + XIRR + unsupported formulas) -> OOXML ZIP chart parts -> 479-function
   excel_mcp evaluation -> openpyxl cross-read -> recoverable edit + restore.
3. PowerPoint (.pptx): template-based pptx_create_or_edit (title, bullets, PNG picture,
   table, editable bar + pie charts) -> OOXML ZIP chart/embedding/media parts ->
   replace_data (chartIndex: 0) -> python-pptx cross-read -> recoverable restore.
4. PDF & EN/FR OCR visual round-trip: 2-page bilingual PyMuPDF PDF -> 200 DPI PNG visual
   render + Pillow non-blank geometry check -> 2-page scanned PDF -> offline Tesseract OCR
   (eng+fra with bundled tessdata) via docs_extract_and_ocr -> >90% EN & FR recall + exact
   page/line citations.
"""

from __future__ import annotations

import datetime as dt
import io
import json
import subprocess
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

import docx
import fitz
import openpyxl
import pytest
from openpyxl.chart import BarChart, LineChart, PieChart
from PIL import Image, ImageDraw, ImageOps
from pptx import Presentation

from cocoon_adapters.docs_ocr import extract_document
from cocoon_adapters.excel_adapter import excel_create_or_edit, excel_evaluate_formulas
from cocoon_adapters.pptx_adapter import pptx_create_or_edit, pptx_read
from cocoon_policy import PathPolicy, RecoverableFileStore, StaleFileError

REPO_ROOT = Path(__file__).resolve().parent.parent
DOCX_MCP_SERVER = REPO_ROOT / "packages" / "adapters" / "docx" / "dist" / "mcpServer.js"
BUNDLED_TESSDATA = REPO_ROOT / "packages" / "desktop" / "assets" / "tessdata"


def _assert_ooxml_zip_well_formed(archive_path: Path) -> list[str]:
    """Verify ZIP integrity and parse every .xml / .rels member cleanly with ElementTree."""
    with zipfile.ZipFile(archive_path, "r") as zf:
        bad_member = zf.testzip()
        assert bad_member is None, f"Corrupted ZIP member in {archive_path.name}: {bad_member}"
        names = zf.namelist()
        xml_count = 0
        for name in names:
            if name.endswith((".xml", ".rels")):
                ET.fromstring(zf.read(name))
                xml_count += 1
        assert xml_count >= 3, f"Expected >=3 XML/rels parts in {archive_path.name}, found {xml_count}"
        return names


def _make_sample_png(path: Path, width: int = 160, height: int = 96) -> Path:
    img = Image.new("RGB", (width, height), color=(27, 54, 93))
    draw = ImageDraw.Draw(img)
    draw.rectangle([10, 10, width - 11, height - 11], outline=(240, 244, 248), width=4)
    draw.rectangle([28, height // 2, 56, height - 18], fill=(72, 187, 120))
    draw.rectangle([70, height // 3, 98, height - 18], fill=(66, 153, 225))
    draw.rectangle([112, height // 4, 140, height - 18], fill=(237, 137, 54))
    img.save(path, format="PNG")
    return path


def _run_docx_cli(action: str, approved_root: Path, payload: dict[str, Any]) -> dict[str, Any]:
    proc = subprocess.run(
        [
            "node",
            str(DOCX_MCP_SERVER),
            "--cli",
            action,
            "--roots",
            str(approved_root),
            "--input",
            json.dumps(payload),
        ],
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert proc.returncode == 0, f"word CLI {action} failed:\nSTDOUT: {proc.stdout}\nSTDERR: {proc.stderr}"
    parsed = json.loads(proc.stdout.strip())
    assert parsed.get("ok") is True, f"word CLI {action} returned error: {parsed}"
    return parsed["result"]


def _setup_office_env(tmp_path: Path) -> tuple[Path, PathPolicy, RecoverableFileStore]:
    approved = tmp_path / "approved"
    approved.mkdir()
    policy = PathPolicy()
    policy.grant(approved, read_only=False)
    store = RecoverableFileStore(policy, state_dir=tmp_path / "state")
    return approved, policy, store


def test_word_docx_roundtrip_ooxml_tracked_edit_and_compare(tmp_path: Path) -> None:
    approved = tmp_path / "approved"
    approved.mkdir()
    png_path = _make_sample_png(approved / "trend_chart.png", width=160, height=96)
    report_path = approved / "quarterly_report.docx"

    # 1. Create a rich report via Node CLI word_create
    created = _run_docx_cli(
        "word_create",
        approved,
        {
            "targetPath": str(report_path),
            "spec": {
                "title": "Q4 Operations Report",
                "author": "Cocoon Local",
                "subject": "Quarterly Review",
                "blocks": [
                    {"kind": "heading", "level": 1, "text": "Executive Summary"},
                    {
                        "kind": "paragraph",
                        "runs": [
                            {"text": "Revenue increased by "},
                            {"text": "18.5%", "bold": True},
                            {"text": " with "},
                            {"text": "zero cloud telemetry", "italic": True},
                            {"text": "."},
                        ],
                    },
                    {"kind": "heading", "level": 2, "text": "Key Highlights"},
                    {
                        "kind": "list",
                        "style": "bullet",
                        "items": ["Offline inference active", "Recoverable edits enabled"],
                    },
                    {"kind": "heading", "level": 3, "text": "Next Steps"},
                    {
                        "kind": "list",
                        "style": "numbered",
                        "items": ["Review municipal figures", "Approve Q1 budget"],
                    },
                    {
                        "kind": "table",
                        "headers": ["Region", "Units", "Revenue"],
                        "rows": [
                            ["North America", "1,200", "$240,000"],
                            ["Europe", "950", "$190,000"],
                        ],
                    },
                    {
                        "kind": "image",
                        "imagePath": str(png_path),
                        "altText": "Quarterly revenue chart",
                        "caption": "Figure 1: Quarterly revenue chart",
                        "widthInches": 2.5,
                    },
                ],
            },
        },
    )
    assert len(created["receipt"]["newSha256"]) == 64
    assert created["mediaFiles"] == ["word/media/image1.png"]

    # 2. Verify OOXML ZIP internals + valid PNG dimensions via Pillow
    names = _assert_ooxml_zip_well_formed(report_path)
    for required in (
        "[Content_Types].xml",
        "word/document.xml",
        "word/_rels/document.xml.rels",
        "word/media/image1.png",
    ):
        assert required in names, f"Missing required OOXML part: {required}"

    with zipfile.ZipFile(report_path, "r") as zf:
        ct_xml = zf.read("[Content_Types].xml").decode("utf-8")
        rels_xml = zf.read("word/_rels/document.xml.rels").decode("utf-8")
        doc_xml = zf.read("word/document.xml").decode("utf-8")
        media_bytes = zf.read("word/media/image1.png")

    assert 'Extension="png"' in ct_xml and "image/png" in ct_xml
    assert "relationships/image" in rels_xml and "media/image1.png" in rels_xml
    assert "<w:b" in doc_xml and "<w:i" in doc_xml
    assert "<w:tbl" in doc_xml and "w:drawing" in doc_xml and "a:blip" in doc_xml
    assert "<w:numPr" in doc_xml

    with Image.open(io.BytesIO(media_bytes)) as embedded_img:
        assert embedded_img.format == "PNG"
        assert embedded_img.size == (160, 96)

    # 3. Cross-read with python-docx confirming headings, formatting, lists, and table survived
    py_doc = docx.Document(str(report_path))
    non_empty_paras = [(p.style.name if p.style else "", p.text) for p in py_doc.paragraphs if p.text.strip()]
    para_texts = [text for _, text in non_empty_paras]
    assert "Executive Summary" in para_texts
    assert "Key Highlights" in para_texts
    assert "Next Steps" in para_texts
    assert any(style.lower().startswith("heading 1") and text == "Executive Summary" for style, text in non_empty_paras)
    assert any(style.lower().startswith("heading 2") and text == "Key Highlights" for style, text in non_empty_paras)
    assert any(style.lower().startswith("heading 3") and text == "Next Steps" for style, text in non_empty_paras)
    assert "Offline inference active" in para_texts
    assert "Approve Q1 budget" in para_texts
    assert "Figure 1: Quarterly revenue chart" in para_texts

    has_bold_run = any(r.bold and "18.5%" in r.text for p in py_doc.paragraphs for r in p.runs)
    has_italic_run = any(r.italic and "zero cloud telemetry" in r.text for p in py_doc.paragraphs for r in p.runs)
    assert has_bold_run, "Expected bold run '18.5%' in python-docx cross-read"
    assert has_italic_run, "Expected italic run 'zero cloud telemetry' in python-docx cross-read"

    assert len(py_doc.tables) == 1
    table_rows = [[cell.text.strip() for cell in row.cells] for row in py_doc.tables[0].rows]
    assert table_rows == [
        ["Region", "Units", "Revenue"],
        ["North America", "1,200", "$240,000"],
        ["Europe", "950", "$190,000"],
    ]

    # 4. Tracked-changes edit via word_edit (w:ins / w:del)
    before_edit = _run_docx_cli("word_read", approved, {"path": str(report_path)})
    edit_res = _run_docx_cli(
        "word_edit",
        approved,
        {
            "targetPath": str(report_path),
            "edits": [
                {"kind": "replace_text", "findText": "18.5%", "replaceText": "21.0%"},
                {
                    "kind": "insert_paragraph",
                    "anchorText": "21.0%",
                    "position": "after",
                    "text": "Audit trail stored locally with recoverable backup.",
                },
            ],
            "options": {
                "expectedSha256": before_edit["sha256"],
                "mode": "tracked",
                "author": "Cocoon Reviewer",
            },
        },
    )
    assert edit_res["mode"] == "tracked"
    assert edit_res["appliedEdits"] == 2
    assert edit_res["receipt"]["backupPath"] is not None

    _assert_ooxml_zip_well_formed(report_path)
    with zipfile.ZipFile(report_path, "r") as zf:
        tracked_xml = zf.read("word/document.xml").decode("utf-8")
    assert "<w:del " in tracked_xml and 'w:author="Cocoon Reviewer"' in tracked_xml
    assert "<w:ins " in tracked_xml and "21.0%" in tracked_xml

    after_edit = _run_docx_cli("word_read", approved, {"path": str(report_path)})
    assert len(after_edit["trackedChanges"]) >= 2
    # Confirm python-docx opens tracked-changes document cleanly without corruption
    reopened = docx.Document(str(report_path))
    assert len(reopened.tables) == 1

    # 5. word_compare redline output between baseline & revised versions
    baseline_path = approved / "policy_v1.docx"
    revised_path = approved / "policy_v2.docx"
    redline_path = approved / "policy_redline.docx"
    _run_docx_cli(
        "word_create",
        approved,
        {
            "targetPath": str(baseline_path),
            "spec": {
                "title": "Retention Policy",
                "blocks": [
                    {"kind": "heading", "level": 1, "text": "Retention Policy"},
                    {"kind": "paragraph", "text": "Records remain offline for 90 days."},
                ],
            },
        },
    )
    _run_docx_cli(
        "word_create",
        approved,
        {
            "targetPath": str(revised_path),
            "spec": {
                "title": "Retention Policy",
                "blocks": [
                    {"kind": "heading", "level": 1, "text": "Retention Policy"},
                    {"kind": "paragraph", "text": "Records remain offline for 180 days with AES encryption."},
                ],
            },
        },
    )
    compared = _run_docx_cli(
        "word_compare",
        approved,
        {
            "originalPath": str(baseline_path),
            "revisedPath": str(revised_path),
            "outputPath": str(redline_path),
            "options": {"author": "Cocoon Compare"},
        },
    )
    assert compared["stats"]["insertions"] >= 1
    assert compared["stats"]["deletions"] >= 1
    assert redline_path.is_file()

    _assert_ooxml_zip_well_formed(redline_path)
    with zipfile.ZipFile(redline_path, "r") as zf:
        redline_xml = zf.read("word/document.xml").decode("utf-8")
    assert "<w:ins " in redline_xml and "<w:del " in redline_xml
    redline_py = docx.Document(str(redline_path))
    assert len(redline_py.paragraphs) >= 2


def test_excel_xlsx_roundtrip_charts_formulas_eval_and_restore(tmp_path: Path) -> None:
    approved, policy, store = _setup_office_env(tmp_path)
    xlsx_path = approved / "municipal_budget_roundtrip.xlsx"

    spec = {
        "summary": "Create styled municipal budget with 3 charts and formulas",
        "sheets": [
            {
                "name": "Budget",
                "headers": ["Department", "Planned", "Actual", "Variance"],
                "rows": [
                    ["Parks", 12000, 11400, "=C2-B2"],
                    ["Libraries", 8500, 9100, "=C3-B3"],
                    ["Transit", 24000, 23250, "=C4-B4"],
                    ["Total", "=SUM(B2:B4)", "=SUM(C2:C4)", "=SUM(D2:D4)"],
                ],
                "cells": {
                    "A6": "Average Actual",
                    "B6": "=AVERAGE(C2:C4)",
                    "A7": "Rounded Avg",
                    "B7": "=ROUND(B6, 0)",
                    "A8": "Status",
                    "B8": '=IF(C5<=B5, "Under Budget", "Over Budget")',
                    "A9": "Libraries Actual",
                    "B9": '=VLOOKUP("Libraries", A2:C4, 3, FALSE)',
                    # Dated cash flows for XIRR (outside DECLARED_COMMON_FORMULAS; supported in 479-fn engine)
                    "A11": -10000,
                    "B11": dt.date(2026, 1, 1),
                    "A12": 5500,
                    "B12": dt.date(2026, 7, 1),
                    "A13": 6000,
                    "B13": dt.date(2027, 1, 1),
                    "C11": "=XIRR(A11:A13, B11:B13)",
                    # Genuinely unsupported Excel functions outside the 479-function excel_mcp registry
                    "C12": '=GETPIVOTDATA("Actual", A1)',
                    "C13": '=EUROCONVERT(100, "FRF", "EUR")',
                },
                "numberFormats": {
                    "B": "$#,##0.00",
                    "C": "$#,##0.00",
                    "D": "$#,##0.00",
                    "C11": "0.00%",
                },
                "tableName": "BudgetTable",
                "freezePanes": "A2",
                "charts": [
                    {
                        "type": "bar",
                        "title": "Planned vs Actual",
                        "categoriesRange": "A2:A4",
                        "valuesRange": "B1:C4",
                        "anchor": "F2",
                    },
                    {
                        "type": "line",
                        "title": "Actual Spend Trend",
                        "categoriesRange": "A2:A4",
                        "valuesRange": "C1:C4",
                        "anchor": "F18",
                    },
                    {
                        "type": "pie",
                        "title": "Actual Spend Share",
                        "categoriesRange": "A2:A4",
                        "valuesRange": "C1:C4",
                        "anchor": "N2",
                    },
                ],
            }
        ],
    }

    created = excel_create_or_edit(xlsx_path, spec, policy=policy, store=store)
    v1_bytes = xlsx_path.read_bytes()
    v1_sha = created["receipt"]["newSha256"]

    # 1. Verify OOXML ZIP structure & chart1..chart3 XML parts
    zip_names = _assert_ooxml_zip_well_formed(xlsx_path)
    for chart_part in ("xl/charts/chart1.xml", "xl/charts/chart2.xml", "xl/charts/chart3.xml"):
        assert chart_part in zip_names, f"Missing expected Excel chart OOXML part: {chart_part}"

    # 2. Evaluate formulas with 479-function excel_mcp engine
    evaluation = excel_evaluate_formulas(xlsx_path, policy=policy)
    assert evaluation["engine"].startswith("excel-mcp-server-")
    assert evaluation["supportedFunctionCount"] >= 479
    ev = evaluation["evaluated"]

    assert ev["Budget!B5"]["value"] == pytest.approx(44500.0)
    assert ev["Budget!C5"]["value"] == pytest.approx(43750.0)
    assert ev["Budget!D5"]["value"] == pytest.approx(-750.0)
    assert ev["Budget!B6"]["value"] == pytest.approx(43750.0 / 3.0)
    assert ev["Budget!B7"]["value"] == pytest.approx(14583.0)
    assert ev["Budget!B8"]["value"] == "Under Budget"
    assert ev["Budget!B9"]["value"] == pytest.approx(9100.0)

    # XIRR is outside Cocoon's 40 DECLARED_COMMON_FORMULAS; excel-mcp-server 2.5.3 evaluates it natively
    assert "XIRR" not in evaluation["declaredCommonFormulas"]
    if ev["Budget!C11"]["status"] == "calculated":
        assert ev["Budget!C11"]["value"] == pytest.approx(0.203945, rel=1e-3)
    else:
        assert any("Budget!C11" in w for w in evaluation["unsupportedWarnings"])

    # Genuine unsupported Excel functions MUST surface explicitly in unsupportedWarnings & uncalculatedCells
    assert ev["Budget!C12"]["status"] == "unsupported"
    assert ev["Budget!C13"]["status"] == "unsupported"
    assert any("Budget!C12" in w and "GETPIVOTDATA" in w for w in evaluation["unsupportedWarnings"])
    assert any("Budget!C13" in w and "EUROCONVERT" in w for w in evaluation["unsupportedWarnings"])
    assert len(evaluation["uncalculatedCells"]) >= 2

    # 3. Cross-read with openpyxl confirming styles, number formats, 3 charts, and formulas preserved
    wb = openpyxl.load_workbook(xlsx_path, data_only=False)
    ws = wb["Budget"]
    assert ws["A1"].font.bold is True
    assert ws["A1"].fill.fill_type == "solid"
    assert ws["B2"].number_format == "$#,##0.00"
    assert ws["C11"].number_format == "0.00%"
    assert "BudgetTable" in ws.tables
    assert len(ws._charts) == 3
    assert isinstance(ws._charts[0], BarChart)
    assert isinstance(ws._charts[1], LineChart)
    assert isinstance(ws._charts[2], PieChart)
    assert ws["B5"].value == "=SUM(B2:B4)"
    assert ws["B6"].value == "=AVERAGE(C2:C4)"
    assert ws["B7"].value == "=ROUND(B6, 0)"
    assert ws["B8"].value == '=IF(C5<=B5, "Under Budget", "Over Budget")'
    assert ws["B9"].value == '=VLOOKUP("Libraries", A2:C4, 3, FALSE)'
    assert ws["C11"].value == "=XIRR(A11:A13, B11:B13)"
    assert ws["C12"].value == '=GETPIVOTDATA("Actual", A1)'
    wb.close()

    # 4. Recoverable edit (stale-edit guard + backup + byte-identical restore)
    with pytest.raises(StaleFileError):
        excel_create_or_edit(
            xlsx_path,
            {"sheets": [{"name": "Budget", "cells": {"C2": 99999}}]},
            policy=policy,
            store=store,
            expected_sha256="stale0000",
        )

    edited = excel_create_or_edit(
        xlsx_path,
        {"summary": "Increase Parks actual spend", "sheets": [{"name": "Budget", "cells": {"C2": 13500}}]},
        policy=policy,
        store=store,
        expected_sha256=v1_sha,
    )
    assert edited["receipt"]["backupPath"] is not None
    assert edited["evaluation"]["evaluated"]["Budget!C5"]["value"] == pytest.approx(45850.0)
    assert edited["evaluation"]["evaluated"]["Budget!B8"]["value"] == "Over Budget"

    store.restore_revision(edited["receipt"]["revisionId"])
    assert xlsx_path.read_bytes() == v1_bytes
    restored_eval = excel_evaluate_formulas(xlsx_path, policy=policy)
    assert restored_eval["evaluated"]["Budget!C5"]["value"] == pytest.approx(43750.0)
    assert restored_eval["evaluated"]["Budget!B8"]["value"] == "Under Budget"


def test_pptx_template_roundtrip_ooxml_and_chart_replace_data(tmp_path: Path) -> None:
    approved, policy, store = _setup_office_env(tmp_path)

    # Create template deck & PNG picture
    template_path = approved / "municipal_template.pptx"
    tpl = Presentation()
    cover = tpl.slides.add_slide(tpl.slide_layouts[0])
    if cover.shapes.title:
        cover.shapes.title.text = "Template Cover"
    if len(cover.placeholders) > 1:
        cover.placeholders[1].text = "Template Subtitle"
    tpl.save(str(template_path))

    banner_png = _make_sample_png(approved / "deck_banner.png", width=320, height=180)
    deck_path = approved / "council_deck.pptx"

    spec = {
        "summary": "Build template-based deck with picture, table, and bar/pie charts",
        "slides": [
            {
                "action": "update",
                "slideIndex": 0,
                "title": "Q1 Municipal Infrastructure Update",
                "subtitle": "Prepared 100% Locally on Cocoon",
            },
            {
                "action": "add",
                "layoutIndex": 1,
                "title": "Key Highlights & Visual",
                "bullets": [
                    "Parks renewal finished under budget",
                    "Solar heating retrofit verified complete",
                ],
                "pictures": [
                    {"path": str(banner_png), "leftInches": 5.2, "topInches": 2.1, "widthInches": 3.6}
                ],
                "notes": "All source files remained on local disk.",
            },
            {
                "action": "add",
                "layoutIndex": 5,
                "title": "Spending Breakdown Table",
                "table": {
                    "headers": ["Service", "Planned", "Actual"],
                    "rows": [["Parks", "$12,000", "$11,400"], ["Transit", "$24,000", "$23,250"]],
                },
            },
            {
                "action": "add",
                "layoutIndex": 5,
                "title": "Planned vs Actual (Editable Bar Chart)",
                "charts": [
                    {
                        "type": "bar",
                        "title": "Department Comparison",
                        "categories": ["Parks", "Libraries", "Transit"],
                        "series": [
                            {"name": "Planned", "values": [12000, 8500, 24000]},
                            {"name": "Actual", "values": [11400, 9100, 23250]},
                        ],
                    }
                ],
            },
            {
                "action": "add",
                "layoutIndex": 5,
                "title": "Share of Spend (Editable Pie Chart)",
                "charts": [
                    {
                        "type": "pie",
                        "title": "Actual Share",
                        "categories": ["Parks", "Libraries", "Transit"],
                        "series": [{"name": "Actual", "values": [11400, 9100, 23250]}],
                    }
                ],
            },
        ],
    }

    created = pptx_create_or_edit(deck_path, spec, policy=policy, store=store, template_path=template_path)
    assert created["slideCount"] == 5
    assert created["chartCount"] == 2
    assert created["unsupportedWarnings"] == []
    v1_bytes = deck_path.read_bytes()

    # 1. Verify OOXML ZIP contains chart1.xml, chart2.xml, embeddings/*.xlsx, media/*
    zip_names = _assert_ooxml_zip_well_formed(deck_path)
    assert "ppt/charts/chart1.xml" in zip_names
    assert "ppt/charts/chart2.xml" in zip_names
    embedded_xlsx = [n for n in zip_names if n.startswith("ppt/embeddings/") and n.endswith(".xlsx")]
    media_files = [n for n in zip_names if n.startswith("ppt/media/")]
    assert len(embedded_xlsx) == 2
    assert len(media_files) >= 1

    with zipfile.ZipFile(deck_path, "r") as zf:
        for emb_name in embedded_xlsx:
            emb_wb = openpyxl.load_workbook(io.BytesIO(zf.read(emb_name)))
            assert len(emb_wb.sheetnames) >= 1
            emb_wb.close()
        with Image.open(io.BytesIO(zf.read(media_files[0]))) as pic_img:
            assert pic_img.format == "PNG"
            assert pic_img.size == (320, 180)

    # 2. Update bar chart in-place via replace_data (chartIndex: 0)
    before = pptx_read(deck_path, policy=policy)
    edited = pptx_create_or_edit(
        deck_path,
        {
            "summary": "Update bar chart numbers via replace_data",
            "slides": [
                {
                    "action": "update",
                    "slideIndex": 3,
                    "charts": [
                        {
                            "type": "bar",
                            "chartIndex": 0,
                            "title": "Department Comparison (Revised)",
                            "categories": ["Parks", "Libraries", "Transit"],
                            "series": [
                                {"name": "Planned", "values": [12000, 8500, 24000]},
                                {"name": "Actual", "values": [12800, 8700, 22600]},
                            ],
                        }
                    ],
                }
            ],
        },
        policy=policy,
        store=store,
        expected_sha256=before["sha256"],
    )
    assert edited["receipt"]["backupPath"] is not None
    _assert_ooxml_zip_well_formed(deck_path)

    # 3. Cross-read directly with python-pptx confirming updated series survived round-trip
    prs = Presentation(str(deck_path))
    assert len(prs.slides) == 5
    assert prs.slides[0].shapes.title.text == "Q1 Municipal Infrastructure Update"
    slide1_text = "\n".join(
        p.text for s in prs.slides[1].shapes if s.has_text_frame for p in s.text_frame.paragraphs
    )
    assert "Parks renewal finished under budget" in slide1_text
    assert any(s.shape_type == 13 for s in prs.slides[1].shapes)
    slide2_tables = [s.table for s in prs.slides[2].shapes if s.has_table]
    assert len(slide2_tables) == 1
    assert slide2_tables[0].cell(1, 0).text == "Parks"

    bar_chart = next(s.chart for s in prs.slides[3].shapes if getattr(s, "has_chart", False))
    assert bar_chart.chart_title.text_frame.text == "Department Comparison (Revised)"
    assert list(bar_chart.series[0].values) == [12000.0, 8500.0, 24000.0]
    assert list(bar_chart.series[1].values) == [12800.0, 8700.0, 22600.0]

    pie_chart = next(s.chart for s in prs.slides[4].shapes if getattr(s, "has_chart", False))
    assert list(pie_chart.series[0].values) == [11400.0, 9100.0, 23250.0]

    # 4. Recoverable restore reverts to byte-identical v1
    store.restore_revision(edited["receipt"]["revisionId"])
    assert deck_path.read_bytes() == v1_bytes


def _fold_accents(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower()


def _keyword_recall(text: str, keywords: list[str]) -> tuple[float, list[str]]:
    folded = _fold_accents(text)
    missing = [kw for kw in keywords if _fold_accents(kw) not in folded]
    return (len(keywords) - len(missing)) / len(keywords), missing


def test_pdf_visual_render_and_bilingual_en_fr_tesseract_ocr_roundtrip(tmp_path: Path) -> None:
    assert (BUNDLED_TESSDATA / "eng.traineddata").is_file()
    assert (BUNDLED_TESSDATA / "fra.traineddata").is_file()

    approved, policy, _store = _setup_office_env(tmp_path)
    font_candidates = [
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    font_file = next((p for p in font_candidates if Path(p).is_file()), None)

    en_lines = [
        "MUNICIPAL INFRASTRUCTURE ANNUAL REPORT 2026",
        "Prepared strictly offline on local desktop hardware.",
        "Department: Community Facilities and Energy Efficiency",
        "Invoice Reference: INV-2026-8472",
        "Approved Library Heating Allocation: 48,500 CAD",
        "Inspection Certificate: HM-402 Verified Complete",
        "Zero cloud telemetry and full citizen privacy guaranteed.",
    ]
    fr_lines = [
        "ANNEXE FINANCIÈRE MUNICIPALE 2026",
        "Document préparé localement sans connexion infonuagique.",
        "Service : Rénovation énergétique des bibliothèques publiques",
        "Numéro de facture : FACT-2026-4910",
        "Subvention provinciale confirmée : 92 400 CAD",
        "Projet chauffage solaire pour Québec et Montréal.",
        "Confidentialité totale des dossiers citoyens garantie.",
    ]

    # 1. Generate 2-page bilingual PDF via PyMuPDF
    born_digital_pdf = approved / "bilingual_briefing.pdf"
    doc = fitz.open()
    for page_lines in (en_lines, fr_lines):
        page = doc.new_page(width=612, height=792)
        if font_file:
            page.insert_font(fontname="F0", fontfile=font_file)
            font_name = "F0"
        else:
            font_name = "helv"
        y = 80
        for line in page_lines:
            page.insert_text((60, y), line, fontname=font_name, fontsize=15)
            y += 34
    doc.save(str(born_digital_pdf))
    doc.close()

    # 2. Visually render each page to 200 DPI PNG (>=150 DPI) and verify non-blank pixel geometry via Pillow
    dpi = 200
    rendered_pngs: list[Path] = []
    src_doc = fitz.open(str(born_digital_pdf))
    scanned_doc = fitz.open()
    try:
        assert len(src_doc) == 2
        for idx in range(len(src_doc)):
            page = src_doc.load_page(idx)
            pix = page.get_pixmap(matrix=fitz.Matrix(dpi / 72.0, dpi / 72.0), alpha=False)
            png_out = approved / f"rendered_page_{idx + 1}.png"
            pix.save(str(png_out))
            rendered_pngs.append(png_out)

            with Image.open(png_out) as im:
                assert im.format == "PNG"
                assert im.width >= 1500 and im.height >= 2000
                gray = im.convert("L")
                bbox = ImageOps.invert(gray).getbbox()
                assert bbox is not None, f"Rendered page {idx + 1} is completely blank"
                bbox_w = bbox[2] - bbox[0]
                bbox_h = bbox[3] - bbox[1]
                assert bbox_w >= 400 and bbox_h >= 150, f"Unexpected ink geometry on page {idx + 1}: {bbox}"
                dark_pixels = sum(1 for px in gray.getdata() if px < 220)
                ink_ratio = dark_pixels / (im.width * im.height)
                assert 0.005 < ink_ratio < 0.35, f"Unexpected ink ratio {ink_ratio:.4f} on page {idx + 1}"

            scan_page = scanned_doc.new_page(width=612, height=792)
            scan_page.insert_image(scan_page.rect, filename=str(png_out))
    finally:
        src_doc.close()

    scanned_pdf = approved / "bilingual_scanned_200dpi.pdf"
    scanned_doc.save(str(scanned_pdf))
    scanned_doc.close()

    # Confirm scanned PDF has zero embedded native text so OCR is genuinely exercised
    check_scan = fitz.open(str(scanned_pdf))
    try:
        assert all((check_scan.load_page(i).get_text("text") or "").strip() == "" for i in range(2))
    finally:
        check_scan.close()

    # 3. Run offline Tesseract OCR (eng+fra using bundled tessdata) via docs_extract_and_ocr
    ocr_res = extract_document(
        scanned_pdf,
        policy=policy,
        lang="eng+fra",
        tessdata_dir=BUNDLED_TESSDATA,
    )
    assert ocr_res["extractionMethod"] == "ocr"
    assert ocr_res["pageCount"] == 2
    assert ocr_res["ocrPagesProcessed"] == 2
    assert ocr_res["truncated"] is False
    assert "<untrusted_document" in ocr_res["wrappedText"]

    page1, page2 = ocr_res["pages"][0], ocr_res["pages"][1]
    assert page1["pageNumber"] == 1 and page1["method"] == "ocr"
    assert page2["pageNumber"] == 2 and page2["method"] == "ocr"
    assert len(page1["lines"]) >= 5
    assert len(page2["lines"]) >= 5
    assert all(line["location"].startswith("page 1, line ") for line in page1["lines"])
    assert all(line["location"].startswith("page 2, line ") for line in page2["lines"])

    en_keywords = [
        "MUNICIPAL",
        "INFRASTRUCTURE",
        "REPORT",
        "offline",
        "hardware",
        "Facilities",
        "Efficiency",
        "INV-2026-8472",
        "Library",
        "Heating",
        "48,500",
        "HM-402",
        "telemetry",
        "privacy",
    ]
    fr_keywords = [
        "ANNEXE",
        "MUNICIPALE",
        "préparé",
        "localement",
        "infonuagique",
        "Rénovation",
        "énergétique",
        "bibliothèques",
        "FACT-2026-4910",
        "Subvention",
        "provinciale",
        "confirmée",
        "92 400",
        "chauffage",
        "solaire",
        "Québec",
        "Montréal",
        "Confidentialité",
    ]

    en_recall, en_missing = _keyword_recall(page1["text"], en_keywords)
    fr_recall, fr_missing = _keyword_recall(page2["text"], fr_keywords)
    assert en_recall > 0.90, f"EN OCR recall {en_recall:.1%} <= 90%; missing={en_missing}"
    assert fr_recall > 0.90, f"FR OCR recall {fr_recall:.1%} <= 90%; missing={fr_missing}"

    # Verify exact accented French characters survived OCR (not just ASCII fallback)
    accented_hits = sum(
        1 for w in ("préparé", "Rénovation", "énergétique", "bibliothèques", "Québec", "Montréal") if w in page2["text"]
    )
    assert accented_hits >= 5, f"Expected >=5 exact accented French words in OCR text, got {accented_hits}"

    # 4. Also confirm born-digital PDF extraction round-trip with exact page/line citations
    digital_res = extract_document(born_digital_pdf, policy=policy, lang="eng+fra", tessdata_dir=BUNDLED_TESSDATA)
    assert digital_res["extractionMethod"] == "pdf_text"
    assert digital_res["pageCount"] == 2
    assert digital_res["ocrPagesProcessed"] == 0
    assert digital_res["pages"][0]["lines"][0]["location"] == "page 1, line 1"
    assert digital_res["pages"][1]["lines"][0]["location"] == "page 2, line 1"
