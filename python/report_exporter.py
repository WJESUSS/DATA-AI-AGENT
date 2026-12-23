#!/usr/bin/env python3
"""
DATA AI AGENT — Exportador profissional de Relatórios Executivos em PDF (ReportLab) e Excel (OpenPyXL).
Identidade visual: #0A0B10 (fundo/cabeçalho), #00E5FF (ciano), #7C5CFF (violeta), #FFFFFF / #A0A5B0.
Todos os números, tabelas, gráficos, tendências e anomalias vêm exclusivamente da análise real.
"""

import argparse
import json
import math
import os
import sys
from typing import Any, Dict, List, Optional
from xml.sax.saxutils import escape

import openpyxl
from openpyxl.chart import BarChart, LineChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from reportlab.graphics.shapes import Circle, Drawing, Line, PolyLine, Rect, String, Wedge
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm, mm
from reportlab.pdfgen import canvas
from reportlab.platypus import (
    BaseDocTemplate,
    Frame,
    KeepTogether,
    NextPageTemplate,
    PageBreak,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)

# Paleta DATA AI AGENT
HEX_DARK = "#0A0B10"
HEX_SURFACE = "#141724"
HEX_SURFACE_ALT = "#1B1F30"
HEX_CYAN = "#00B8D4"     # alto contraste sobre fundo claro no PDF
HEX_CYAN_BRIGHT = "#00E5FF"
HEX_VIOLET = "#7C5CFF"
HEX_TEXT = "#181B26"
HEX_MUTED = "#5A6275"
HEX_BORDER = "#DCE1EB"
HEX_ZEBRA = "#F4F6FA"
HEX_WARN_BG = "#F3F0FF"

C_DARK = colors.HexColor(HEX_DARK)
C_SURFACE = colors.HexColor(HEX_SURFACE)
C_CYAN = colors.HexColor(HEX_CYAN)
C_CYAN_BRIGHT = colors.HexColor(HEX_CYAN_BRIGHT)
C_VIOLET = colors.HexColor(HEX_VIOLET)
C_TEXT = colors.HexColor(HEX_TEXT)
C_MUTED = colors.HexColor(HEX_MUTED)
C_BORDER = colors.HexColor(HEX_BORDER)
C_ZEBRA = colors.HexColor(HEX_ZEBRA)
C_WARN_BG = colors.HexColor(HEX_WARN_BG)

SERIES_HEX = [HEX_CYAN_BRIGHT, HEX_VIOLET, "#38BDF8", "#A78BFA", "#22D3EE", "#6366F1"]


def fmt_num(val: Any) -> str:
    if val is None:
        return "—"
    if isinstance(val, bool):
        return "Sim" if val else "Não"
    if isinstance(val, (int, float)):
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return "—"
        if abs(f - round(f)) < 1e-9:
            return f"{int(round(f)):,}".replace(",", ".")
        return f"{f:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return str(val)


def safe_p(text: Any) -> str:
    return escape(str(text or "")).replace("\n", "<br/>")


class NumberedCanvas(canvas.Canvas):
    """Canvas com paginação real 'Página X de Y' e metadados do DATA AI AGENT."""

    def __init__(self, *args: Any, report_meta: Optional[Dict[str, str]] = None, **kwargs: Any):
        super().__init__(*args, **kwargs)
        self._saved_page_states: List[Dict[str, Any]] = []
        self._meta = report_meta or {}

    def showPage(self) -> None:
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self) -> None:
        total_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self._draw_chrome(total_pages)
            super().showPage()
        super().save()

    def _draw_chrome(self, total_pages: int) -> None:
        page_num = self._pageNumber
        w, h = A4

        if page_num == 1:
            # Rodapé sutil da capa
            self.setStrokeColor(C_CYAN_BRIGHT)
            self.setLineWidth(1.5)
            self.line(2 * cm, 2.0 * cm, w - 2 * cm, 2.0 * cm)
            self.setFillColor(colors.HexColor("#A0A5B0"))
            self.setFont("Helvetica", 8)
            self.drawString(2 * cm, 1.35 * cm, "DATA AI AGENT  ·  Relatório Executivo gerado sobre dados reais")
            self.drawRightString(w - 2 * cm, 1.35 * cm, f"Página {page_num} de {total_pages}")
            return

        # Cabeçalho das páginas internas
        self.setFillColor(C_DARK)
        self.rect(0, h - 1.45 * cm, w, 1.45 * cm, stroke=0, fill=1)
        self.setFillColor(C_CYAN_BRIGHT)
        self.rect(0, h - 1.52 * cm, w, 0.07 * cm, stroke=0, fill=1)

        # Mini logotipo vetorial
        self.setStrokeColor(C_CYAN_BRIGHT)
        self.setLineWidth(1.4)
        self.line(1.8 * cm, h - 0.95 * cm, 2.0 * cm, h - 0.55 * cm)
        self.line(2.0 * cm, h - 0.55 * cm, 2.2 * cm, h - 0.80 * cm)
        self.line(2.2 * cm, h - 0.80 * cm, 2.45 * cm, h - 0.45 * cm)

        self.setFillColor(colors.white)
        self.setFont("Helvetica-Bold", 9)
        self.drawString(2.7 * cm, h - 0.85 * cm, "DATA AI")
        self.setFillColor(C_CYAN_BRIGHT)
        self.drawString(4.15 * cm, h - 0.85 * cm, "AGENT")

        self.setFillColor(colors.HexColor("#C6CBD6"))
        self.setFont("Helvetica", 8)
        title_short = self._meta.get("title", "Relatório Executivo")[:58]
        self.drawRightString(w - 1.8 * cm, h - 0.85 * cm, title_short)

        # Rodapé das páginas internas
        self.setStrokeColor(C_BORDER)
        self.setLineWidth(0.6)
        self.line(1.8 * cm, 1.5 * cm, w - 1.8 * cm, 1.5 * cm)
        self.setFillColor(C_MUTED)
        self.setFont("Helvetica", 7.5)
        footer_left = f"Base: {self._meta.get('datasetName', '—')}  ·  {self._meta.get('analysisDate', '')}"
        self.drawString(1.8 * cm, 1.0 * cm, footer_left[:85])
        self.drawRightString(w - 1.8 * cm, 1.0 * cm, f"Página {page_num} de {total_pages}")


