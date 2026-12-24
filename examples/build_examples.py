#!/usr/bin/env python3
"""Generate bundled EN/FR everyday example files and optional municipal task pack for Cocoon."""

from __future__ import annotations

import ctypes
import pathlib
from email.message import EmailMessage

import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c
from docx import Document
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.util import Inches


def write_pdf(target: pathlib.Path, text: str, *, size: float = 12, leading: float = 16.5) -> None:
    """One A4 page of plain text in Helvetica, starting 56 pt from the left and 72 pt from the top."""
    width, height = 595, 842
    document = pdfium.PdfDocument.new()
    page = document.new_page(width, height)
    for index, line in enumerate(text.split("\n")):
        if not line:
            continue
        item = pdfium_c.FPDFPageObj_NewTextObj(document, b"Helvetica", size)
        encoded = (line + "\0").encode("utf-16-le")
        units = (ctypes.c_ushort * (len(encoded) // 2)).from_buffer_copy(encoded)
        if not pdfium_c.FPDFText_SetText(item, units):
            raise RuntimeError(f"Could not write: {line}")
        pdfium_c.FPDFPageObj_Transform(item, 1, 0, 0, 1, 56, height - 72 - index * leading)
        pdfium_c.FPDFPage_InsertObject(page, item)
    page.gen_content()
    page.close()
    document.save(str(target))
    document.close()


def build_en_examples(out: pathlib.Path) -> None:
    out.mkdir(parents=True, exist_ok=True)

    # 1. Word letter
    doc = Document()
    doc.add_heading("Community Library Renovation Update", level=1)
    doc.add_paragraph(
        "Dear Residents, the main reading room will reopen on March 18 following energy "
        "efficiency upgrades, new accessible study desks, and acoustic insulation."
    )
    doc.add_heading("Key Improvements", level=2)
    for item in [
        "Heat-pump HVAC replacing the 1998 boiler (projected 38% energy savings).",
        "Twelve quiet workstations with power outlets and step-free entry.",
        "Extended weekday evening hours until 20:00 starting April 1.",
    ]:
        doc.add_paragraph(item, style="List Bullet")
    table = doc.add_table(rows=3, cols=3)
    headers = ["Phase", "Milestone", "Target Date"]
    rows = [
        ["Phase 1", "Electrical & HVAC inspection", "March 10"],
        ["Phase 2", "Public reopening & orientation", "March 18"],
    ]
    for i, h in enumerate(headers):
        table.rows[0].cells[i].text = h
    for r_idx, row in enumerate(rows, start=1):
        for c_idx, val in enumerate(row):
            table.rows[r_idx].cells[c_idx].text = val
    doc.save(out / "library-renovation-letter.docx")

    # 2. Excel budget with formulas & chart
    wb = Workbook()
    ws = wb.active
    ws.title = "Budget"
    ws.append(["Category", "Planned", "Actual", "Variance"])
    data_rows = [
        ["Heating & Electricity", 18500, 16900],
        ["Accessibility Upgrades", 14000, 14650],
        ["Furniture & Shelving", 9200, 8800],
        ["Signage & Wayfinding", 3500, 3200],
    ]
    for idx, (cat, planned, actual) in enumerate(data_rows, start=2):
        ws.append([cat, planned, actual, f"=C{idx}-B{idx}"])
    ws.append(["Total", "=SUM(B2:B5)", "=SUM(C2:C5)", "=SUM(D2:D5)"])
    chart = BarChart()
    chart.title = "Planned vs Actual Spending"
    chart.add_data(Reference(ws, min_col=2, max_col=3, min_row=1, max_row=5), titles_from_data=True)
    chart.set_categories(Reference(ws, min_col=1, min_row=2, max_row=5))
    ws.add_chart(chart, "F2")
    wb.save(out / "quarterly-budget.xlsx")

    # 3. PowerPoint deck
    prs = Presentation()
    s1 = prs.slides.add_slide(prs.slide_layouts[0])
    s1.shapes.title.text = "Q2 Community Projects Briefing"
    s1.placeholders[1].text = "Prepared locally with Cocoon — editable summary deck"
    s2 = prs.slides.add_slide(prs.slide_layouts[1])
    s2.shapes.title.text = "Budget Highlights"
    tf = s2.placeholders[1].text_frame
    tf.text = "Total planned budget: $45,200"
    tf.add_paragraph().text = "Actual spend to date: $43,550 (-$1,650 under budget)"
    tf.add_paragraph().text = "Library reopening scheduled for March 18"
    prs.save(out / "projects-briefing.pptx")

    # 4. Born-digital PDF
    write_pdf(
        out / "facility-report.pdf",
        "FACILITY MAINTENANCE REPORT 2026\n\n"
        "Section 1: Heating Upgrade\n"
        "The north wing heat pump reduced winter electricity demand by 38 percent.\n"
        "Inspection certificate #HM-402 was signed on February 24, 2026.\n\n"
        "Section 2: Accessibility Audit\n"
        "All exterior ramps meet the 1:12 slope standard. Tactile signage is complete.",
    )

    # 5. Scanned PNG for offline OCR testing
    img = Image.new("RGB", (900, 320), "white")
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=22)
    draw.text(
        (36, 40),
        "INVOICE #INV-2026-089\nVendor: Maple Valley Electrical\n"
        "Work completed: Panel inspection and LED retrofit\nTotal Due: $2,450.00 CAD\n"
        "Payment terms: Net 30 days",
        fill="black",
        font=font,
    )
    img.save(out / "scanned-invoice.png")

    # 6. Sample email thread (.eml)
    (out / "citizen-inquiry.eml").write_text(
        "From: claire.martin@example.org\n"
        "To: info@community-office.example.org\n"
        "Subject: Question about spring library evening hours\n"
        "Date: Thu, 12 Dec 2026 09:15:00 -0500\n"
        "Content-Type: text/plain; charset=utf-8\n\n"
        "Hello,\n\n"
        "Could you confirm when the library evening hours start and whether the quiet\n"
        "study desks have accessible entry for wheelchairs?\n\n"
        "Thank you,\nClaire Martin\n",
        encoding="utf-8",
    )


def build_fr_examples(out: pathlib.Path) -> None:
    out.mkdir(parents=True, exist_ok=True)

    doc = Document()
    doc.add_heading("Avis aux citoyens — Réouverture de la bibliothèque", level=1)
    doc.add_paragraph(
        "Chers citoyens, la salle de lecture principale rouvrira le 18 mars à la suite des "
        "travaux d'efficacité énergétique et d'accessibilité universelle."
    )
    doc.add_paragraph("Heures prolongées jusqu'à 20 h en semaine dès le 1er avril.", style="List Bullet")
    doc.add_paragraph("Douze postes de travail calmes avec accès sans seuil.", style="List Bullet")
    doc.save(out / "avis-bibliotheque.docx")

    wb = Workbook()
    ws = wb.active
    ws.title = "Budget"
    ws.append(["Poste", "Prévu", "Réel", "Écart"])
    ws.append(["Chauffage et électricité", 18500, 16900, "=C2-B2"])
    ws.append(["Accessibilité", 14000, 14650, "=C3-B3"])
    ws.append(["Mobilier", 9200, 8800, "=C4-B4"])
    ws.append(["Total", "=SUM(B2:B4)", "=SUM(C2:C4)", "=SUM(D2:D4)"])
    wb.save(out / "budget-trimestriel.xlsx")

    write_pdf(
        out / "rapport-entretien.pdf",
        "RAPPORT D'ENTRETIEN 2026\n\n"
        "Article 1 : Efficacité énergétique\n"
        "La thermopompe de l'aile nord a réduit la consommation hivernale de 38 pour cent.\n\n"
        "Article 2 : Accessibilité\n"
        "Toutes les rampes extérieures respectent la pente réglementaire de 1:12.",
    )

    img = Image.new("RGB", (900, 280), "white")
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=22)
    draw.text(
        (36, 40),
        "FACTURE #FAC-2026-104\nFournisseur : Électricité Saint-Laurent\n"
        "Travaux : Inspection du panneau principal\nMontant total : 2 450,00 $ CAD",
        fill="black",
        font=font,
    )
    img.save(out / "facture-numerisee.png")

    write_fr_briefing(out / "bilan-projets.pptx")
    write_fr_inquiry(out / "demande-citoyenne.eml")


