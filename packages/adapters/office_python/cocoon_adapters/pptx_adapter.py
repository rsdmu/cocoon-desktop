"""PowerPoint adapter wrapping `python-pptx` (MIT, matching `repos/python-pptx-master`)."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path
from typing import Any

from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.util import Inches

from cocoon_policy.paths import PathPolicy
from cocoon_policy.revisions import RecoverableFileStore, sha256_file
from cocoon_policy.untrusted import UntrustedDataGuard

SUPPORTED_PPTX_CHARTS: dict[str, XL_CHART_TYPE] = {
    "bar": XL_CHART_TYPE.BAR_CLUSTERED,
    "column": XL_CHART_TYPE.COLUMN_CLUSTERED,
    "line": XL_CHART_TYPE.LINE_MARKERS,
    "pie": XL_CHART_TYPE.PIE,
}


def _scan_unsupported_ooxml_features(pptx_path: Path) -> list[str]:
    """Inspect PPTX package parts for features python-pptx cannot natively edit."""
    warnings: list[str] = []
    if not pptx_path.exists():
        return warnings
    with zipfile.ZipFile(pptx_path, "r") as zf:
        names = zf.namelist()
        if any("vbaProject.bin" in n for n in names):
            warnings.append(
                "Presentation contains embedded VBA macros (vbaProject.bin); macros are preserved untouched."
            )
        if any(n.startswith("ppt/diagrams/") for n in names):
            warnings.append(
                "Presentation contains SmartArt diagrams (ppt/diagrams/); SmartArt editing is unsupported."
            )
        if any("chartEx" in n or "charts/chartEx" in n for n in names):
            warnings.append(
                "Presentation contains Office 2016+ ChartEx XML (e.g. waterfall/treemap/sunburst), "
                "which is unsupported for editable chart updates."
            )
        if any(n.startswith("ppt/embeddings/") and n.endswith((".bin", ".ole")) for n in names):
            warnings.append(
                "Presentation contains embedded OLE objects that cannot be edited directly."
            )
    return warnings


def _extract_chart_info(shape: Any) -> dict[str, Any]:
    chart = shape.chart
    chart_type_name = str(chart.chart_type)
    title_text = (
        chart.chart_title.text_frame.text
        if getattr(chart, "has_title", False) and chart.chart_title.has_text_frame
        else None
    )
    categories: list[str] = []
    series_list: list[dict[str, Any]] = []
    try:
        plot = chart.plots[0]
        categories = [str(cat) for cat in plot.categories]
        for ser in chart.series:
            series_list.append(
                {
                    "name": str(ser.name),
                    "values": [v for v in ser.values],
                }
            )
    except Exception:
        pass
    return {
        "chartType": chart_type_name,
        "title": title_text,
        "categories": categories,
        "series": series_list,
    }


def pptx_read(path: str | Path, *, policy: PathPolicy) -> dict[str, Any]:
    """Inspect slides, layouts, text boxes, tables, pictures, charts, and unsupported OOXML."""
    canonical = policy.resolve_and_check(path, write=False)
    prs = Presentation(str(canonical))
    warnings = _scan_unsupported_ooxml_features(canonical)

    layouts = [layout.name for layout in prs.slide_layouts]
    slides_out: list[dict[str, Any]] = []
    summary_lines: list[str] = []

    for idx, slide in enumerate(prs.slides):
        text_boxes: list[dict[str, Any]] = []
        tables: list[dict[str, Any]] = []
        pictures: list[dict[str, Any]] = []
        charts: list[dict[str, Any]] = []

        title_text: str | None = None
        if slide.shapes.title and slide.shapes.title.has_text_frame:
            title_text = slide.shapes.title.text_frame.text.strip()

        for shape in slide.shapes:
            if shape.has_text_frame:
                paragraphs = [p.text for p in shape.text_frame.paragraphs if p.text.strip()]
                if paragraphs:
                    text_boxes.append({"name": shape.name, "paragraphs": paragraphs})
                    for p in paragraphs:
                        summary_lines.append(f"Slide {idx + 1}: {p}")
            if shape.has_table:
                rows = [
                    [cell.text.strip() for cell in row.cells]
                    for row in shape.table.rows
                ]
                tables.append({"name": shape.name, "rows": rows})
                for r in rows:
                    summary_lines.append(f"Slide {idx + 1} table: " + " | ".join(r))
            if getattr(shape, "has_chart", False):
                cinfo = _extract_chart_info(shape)
                cinfo["name"] = shape.name
                charts.append(cinfo)
            if shape.shape_type == 13:  # MSO_SHAPE_TYPE.PICTURE
                pictures.append(
                    {
                        "name": shape.name,
                        "contentType": getattr(shape.image, "content_type", "image/*"),
                        "widthInches": round(shape.width / 914400, 2),
                        "heightInches": round(shape.height / 914400, 2),
                    }
                )

        notes_text = ""
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes_text = slide.notes_slide.notes_text_frame.text.strip()

        slides_out.append(
            {
                "index": idx,
                "layout": slide.slide_layout.name,
                "title": title_text,
                "textBoxes": text_boxes,
                "tables": tables,
                "pictures": pictures,
                "charts": charts,
                "notes": notes_text,
            }
        )

    wrapped = UntrustedDataGuard.wrap_untrusted_document(
        "\n".join(summary_lines),
        source_path=str(canonical),
        file_type="pptx",
    )
    return {
        "path": str(canonical),
        "fileName": canonical.name,
        "sha256": sha256_file(canonical),
        "slideCount": len(slides_out),
        "layouts": layouts,
        "slides": slides_out,
        "unsupportedWarnings": warnings,
        "wrappedText": wrapped,
    }


def _apply_chart_to_slide(
    slide: Any,
    chart_spec: dict[str, Any],
    warnings: list[str],
) -> bool:
    chart_type_key = str(chart_spec.get("type", "bar")).lower().strip()
    if chart_type_key not in SUPPORTED_PPTX_CHARTS:
        warnings.append(
            f"Unsupported PowerPoint chart type {chart_type_key!r}; "
            f"supported editable OOXML chart types are bar, column, line, and pie."
        )
        return False

    categories = [str(c) for c in chart_spec.get("categories", [])]
    series_specs = chart_spec.get("series", [])
    if not categories or not series_specs:
        warnings.append("Skipped chart with empty categories or series.")
        return False

    chart_data = CategoryChartData()
    chart_data.categories = categories
    for ser in series_specs:
        chart_data.add_series(
            str(ser.get("name", "Series")),
            tuple(float(v) for v in ser.get("values", [])),
        )

    existing_charts = [s.chart for s in slide.shapes if getattr(s, "has_chart", False)]
    chart_index = chart_spec.get("chartIndex")
    if chart_index is not None and 0 <= int(chart_index) < len(existing_charts):
        target_chart = existing_charts[int(chart_index)]
        target_chart.replace_data(chart_data)
        if chart_spec.get("title"):
            target_chart.has_title = True
            target_chart.chart_title.text_frame.text = str(chart_spec["title"])
        return True

    left = Inches(float(chart_spec.get("leftInches", 1.0)))
    top = Inches(float(chart_spec.get("topInches", 2.0)))
    width = Inches(float(chart_spec.get("widthInches", 8.0)))
    height = Inches(float(chart_spec.get("heightInches", 4.5)))
    chart_shape = slide.shapes.add_chart(
        SUPPORTED_PPTX_CHARTS[chart_type_key],
        left,
        top,
        width,
        height,
        chart_data,
    )
    if chart_spec.get("title"):
        chart_shape.chart.has_title = True
        chart_shape.chart.chart_title.text_frame.text = str(chart_spec["title"])
    return True


def _populate_slide(
    slide: Any,
    slide_spec: dict[str, Any],
    policy: PathPolicy,
    warnings: list[str],
) -> int:
    charts_added = 0
    if slide_spec.get("title") is not None:
        if slide.shapes.title is not None:
            slide.shapes.title.text = str(slide_spec["title"])
        else:
            box = slide.shapes.add_textbox(Inches(0.7), Inches(0.4), Inches(8.6), Inches(0.9))
            box.text_frame.text = str(slide_spec["title"])

    if slide_spec.get("subtitle") is not None and len(slide.placeholders) > 1:
        slide.placeholders[1].text = str(slide_spec["subtitle"])

    bullets = slide_spec.get("bullets") or slide_spec.get("body")
    if bullets:
        items = [bullets] if isinstance(bullets, str) else [str(b) for b in bullets]
        body_placeholder = None
        for ph in slide.placeholders:
            if ph.placeholder_format.idx == 1:
                body_placeholder = ph
                break
        if body_placeholder is not None and body_placeholder.has_text_frame:
            tf = body_placeholder.text_frame
            tf.clear()
            for i, line in enumerate(items):
                p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
                p.text = line
        else:
            tb = slide.shapes.add_textbox(Inches(0.8), Inches(1.5), Inches(8.4), Inches(2.0))
            tf = tb.text_frame
            for i, line in enumerate(items):
                p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
                p.text = line

    table_spec = slide_spec.get("table")
    if table_spec:
        headers = [str(h) for h in table_spec.get("headers", [])]
        rows = [[str(c) for c in r] for r in table_spec.get("rows", [])]
        total_rows = len(rows) + (1 if headers else 0)
        total_cols = len(headers) if headers else (len(rows[0]) if rows else 0)
        if total_rows > 0 and total_cols > 0:
            left = Inches(float(table_spec.get("leftInches", 0.8)))
            top = Inches(float(table_spec.get("topInches", 2.2)))
            width = Inches(float(table_spec.get("widthInches", 8.4)))
            height = Inches(float(table_spec.get("heightInches", 2.8)))
            table = slide.shapes.add_table(total_rows, total_cols, left, top, width, height).table
            row_offset = 0
            if headers:
                for c_idx, h_val in enumerate(headers):
                    table.cell(0, c_idx).text = h_val
                row_offset = 1
            for r_idx, r_vals in enumerate(rows):
                for c_idx, c_val in enumerate(r_vals[:total_cols]):
                    table.cell(r_idx + row_offset, c_idx).text = c_val

    for pic_spec in slide_spec.get("pictures") or []:
        pic_path = policy.resolve_and_check(pic_spec["path"], write=False)
        left = Inches(float(pic_spec.get("leftInches", 5.5)))
        top = Inches(float(pic_spec.get("topInches", 1.8)))
        width = Inches(float(pic_spec["widthInches"])) if pic_spec.get("widthInches") else None
        height = Inches(float(pic_spec["heightInches"])) if pic_spec.get("heightInches") else None
        slide.shapes.add_picture(str(pic_path), left, top, width=width, height=height)

    for chart_spec in slide_spec.get("charts") or []:
        if _apply_chart_to_slide(slide, chart_spec, warnings):
            charts_added += 1

    if slide_spec.get("notes"):
        notes_slide = slide.notes_slide
        notes_slide.notes_text_frame.text = str(slide_spec["notes"])

    return charts_added


def pptx_create_or_edit(
    path: str | Path,
    spec: dict[str, Any],
    *,
    policy: PathPolicy,
    store: RecoverableFileStore,
    template_path: str | Path | None = None,
    expected_sha256: str | None = None,
) -> dict[str, Any]:
    """Create or edit a PPTX deck via PathPolicy + FileWriteLock + RecoverableFileStore."""
    canonical = policy.resolve_and_check(path, write=True)
    resolved_template: Path | None = None
    if template_path is not None:
        resolved_template = policy.resolve_and_check(template_path, write=False)

    warnings: list[str] = []
    if resolved_template is not None:
        warnings.extend(_scan_unsupported_ooxml_features(resolved_template))
    elif canonical.exists():
        warnings.extend(_scan_unsupported_ooxml_features(canonical))

    slide_specs: list[dict[str, Any]] = list(spec.get("slides") or [])
    stats = {"slideCount": 0, "chartCount": 0}

    def _build_deck(target: Path) -> bytes:
        if resolved_template is not None:
            prs = Presentation(str(resolved_template))
        elif target.exists() and not spec.get("overwriteDeck", False):
            prs = Presentation(str(target))
        else:
            prs = Presentation()

        chart_total = 0
        for s_spec in slide_specs:
            action = str(s_spec.get("action", "add")).lower().strip()
            if action == "update":
                slide_idx = int(s_spec.get("slideIndex", 0))
                if not (0 <= slide_idx < len(prs.slides)):
                    raise IndexError(
                        f"Slide index {slide_idx} out of range (deck has {len(prs.slides)} slides)."
                    )
                slide = prs.slides[slide_idx]
            else:
                layout_idx = int(s_spec.get("layoutIndex", 1 if len(prs.slide_layouts) > 1 else 0))
                layout_idx = max(0, min(layout_idx, len(prs.slide_layouts) - 1))
                slide = prs.slides.add_slide(prs.slide_layouts[layout_idx])
            chart_total += _populate_slide(slide, s_spec, policy, warnings)

        stats["slideCount"] = len(prs.slides)
        stats["chartCount"] = chart_total
        buf = io.BytesIO()
        prs.save(buf)
        return buf.getvalue()

    summary = str(spec.get("summary") or f"Updated PowerPoint deck {canonical.name}")
    receipt = store.write_with_builder(
        canonical,
        _build_deck,
        summary=summary,
        expected_sha256=expected_sha256,
        unsupported_warnings=warnings,
    )
    return {
        "receipt": receipt.to_dict(),
        "slideCount": stats["slideCount"],
        "chartCount": stats["chartCount"],
        "unsupportedWarnings": list(dict.fromkeys(warnings)),
    }