def _build_bar_drawing(chart: Dict[str, Any], width: float = 490, height: float = 178) -> Optional[Drawing]:
    pts = (chart.get("data") or [])[:10]
    if not pts:
        return None
    d = Drawing(width, height)
    d.add(Rect(0, 0, width, height, fillColor=colors.HexColor("#0F121D"), strokeColor=colors.HexColor("#22273A"), strokeWidth=0.6, rx=6, ry=6))
    d.add(String(14, height - 18, str(chart.get("title", ""))[:68], fontName="Helvetica-Bold", fontSize=9.5, fillColor=colors.white))

    plot_x = 54.0
    plot_y = 34.0
    plot_w = width - 74.0
    plot_h = height - 66.0
    vals = [float(p.get("primary") or 0) for p in pts]
    v_min = min(0.0, min(vals))
    v_max = max(vals) * 1.15 if max(vals) > 0 else 10.0
    v_span = max(1e-9, v_max - v_min)

    # Linhas de grade horizontais e rótulos Y
    for gi in range(4):
        frac = gi / 3.0
        gy = plot_y + frac * plot_h
        gv = v_min + frac * v_span
        d.add(Line(plot_x, gy, plot_x + plot_w, gy, strokeColor=colors.HexColor("#222638"), strokeWidth=0.5))
        d.add(String(plot_x - 6, gy - 2.5, fmt_num(gv)[:10], fontName="Helvetica", fontSize=6.2, fillColor=colors.HexColor("#8B93A7"), textAnchor="end"))

    slot = plot_w / len(pts)
    bar_w = min(34.0, slot * 0.62)
    base_y = plot_y + ((0.0 - v_min) / v_span) * plot_h

    for i, p in enumerate(pts):
        v = float(p.get("primary") or 0)
        bx = plot_x + i * slot + (slot - bar_w) / 2.0
        by_top = plot_y + ((v - v_min) / v_span) * plot_h
        y0 = min(base_y, by_top)
        bh = max(1.0, abs(by_top - base_y))
        d.add(Rect(bx, y0, bar_w, bh, fillColor=C_CYAN_BRIGHT if i % 2 == 0 else colors.HexColor("#38BDF8"), strokeColor=None, rx=2, ry=2))
        lbl = str(p.get("label", ""))[:10]
        d.add(String(bx + bar_w / 2.0, plot_y - 12, lbl, fontName="Helvetica", fontSize=6.1, fillColor=colors.HexColor("#C6CBD6"), textAnchor="middle"))

    return d