def write_fr_briefing(target: pathlib.Path) -> None:
    prs = Presentation()
    title = prs.slides.add_slide(prs.slide_layouts[0])
    title.shapes.title.text = "Bilan des projets communautaires, 2e trimestre"
    title.placeholders[1].text = "Préparé sur cet ordinateur avec Cocoon"
    facts = prs.slides.add_slide(prs.slide_layouts[1])
    facts.shapes.title.text = "Faits saillants du budget"
    body = facts.placeholders[1].text_frame
    body.text = "Budget total prévu : 41 700 $"
    body.add_paragraph().text = "Dépenses à ce jour : 40 350 $ (1 350 $ sous le budget)"
    body.add_paragraph().text = "Réouverture de la bibliothèque prévue le 18 mars"
    prs.save(target)


def write_fr_inquiry(target: pathlib.Path) -> None:
    message = EmailMessage()
    message["From"] = "claire.martin@example.org"
    message["To"] = "info@bureau-communautaire.example.org"
    message["Subject"] = "Question sur les heures du soir de la bibliothèque"
    message["Date"] = "Fri, 11 Dec 2026 09:15:00 -0500"
    message.set_content(
        "Bonjour,\n\n"
        "Pourriez-vous me dire à partir de quand la bibliothèque sera ouverte le soir, et si\n"
        "les postes de travail calmes sont accessibles en fauteuil roulant?\n\n"
        "Merci,\nClaire Martin\n",
        cte="8bit",
    )
    target.write_bytes(message.as_bytes())