def _build_line_drawing(chart: Dict[str, Any], width: float = 490, height: float = 178) -> Optional[Drawing]:
    pts = (chart.get("data") or [])[:18]
    if len(pts) < 2:
        return None
    d = Drawing(width, height)
    d.add(Rect(0, 0, width, height, fillColor=colors.HexColor("#0F121D"), strokeColor=colors.HexColor("#22273A"), strokeWidth=0.6, rx=6, ry=6))
    d.add(String(14, height - 18, str(chart.get("title", ""))[:68], fontName="Helvetica-Bold", fontSize=9.5, fillColor=colors.white))

    plot_x = 54.0
    plot_y = 34.0
    plot_w = width - 74.0
    plot_h = height - 66.0
    vals = [float(p.get("primary") or 0) for p in pts]
    v_min = min(0.0, min(vals) * 0.9)
    v_max = max(vals) * 1.15 if max(vals) > 0 else 10.0
    v_span = max(1e-9, v_max - v_min)

    for gi in range(4):
        frac = gi / 3.0
        gy = plot_y + frac * plot_h
        gv = v_min + frac * v_span
        d.add(Line(plot_x, gy, plot_x + plot_w, gy, strokeColor=colors.HexColor("#222638"), strokeWidth=0.5))
        d.add(String(plot_x - 6, gy - 2.5, fmt_num(gv)[:10], fontName="Helvetica", fontSize=6.2, fillColor=colors.HexColor("#8B93A7"), textAnchor="end"))

    coords: List[float] = []
    step_x = plot_w / max(1, len(pts) - 1)
    label_stride = max(1, len(pts) // 6)
    for i, p in enumerate(pts):
        px = plot_x + i * step_x
        py = plot_y + ((float(p.get("primary") or 0) - v_min) / v_span) * plot_h
        coords.extend([px, py])
        if i % label_stride == 0 or i == len(pts) - 1:
            d.add(String(px, plot_y - 12, str(p.get("label", ""))[:10], fontName="Helvetica", fontSize=6.1, fillColor=colors.HexColor("#C6CBD6"), textAnchor="middle"))

    d.add(PolyLine(coords, strokeColor=C_CYAN_BRIGHT, strokeWidth=2.0))
    for i in range(0, len(coords), 2):
        d.add(Circle(coords[i], coords[i + 1], 2.8, fillColor=C_CYAN_BRIGHT, strokeColor=colors.HexColor("#0F121D"), strokeWidth=0.8))
    return d


def _build_pie_drawing(chart: Dict[str, Any], width: float = 490, height: float = 178) -> Optional[Drawing]:
    pts = (chart.get("data") or [])[:6]
    vals = [max(0.0, float(p.get("primary") or 0)) for p in pts]
    total = sum(vals)
    if not pts or total <= 0:
        return None
    d = Drawing(width, height)
    d.add(Rect(0, 0, width, height, fillColor=colors.HexColor("#0F121D"), strokeColor=colors.HexColor("#22273A"), strokeWidth=0.6, rx=6, ry=6))
    d.add(String(14, height - 18, str(chart.get("title", ""))[:68], fontName="Helvetica-Bold", fontSize=9.5, fillColor=colors.white))

    cx, cy, r_out, r_in = 112.0, 82.0, 56.0, 31.0
    angle = 90.0
    for i, v in enumerate(vals):
        sweep = (v / total) * 360.0
        if sweep <= 0.1:
            continue
        end_angle = angle - sweep
        d.add(Wedge(cx, cy, r_out, end_angle, angle, fillColor=colors.HexColor(SERIES_HEX[i % len(SERIES_HEX)]), strokeColor=colors.HexColor("#0F121D"), strokeWidth=1.0))
        angle = end_angle
    # Miolo rosca
    d.add(Circle(cx, cy, r_in, fillColor=colors.HexColor("#0F121D"), strokeColor=None))

    y_leg = height - 48
    for i, p in enumerate(pts):
        col = colors.HexColor(SERIES_HEX[i % len(SERIES_HEX)])
        pct = (vals[i] / total * 100.0) if total > 0 else 0
        d.add(Rect(218, y_leg, 8, 8, fillColor=col, strokeColor=None))
        label = f"{str(p.get('label', ''))[:24]}  —  {fmt_num(vals[i])} ({pct:.1f}%)"
        d.add(String(234, y_leg + 1, label, fontName="Helvetica", fontSize=8, fillColor=colors.HexColor("#E2E6F0")))
        y_leg -= 18
    return d


def _styled_table(headers: List[str], rows: List[List[Any]], col_widths: Optional[List[float]] = None) -> Table:
    data = [[Paragraph(f"<b>{safe_p(h)}</b>", ParagraphStyle("th", fontName="Helvetica-Bold", fontSize=8, textColor=colors.white)) for h in headers]]
    for r in rows:
        data.append([
            Paragraph(
                safe_p(fmt_num(c) if isinstance(c, (int, float)) else c),
                ParagraphStyle(
                    "td",
                    fontName="Helvetica",
                    fontSize=7.8,
                    textColor=C_TEXT,
                    alignment=2 if isinstance(c, (int, float)) else 0,
                ),
            )
            for c in r
        ])
    t = Table(data, colWidths=col_widths, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), C_SURFACE),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("LINEBELOW", (0, 0), (-1, 0), 1.4, C_CYAN_BRIGHT),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, C_ZEBRA]),
        ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    return t


def _draw_cover_bg(canv: canvas.Canvas, doc: Any) -> None:
    w, h = A4
    canv.saveState()
    canv.setFillColor(C_DARK)
    canv.rect(0, 0, w, h, stroke=0, fill=1)
    # Faixas geométricas sutis da identidade DATA AI AGENT
    canv.setFillColor(colors.HexColor("#111524"))
    canv.rect(0, h - 10.5 * cm, w, 10.5 * cm, stroke=0, fill=1)
    canv.setFillColor(C_CYAN_BRIGHT)
    canv.rect(0, h - 10.62 * cm, w * 0.65, 0.12 * cm, stroke=0, fill=1)
    canv.setFillColor(C_VIOLET)
    canv.rect(w * 0.65, h - 10.62 * cm, w * 0.35, 0.12 * cm, stroke=0, fill=1)
    # Logotipo vetorial na capa
    canv.setStrokeColor(C_CYAN_BRIGHT)
    canv.setLineWidth(2.4)
    canv.line(2 * cm, h - 2.9 * cm, 2.35 * cm, h - 2.2 * cm)
    canv.line(2.35 * cm, h - 2.2 * cm, 2.7 * cm, h - 2.6 * cm)
    canv.line(2.7 * cm, h - 2.6 * cm, 3.15 * cm, h - 2.0 * cm)
    canv.setFillColor(colors.white)
    canv.setFont("Helvetica-Bold", 14)
    canv.drawString(3.55 * cm, h - 2.65 * cm, "DATA AI")
    canv.setFillColor(C_CYAN_BRIGHT)
    canv.drawString(5.75 * cm, h - 2.65 * cm, "AGENT")
    canv.restoreState()