def build_municipal_pack(out: pathlib.Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    (out / "pack.json").write_text(
        '{\n'
        '  "id": "municipal-quebec-free",\n'
        '  "nameEn": "Municipal Workflows (Optional Free Pack)",\n'
        '  "nameFr": "Tâches municipales (trousse gratuite facultative)",\n'
        '  "license": "Apache-2.0",\n'
        '  "cost": "free",\n'
        '  "workflows": [\n'
        '    {"id": "citizen-reply", "titleFr": "Réponse citoyenne", "titleEn": "Citizen email reply"},\n'
        '    {"id": "bylaw-compare", "titleFr": "Comparaison de règlement", "titleEn": "Bylaw version comparison"},\n'
        '    {"id": "council-minutes", "titleFr": "Procès-verbal et actions", "titleEn": "Meeting minutes & actions"},\n'
        '    {"id": "procurement-check", "titleFr": "Vérification de soumission", "titleEn": "Procurement completeness checklist"}\n'
        '  ]\n'
        '}\n',
        encoding="utf-8",
    )
    (out / "reglement-stationnement-v1.txt").write_text(
        "Règlement 2024-12 — Stationnement hivernal\n"
        "Article 4 : Le stationnement de nuit est interdit du 15 novembre au 1er avril entre 0 h et 7 h.\n"
        "Article 5 : L'amende minimale est de 45 $.\n",
        encoding="utf-8",
    )
    (out / "reglement-stationnement-v2.txt").write_text(
        "Règlement 2026-04 — Stationnement hivernal (projet modifié)\n"
        "Article 4 : Le stationnement de nuit est interdit uniquement lors des opérations de déneigement annoncées avant 18 h, du 15 novembre au 1er avril.\n"
        "Article 5 : L'amende minimale est de 60 $.\n",
        encoding="utf-8",
    )


def main() -> int:
    base = pathlib.Path(__file__).resolve().parent
    build_en_examples(base / "en")
    build_fr_examples(base / "fr")
    build_municipal_pack(base / "packs" / "municipal-quebec")
    print("Generated bundled EN/FR examples and optional free municipal task pack.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