def export_pdf(report: Dict[str, Any], out_path: str) -> None:
    meta = {
        "title": str(report.get("title") or "Relatório Executivo"),
        "datasetName": str(report.get("datasetName") or "—"),
        "analysisDate": str(report.get("analysisDateLabel") or ""),
    }

    doc = BaseDocTemplate(
        out_path,
        pagesize=A4,
        leftMargin=1.8 * cm,
        rightMargin=1.8 * cm,
        topMargin=2.1 * cm,
        bottomMargin=2.0 * cm,
        title=meta["title"],
        author="DATA AI AGENT",
    )

    cover_frame = Frame(2.0 * cm, 2.5 * cm, A4[0] - 4.0 * cm, A4[1] - 6.2 * cm, id="cover")
    body_frame = Frame(1.8 * cm, 1.9 * cm, A4[0] - 3.6 * cm, A4[1] - 3.9 * cm, id="body")
    doc.addPageTemplates([
        PageTemplate(id="Cover", frames=[cover_frame], onPage=_draw_cover_bg),
        PageTemplate(id="Body", frames=[body_frame]),
    ])

    styles = getSampleStyleSheet()
    s_cover_kicker = ParagraphStyle("ck", fontName="Helvetica-Bold", fontSize=10, textColor=C_CYAN_BRIGHT, spaceAfter=10)
    s_cover_title = ParagraphStyle("ct", fontName="Helvetica-Bold", fontSize=26, leading=32, textColor=colors.white, spaceAfter=12)
    s_cover_sub = ParagraphStyle("cs", fontName="Helvetica", fontSize=12, leading=18, textColor=colors.HexColor("#C6CBD6"), spaceAfter=30)
    s_cover_lbl = ParagraphStyle("cl", fontName="Helvetica-Bold", fontSize=8.5, textColor=colors.HexColor("#7C8292"))
    s_cover_val = ParagraphStyle("cv", fontName="Helvetica", fontSize=10.5, textColor=colors.white)

    s_h2 = ParagraphStyle("h2", fontName="Helvetica-Bold", fontSize=13, leading=17, textColor=C_DARK, spaceBefore=14, spaceAfter=6)
    s_h3 = ParagraphStyle("h3", fontName="Helvetica-Bold", fontSize=10, leading=14, textColor=C_SURFACE, spaceBefore=8, spaceAfter=4)
    s_body = ParagraphStyle("bd", fontName="Helvetica", fontSize=9.3, leading=14.2, textColor=C_TEXT, spaceAfter=6)
    s_bullet = ParagraphStyle("bl", fontName="Helvetica", fontSize=9.0, leading=13.5, textColor=C_TEXT, leftIndent=12, spaceAfter=3)
    s_note = ParagraphStyle("nt", fontName="Helvetica-Oblique", fontSize=8.3, leading=12.5, textColor=C_MUTED, spaceAfter=6)

    story: List[Any] = []

    # ---- CAPA EXECUTIVA ----
    story.append(Spacer(1, 1.8 * cm))
    story.append(Paragraph("RELATÓRIO EXECUTIVO DE INTELIGÊNCIA DE DADOS", s_cover_kicker))
    story.append(Paragraph(safe_p(report.get("title") or "Análise Executiva"), s_cover_title))
    story.append(Paragraph(safe_p(report.get("category") or "Business Intelligence & Analytics"), s_cover_sub))

    ds_info = report.get("datasetInfo") or {}
    cover_rows = [
        [Paragraph("DATA DA ANÁLISE", s_cover_lbl), Paragraph(safe_p(report.get("analysisDateLabel") or "—"), s_cover_val)],
        [Paragraph("BASE UTILIZADA", s_cover_lbl), Paragraph(safe_p(f"{ds_info.get('name', report.get('datasetName', '—'))} ({ds_info.get('sourceType', '—').upper()} · {ds_info.get('sizeLabel', '—')})"), s_cover_val)],
        [Paragraph("DIMENSÃO DA BASE", s_cover_lbl), Paragraph(safe_p(f"{fmt_num(ds_info.get('rowCount', 0))} registros · {fmt_num(ds_info.get('columnCount', 0))} colunas · qualidade {fmt_num(ds_info.get('qualityScore', 0))}%"), s_cover_val)],
        [Paragraph("RESPONSÁVEL", s_cover_lbl), Paragraph(safe_p(report.get("author") or "DATA AI AGENT"), s_cover_val)],
        [Paragraph("GRAU DE EVIDÊNCIA", s_cover_lbl), Paragraph(safe_p(str(report.get("confidenceLevel") or "moderada").capitalize()), s_cover_val)],
    ]
    ct = Table(cover_rows, colWidths=[4.8 * cm, 12.0 * cm])
    ct.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#141826")),
        ("LINEBELOW", (0, 0), (-1, -2), 0.5, colors.HexColor("#23293E")),
        ("BOX", (0, 0), (-1, -1), 0.8, colors.HexColor("#2B324B")),
        ("TOPPADDING", (0, 0), (-1, -1), 10),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
        ("LEFTPADDING", (0, 0), (-1, -1), 12),
        ("RIGHTPADDING", (0, 0), (-1, -1), 12),
    ]))
    story.append(Spacer(1, 3.0 * cm))
    story.append(ct)
    story.append(Spacer(1, 2.0 * cm))
    story.append(Paragraph(
        safe_p("Todos os indicadores, tabelas, gráficos, tendências e anomalias neste documento foram calculados diretamente sobre os dados reais processados pelo DATA AI AGENT."),
        ParagraphStyle("disc", fontName="Helvetica", fontSize=8.5, leading=13, textColor=colors.HexColor("#8B93A7")),
    ))

    story.append(NextPageTemplate("Body"))
    story.append(PageBreak())

    def section_header(num: str, label: str) -> Paragraph:
        return Paragraph(f"<font color='{HEX_CYAN}'><b>{num}.</b></font>  {safe_p(label)}", s_h2)

    # 1. Resumo Executivo
    story.append(section_header("1", "Resumo Executivo"))
    story.append(Paragraph(safe_p(report.get("executiveSummary") or "—"), s_body))
    if report.get("dataLimitations"):
        lim_tbl = Table(
            [[Paragraph(f"<b>Nota de transparência e limites dos dados:</b> {safe_p(report['dataLimitations'])}", ParagraphStyle("lim", fontName="Helvetica", fontSize=8.5, leading=13, textColor=C_TEXT))]],
            colWidths=[A4[0] - 3.6 * cm],
        )
        lim_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), C_WARN_BG),
            ("BOX", (0, 0), (-1, -1), 0.8, C_VIOLET),
            ("TOPPADDING", (0, 0), (-1, -1), 8),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
            ("LEFTPADDING", (0, 0), (-1, -1), 10),
            ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ]))
        story.append(Spacer(1, 4))
        story.append(lim_tbl)

    # 2. Indicadores Principais
    story.append(section_header("2", "Indicadores Principais"))
    metrics = report.get("metrics") or []
    if metrics:
        m_cells = []
        row_buf = []
        for m in metrics:
            cell = [
                Paragraph(safe_p(m.get("label", "")), ParagraphStyle("ml", fontName="Helvetica", fontSize=7.5, textColor=C_MUTED)),
                Paragraph(safe_p(m.get("value", "—")), ParagraphStyle("mv", fontName="Helvetica-Bold", fontSize=14, textColor=C_DARK)),
                Paragraph(safe_p(m.get("delta", "")), ParagraphStyle("md", fontName="Helvetica", fontSize=7.2, textColor=C_CYAN)),
            ]
            row_buf.append(cell)
            if len(row_buf) == 3:
                m_cells.append(row_buf)
                row_buf = []
        if row_buf:
            while len(row_buf) < 3:
                row_buf.append([Paragraph("", s_note)])
            m_cells.append(row_buf)
        col_w = (A4[0] - 3.6 * cm) / 3.0
        mt = Table(m_cells, colWidths=[col_w] * 3)
        mt.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), C_ZEBRA),
            ("GRID", (0, 0), (-1, -1), 0.6, colors.white),
            ("BOX", (0, 0), (-1, -1), 0.6, C_BORDER),
            ("TOPPADDING", (0, 0), (-1, -1), 8),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
            ("LEFTPADDING", (0, 0), (-1, -1), 10),
            ("RIGHTPADDING", (0, 0), (-1, -1), 10),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ]))
        story.append(mt)

    # 3. Gráficos & Comparações
    charts = report.get("charts") or {}
    story.append(section_header("3", "Gráficos e Comparações"))
    if charts.get("categoryBar"):
        drw = _build_bar_drawing(charts["categoryBar"])
        if drw:
            story.append(KeepTogether([drw, Spacer(1, 8)]))
    if charts.get("trend"):
        drw = _build_line_drawing(charts["trend"])
        if drw:
            story.append(KeepTogether([drw, Spacer(1, 8)]))
    if charts.get("regionPie"):
        drw = _build_pie_drawing(charts["regionPie"])
        if drw:
            story.append(KeepTogether([drw, Spacer(1, 8)]))

    # 4. Tabelas Analíticas
    tables = report.get("tables") or []
    if tables:
        story.append(section_header("4", "Tabelas Consolidadas"))
        for tbl in tables:
            cols = tbl.get("columns") or []
            rows = (tbl.get("rows") or [])[:15]
            if not cols or not rows:
                continue
            cw = (A4[0] - 3.6 * cm) / len(cols)
            story.append(KeepTogether([
                Paragraph(safe_p(tbl.get("title") or "Tabela"), s_h3),
                _styled_table(cols, rows, [cw] * len(cols)),
                Spacer(1, 8),
            ]))

    # 5. Tendências & Comparativos (texto)
    story.append(section_header("5", "Comparações e Tendências"))
    story.append(Paragraph(f"<b>Comparações:</b> {safe_p(report.get('comparisonsSummary') or 'Sem dados comparativos suficientes na base.')}", s_body))
    story.append(Paragraph(f"<b>Tendências:</b> {safe_p(report.get('trendsSummary') or 'Sem coluna temporal suficiente para análise de tendência.')}", s_body))

    # 6. Anomalias
    story.append(section_header("6", "Anomalias e Outliers"))
    story.append(Paragraph(safe_p(report.get("anomaliesSummary") or "Nenhuma anomalia identificada."), s_body))
    anomalies = report.get("anomalies") or {}
    anom_samples = anomalies.get("samples") or []
    if anom_samples:
        headers = ["Registro", "Referência", "Data", "Valor", "Z-score", "Desvio"]
        rows = [[f"#{a.get('rowIndex')}", a.get("label", "—"), a.get("date") or "—", a.get("value", 0), a.get("zScore", 0), a.get("direction", "—")] for a in anom_samples[:8]]
        story.append(_styled_table(headers, rows, [1.8 * cm, 4.4 * cm, 2.8 * cm, 3.0 * cm, 2.0 * cm, 3.4 * cm]))

    # 7. Principais Descobertas
    story.append(section_header("7", "Principais Descobertas"))
    for item in (report.get("keyFindings") or report.get("highlights") or []):
        story.append(Paragraph(f"•  {safe_p(item)}", s_bullet))

    # 8. Conclusões e Recomendações Prudentes
    story.append(section_header("8", "Conclusões"))
    story.append(Paragraph(safe_p(report.get("conclusions") or "—"), s_body))
    recs = report.get("recommendations") or []
    if recs:
        story.append(Paragraph("Próximos passos sugeridos (sujeitos à validação dos dados):", s_h3))
        for r in recs:
            story.append(Paragraph(f"•  {safe_p(r)}", s_bullet))

    doc.build(
        story,
        canvasmaker=lambda *args, **kwargs: NumberedCanvas(*args, report_meta=meta, **kwargs),
    )


def _auto_fit_ws(ws: Any) -> None:
    for col in ws.columns:
        max_len = 0
        letter = get_column_letter(col[0].column)
        for cell in col:
            val = "" if cell.value is None else str(cell.value)
            max_len = max(max_len, min(len(val), 48))
        ws.column_dimensions[letter].width = max(12, max_len + 4)


def export_excel(report: Dict[str, Any], out_path: str) -> None:
    wb = openpyxl.Workbook()
    fill_dark = PatternFill("solid", fgColor="0A0B10")
    fill_hdr = PatternFill("solid", fgColor="141724")
    fill_zebra = PatternFill("solid", fgColor="F4F6FA")
    fill_warn = PatternFill("solid", fgColor="F3F0FF")
    thin = Side(border_style="thin", color="DCE1EB")
    cyan_side = Side(border_style="medium", color="00E5FF")
    border_cell = Border(left=thin, right=thin, top=thin, bottom=thin)
    border_hdr = Border(left=thin, right=thin, top=thin, bottom=cyan_side)

    font_title = Font(name="Calibri", size=16, bold=True, color="FFFFFF")
    font_sub = Font(name="Calibri", size=10, color="00E5FF")
    font_sec = Font(name="Calibri", size=11, bold=True, color="0A0B10")
    font_th = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    font_val = Font(name="Calibri", size=10, color="181B26")

    # ---- ABA 1: Resumo Executivo ----
    ws1 = wb.active
    ws1.title = "Resumo Executivo"
    ws1.merge_cells("A1:D1")
    ws1["A1"] = "DATA AI AGENT — RELATÓRIO EXECUTIVO"
    ws1["A1"].fill = fill_dark
    ws1["A1"].font = font_sub
    ws1["A1"].alignment = Alignment(vertical="center", indent=1)
    ws1.row_dimensions[1].height = 22

    ws1.merge_cells("A2:D2")
    ws1["A2"] = str(report.get("title") or "Relatório Executivo")
    ws1["A2"].fill = fill_dark
    ws1["A2"].font = font_title
    ws1["A2"].alignment = Alignment(vertical="center", indent=1)
    ws1.row_dimensions[2].height = 30

    ds_info = report.get("datasetInfo") or {}
    meta_rows = [
        ("Data da análise", report.get("analysisDateLabel") or "—"),
        ("Base utilizada", f"{ds_info.get('name', report.get('datasetName', '—'))} ({ds_info.get('sourceType', '—').upper()})"),
        ("Registros / Colunas", f"{fmt_num(ds_info.get('rowCount', 0))} registros · {fmt_num(ds_info.get('columnCount', 0))} colunas"),
        ("Qualidade da base", f"{fmt_num(ds_info.get('qualityScore', 0))}%"),
        ("Responsável", report.get("author") or "DATA AI AGENT"),
        ("Grau de evidência", str(report.get("confidenceLevel") or "moderada").capitalize()),
    ]
    r_idx = 4
    for k, v in meta_rows:
        ws1.cell(r_idx, 1, k).font = Font(bold=True, size=10, color="5A6275")
        ws1.merge_cells(start_row=r_idx, start_column=2, end_row=r_idx, end_column=4)
        ws1.cell(r_idx, 2, v).font = font_val
        r_idx += 1

    r_idx += 1
    ws1.cell(r_idx, 1, "RESUMO EXECUTIVO").font = font_sec
    r_idx += 1
    ws1.merge_cells(start_row=r_idx, start_column=1, end_row=r_idx, end_column=4)
    c = ws1.cell(r_idx, 1, str(report.get("executiveSummary") or "—"))
    c.font = font_val
    c.alignment = Alignment(wrap_text=True, vertical="top")
    ws1.row_dimensions[r_idx].height = 66
    r_idx += 2

    ws1.cell(r_idx, 1, "INDICADORES PRINCIPAIS").font = font_sec
    r_idx += 1
    for col_i, h in enumerate(["Indicador", "Valor", "Detalhe / Variação", "Observação"], 1):
        cell = ws1.cell(r_idx, col_i, h)
        cell.fill = fill_hdr
        cell.font = font_th
        cell.border = border_hdr
    r_idx += 1
    for m in (report.get("metrics") or []):
        ws1.cell(r_idx, 1, m.get("label", "")).border = border_cell
        ws1.cell(r_idx, 2, m.get("value", "")).border = border_cell
        ws1.cell(r_idx, 3, m.get("delta", "")).border = border_cell
        ws1.cell(r_idx, 4, "Calculado sobre dados reais").border = border_cell
        r_idx += 1

    r_idx += 1
    for heading, items in [
        ("PRINCIPAIS DESCOBERTAS", report.get("keyFindings") or report.get("highlights") or []),
        ("CONCLUSÕES", [report.get("conclusions") or "—"]),
        ("PRÓXIMOS PASSOS (SUJEITOS À VALIDAÇÃO)", report.get("recommendations") or []),
    ]:
        ws1.cell(r_idx, 1, heading).font = font_sec
        r_idx += 1
        for item in items:
            ws1.merge_cells(start_row=r_idx, start_column=1, end_row=r_idx, end_column=4)
            cell = ws1.cell(r_idx, 1, f"• {item}")
            cell.alignment = Alignment(wrap_text=True)
            cell.font = font_val
            r_idx += 1
        r_idx += 1

    if report.get("dataLimitations"):
        ws1.merge_cells(start_row=r_idx, start_column=1, end_row=r_idx, end_column=4)
        c = ws1.cell(r_idx, 1, f"Limites dos dados: {report['dataLimitations']}")
        c.fill = fill_warn
        c.font = Font(italic=True, size=9.5, color="181B26")
        c.alignment = Alignment(wrap_text=True)
        ws1.row_dimensions[r_idx].height = 40

    ws1.column_dimensions["A"].width = 30
    ws1.column_dimensions["B"].width = 22
    ws1.column_dimensions["C"].width = 26
    ws1.column_dimensions["D"].width = 30

    # ---- ABA 2: Tabelas & Comparativos ----
    ws2 = wb.create_sheet("Tabelas e Comparativos")
    r_idx = 1
    for tbl in (report.get("tables") or []):
        cols = tbl.get("columns") or []
        rows = tbl.get("rows") or []
        if not cols or not rows:
            continue
        ws2.cell(r_idx, 1, str(tbl.get("title") or "Tabela")).font = font_sec
        r_idx += 1
        start_tbl = r_idx
        for ci, h in enumerate(cols, 1):
            cell = ws2.cell(r_idx, ci, h)
            cell.fill = fill_hdr
            cell.font = font_th
            cell.border = border_hdr
        r_idx += 1
        for ri, row in enumerate(rows):
            for ci, val in enumerate(row, 1):
                cell = ws2.cell(r_idx, ci, val)
                cell.border = border_cell
                if ri % 2 == 1:
                    cell.fill = fill_zebra
            r_idx += 1
        end_tbl = r_idx - 1

        # Gráfico nativo OpenPyXL para a primeira tabela de ranking (2+ colunas)
        if start_tbl == 2 and len(cols) >= 2 and end_tbl > start_tbl:
            bc = BarChart()
            bc.type = "col"
            bc.title = str(tbl.get("title") or "Ranking")
            bc.y_axis.title = str(cols[1])
            data_ref = Reference(ws2, min_col=2, min_row=start_tbl, max_row=min(end_tbl, start_tbl + 12))
            cats_ref = Reference(ws2, min_col=1, min_row=start_tbl + 1, max_row=min(end_tbl, start_tbl + 12))
            bc.add_data(data_ref, titles_from_data=True)
            bc.set_categories(cats_ref)
            bc.series[0].graphicalProperties.solidFill = "00B8D4"
            ws2.add_chart(bc, f"F{start_tbl}")
        r_idx += 2
    _auto_fit_ws(ws2)

    # ---- ABA 3: Tendências ----
    trend_chart = (report.get("charts") or {}).get("trend")
    ws3 = wb.create_sheet("Tendências")
    ws3.cell(1, 1, "EVOLUÇÃO TEMPORAL").font = font_sec
    ws3.merge_cells("A2:D2")
    ws3["A2"] = str(report.get("trendsSummary") or "Sem coluna de data disponível.")
    ws3["A2"].alignment = Alignment(wrap_text=True)
    if trend_chart and trend_chart.get("data"):
        ws3.cell(4, 1, "Período").fill = fill_hdr
        ws3.cell(4, 1).font = font_th
        ws3.cell(4, 2, trend_chart.get("primaryLabel", "Valor")).fill = fill_hdr
        ws3.cell(4, 2).font = font_th
        for i, p in enumerate(trend_chart["data"], start=5):
            ws3.cell(i, 1, p.get("label", "")).border = border_cell
            ws3.cell(i, 2, p.get("primary", 0)).border = border_cell
        lc = LineChart()
        lc.title = str(trend_chart.get("title") or "Tendência")
        data_ref = Reference(ws3, min_col=2, min_row=4, max_row=4 + len(trend_chart["data"]))
        cats_ref = Reference(ws3, min_col=1, min_row=5, max_row=4 + len(trend_chart["data"]))
        lc.add_data(data_ref, titles_from_data=True)
        lc.set_categories(cats_ref)
        lc.series[0].graphicalProperties.line.solidFill = "00B8D4"
        ws3.add_chart(lc, "D4")
    _auto_fit_ws(ws3)

    # ---- ABA 4: Anomalias ----
    ws4 = wb.create_sheet("Anomalias")
    ws4.cell(1, 1, "ANOMALIAS E OUTLIERS DETECTADOS").font = font_sec
    ws4.merge_cells("A2:F2")
    ws4["A2"] = str(report.get("anomaliesSummary") or "Nenhuma anomalia identificada.")
    ws4["A2"].alignment = Alignment(wrap_text=True)
    samples = ((report.get("anomalies") or {}).get("samples")) or []
    if samples:
        for ci, h in enumerate(["Registro", "Referência", "Data", "Valor", "Z-score", "Desvio"], 1):
            cell = ws4.cell(4, ci, h)
            cell.fill = fill_hdr
            cell.font = font_th
            cell.border = border_hdr
        for ri, s in enumerate(samples, start=5):
            vals = [f"#{s.get('rowIndex')}", s.get("label", "—"), s.get("date") or "—", s.get("value", 0), s.get("zScore", 0), s.get("direction", "—")]
            for ci, v in enumerate(vals, 1):
                ws4.cell(ri, ci, v).border = border_cell
    _auto_fit_ws(ws4)

    wb.save(out_path)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--format", required=True, choices=["pdf", "xlsx"])
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    payload = json.loads(sys.stdin.read() or "{}")
    if args.format == "pdf":
        export_pdf(payload, args.output)
    else:
        export_excel(payload, args.output)

    print(json.dumps({"ok": True, "sizeBytes": os.path.getsize(args.output)}))


if __name__ == "__main__":
    if "--worker" in sys.argv:
        from worker_loop import run_worker

        def _worker_argv(payload: Dict[str, Any]) -> List[str]:
            return [
                sys.argv[0],
                "--format",
                str(payload.get("_workerFormat") or "pdf"),
                "--output",
                str(payload.get("_workerOutput") or ""),
            ]

        run_worker(_worker_argv, main)
    else:
        try:
            main()
        except Exception as exc:
            print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
            sys.exit(1)
