from io import BytesIO
from typing import Optional

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .models import DAY_OF_WEEK_ORDER, MEAL_TIME_ORDER
from .services import convert_quantity, get_unit_family, net_to_gross, sort_menu_schedule


def _style_excel_header(ws, row_idx: int, col_count: int, fill_hex: str = "1A365D"):
    fill = PatternFill("solid", fgColor=fill_hex)
    font = Font(bold=True, color="FFFFFF")
    for col in range(1, col_count + 1):
        cell = ws.cell(row=row_idx, column=col)
        cell.fill = fill
        cell.font = font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)


def _autosize_columns(ws):
    for col in ws.columns:
        max_len = 0
        col_letter = col[0].column_letter
        for cell in col:
            val = str(cell.value or "")
            max_len = max(max_len, len(val))
        ws.column_dimensions[col_letter].width = min(max_len + 4, 44)


def _format_range(start_date, end_date) -> str:
    if start_date and end_date:
        return f"{start_date.strftime('%d/%m/%Y')} al {end_date.strftime('%d/%m/%Y')}"
    if start_date:
        return f"Desde {start_date.strftime('%d/%m/%Y')}"
    if end_date:
        return f"Hasta {end_date.strftime('%d/%m/%Y')}"
    return "Ciclo completo del menú"


# ============================================================
# 1. LISTA DE COMPRAS (EXCEL Y PDF) - PESO BRUTO + COSTOS OPCIONALES
# ============================================================
def build_groceries_excel(data: dict, hide_costs: bool = False) -> BytesIO:
    wb = Workbook()
    ws = wb.active
    ws.title = "Lista de Compras"

    menus_str = ", ".join(data.get("menus_included") or [data["menu_name"]])
    rango_str = _format_range(data.get("start_date"), data.get("end_date"))
    filtro_str = (data.get("supply_type_filter") or "all").upper()

    ws.append(["CONSOLIDADO DE COMPRAS DE VÍVERES (PESO BRUTO)"])
    ws["A1"].font = Font(bold=True, size=14, color="1A365D")
    ws.append([f"Menú(s): {menus_str}"])
    ws.append([f"Periodo: {rango_str}  |  Filtro: {filtro_str}"])
    ws.append([])

    headers = [
        "Tipo",
        "Categoría",
        "Insumo",
        "% PC",
        "Peso Neto (Consumo)",
        "Peso Bruto (Compra)",
        "Unidad",
    ]
    if not hide_costs:
        headers.append("Costo Estimado (S/.)")
    headers.append("Menús Origen")

    ws.append(headers)
    _style_excel_header(ws, 5, len(headers), fill_hex="1A365D")

    for item in data.get("items", []):
        row = [
            "Fresco" if item["supply_type"] == "fresco" else "Seco",
            item.get("category") or "General",
            item["food_name"],
            item["edible_portion"],
            item["net_quantity"],
            item["total_quantity"],
            item["unit"],
        ]
        if not hide_costs:
            row.append(item["estimated_cost"])
        row.append(", ".join(item.get("source_menus") or []))
        ws.append(row)

    if not hide_costs:
        ws.append([])
        total_row = ws.max_row + 1
        ws.cell(row=total_row, column=7, value="TOTAL ESTIMADO (S/.)").font = Font(bold=True)
        ws.cell(row=total_row, column=8, value=data.get("total_menu_cost", 0)).font = Font(bold=True)

    _autosize_columns(ws)
    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


def build_groceries_pdf(data: dict, hide_costs: bool = False) -> BytesIO:
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        rightMargin=24,
        leftMargin=24,
        topMargin=24,
        bottomMargin=24,
    )
    styles = getSampleStyleSheet()
    elements = []

    menus_str = ", ".join(data.get("menus_included") or [data["menu_name"]])
    rango_str = _format_range(data.get("start_date"), data.get("end_date"))
    filtro_str = (data.get("supply_type_filter") or "all").upper()

    elements.append(Paragraph("<b>CONSOLIDADO DE COMPRAS DE VÍVERES (PESO BRUTO)</b>", styles["Title"]))
    elements.append(Paragraph(f"<b>Menú(s):</b> {menus_str}", styles["Normal"]))
    elements.append(
        Paragraph(
            f"<b>Periodo:</b> {rango_str} &nbsp;&nbsp;|&nbsp;&nbsp; <b>Filtro:</b> {filtro_str}",
            styles["Normal"],
        )
    )
    elements.append(Spacer(1, 12))

    header_row = ["Tipo", "Categoría", "Insumo", "% PC", "Peso Neto", "Peso Bruto (Compra)"]
    if not hide_costs:
        header_row.append("Costo (S/.)")
    rows = [header_row]

    for item in data.get("items", []):
        row = [
            "Fresco" if item["supply_type"] == "fresco" else "Seco",
            item.get("category") or "General",
            Paragraph(item["food_name"], styles["Normal"]),
            f"{item['edible_portion']:.0f}%",
            f"{item['net_quantity']:,.3f} {item['unit']}",
            f"{item['total_quantity']:,.3f} {item['unit']}",
        ]
        if not hide_costs:
            row.append(f"S/. {item['estimated_cost']:,.2f}")
        rows.append(row)

    if hide_costs:
        col_widths = [60, 125, 285, 55, 115, 125]
        table_style = [
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1A365D")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("ALIGN", (3, 1), (-1, -1), "RIGHT"),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
        ]
    else:
        rows.append([
            "",
            "",
            "",
            "",
            "",
            "TOTAL ESTIMADO:",
            f"S/. {data.get('total_menu_cost', 0):,.2f}",
        ])
        col_widths = [60, 110, 240, 50, 95, 115, 95]
        table_style = [
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1A365D")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("ALIGN", (3, 1), (-1, -1), "RIGHT"),
            ("GRID", (0, 0), (-1, -2), 0.4, colors.grey),
            ("ROWBACKGROUNDS", (0, 1), (-1, -2), [colors.white, colors.HexColor("#F8FAFC")]),
            ("FONTNAME", (5, -1), (-1, -1), "Helvetica-Bold"),
            ("BACKGROUND", (5, -1), (-1, -1), colors.HexColor("#E2E8F0")),
        ]

    table = Table(rows, repeatRows=1, colWidths=col_widths)
    table.setStyle(TableStyle(table_style))
    elements.append(table)

    doc.build(elements)
    buf.seek(0)
    return buf


# ============================================================
# 2. REPORTE NUTRICIONAL Y PRESUPUESTAL (EXCEL Y PDF)
# ============================================================
def build_adequacy_excel(report: dict) -> BytesIO:
    wb = Workbook()
    ws = wb.active
    ws.title = "Adecuación Nutricional"

    rango_str = _format_range(report.get("start_date"), report.get("end_date"))
    ws.append(["REPORTE DE ADECUACIÓN NUTRICIONAL Y PRESUPUESTO DIARIO POR COMENSAL"])
    ws["A1"].font = Font(bold=True, size=13, color="14532D")
    ws.append([f"Menú: {report['menu_name']}  |  Dieta: {report['diet_type']}  |  Vigencia: {rango_str}"])
    ws.append([
        f"Meta Calórica: {report['target_calories']} kcal/día  |  "
        f"Tope Presupuestal: S/. {report['daily_budget_limit']:.2f}/día  |  "
        f"Estado Presupuesto: {report['budget_status']}"
    ])
    ws.append([])

    headers = [
        "Día",
        "Tiempos Programados",
        "Energía (kcal)",
        "Adecuación (%)",
        "Estado Nutricional",
        "Proteínas (g)",
        "Carbohidratos (g)",
        "Grasas (g)",
        "Fibra (g)",
        "Sodio (mg)",
        "Costo/Comensal (S/.)",
        "Estado Presupuesto",
    ]
    ws.append(headers)
    _style_excel_header(ws, 5, len(headers), fill_hex="14532D")

    red_fill = PatternFill("solid", fgColor="FEE2E2")
    for day in report.get("daily_breakdown", []):
        nut = day["nutrition"]
        ws.append([
            day["day_of_week"],
            ", ".join(day["meal_times"]),
            day["total_calories"],
            day["adequacy_percentage"],
            day["status"],
            nut["protein"],
            nut["carbohydrates"],
            nut["fats"],
            nut["fiber"],
            nut["sodium"],
            day["cost_per_diner"],
            day["budget_status"],
        ])
        if day["is_over_budget"]:
            for col in range(1, len(headers) + 1):
                ws.cell(row=ws.max_row, column=col).fill = red_fill

    avg_nut = report.get("total_nutrition", {})
    ws.append([
        "PROMEDIO DIARIO",
        f"{report.get('planned_days', 0)} días",
        report["total_calories"],
        report["adequacy_percentage"],
        report["status"],
        avg_nut.get("protein", 0),
        avg_nut.get("carbohydrates", 0),
        avg_nut.get("fats", 0),
        avg_nut.get("fiber", 0),
        avg_nut.get("sodium", 0),
        report["average_daily_cost_per_diner"],
        report["budget_status"],
    ])
    for col in range(1, len(headers) + 1):
        ws.cell(row=ws.max_row, column=col).font = Font(bold=True)

    _autosize_columns(ws)
    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


def build_adequacy_pdf(report: dict) -> BytesIO:
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        rightMargin=24,
        leftMargin=24,
        topMargin=24,
        bottomMargin=24,
    )
    styles = getSampleStyleSheet()
    elements = []

    rango_str = _format_range(report.get("start_date"), report.get("end_date"))
    elements.append(Paragraph("<b>REPORTE NUTRICIONAL Y PRESUPUESTAL POR COMENSAL</b>", styles["Title"]))
    elements.append(
        Paragraph(
            f"<b>Menú:</b> {report['menu_name']} &nbsp;|&nbsp; "
            f"<b>Dieta:</b> {report['diet_type']} &nbsp;|&nbsp; "
            f"<b>Vigencia:</b> {rango_str}",
            styles["Normal"],
        )
    )
    elements.append(
        Paragraph(
            f"<b>Meta Calórica:</b> {report['target_calories']} kcal/día &nbsp;|&nbsp; "
            f"<b>Tope Presupuestal:</b> S/. {report['daily_budget_limit']:.2f}/día &nbsp;|&nbsp; "
            f"<b>Estado:</b> {report['budget_status']}",
            styles["Normal"],
        )
    )
    elements.append(Spacer(1, 12))

    rows = [
        [
            "Día",
            "Energía",
            "Adecuación",
            "Prot (g)",
            "Carb (g)",
            "Gras (g)",
            "Fibra (g)",
            "Sodio (mg)",
            "Costo/Comensal",
            "Presupuesto",
        ]
    ]
    for day in report.get("daily_breakdown", []):
        nut = day["nutrition"]
        rows.append([
            day["day_of_week"],
            f"{day['total_calories']:.0f} kcal",
            f"{day['adequacy_percentage']:.1f}% ({day['status']})",
            f"{nut['protein']:.1f}",
            f"{nut['carbohydrates']:.1f}",
            f"{nut['fats']:.1f}",
            f"{nut['fiber']:.1f}",
            f"{nut['sodium']:.0f}",
            f"S/. {day['cost_per_diner']:.2f}",
            "EXCEDIDO" if day["is_over_budget"] else "OK",
        ])

    avg_nut = report.get("total_nutrition", {})
    rows.append([
        "PROMEDIO",
        f"{report['total_calories']:.0f} kcal",
        f"{report['adequacy_percentage']:.1f}% ({report['status']})",
        f"{avg_nut.get('protein', 0):.1f}",
        f"{avg_nut.get('carbohydrates', 0):.1f}",
        f"{avg_nut.get('fats', 0):.1f}",
        f"{avg_nut.get('fiber', 0):.1f}",
        f"{avg_nut.get('sodium', 0):.0f}",
        f"S/. {report['average_daily_cost_per_diner']:.2f}",
        report["budget_status"].upper(),
    ])

    table = Table(rows, repeatRows=1, colWidths=[72, 68, 105, 55, 58, 55, 55, 62, 85, 110])
    style = [
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#14532D")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("ALIGN", (1, 1), (-1, -1), "RIGHT"),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
        ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
        ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#ECFDF5")),
    ]
    for idx, day in enumerate(report.get("daily_breakdown", []), start=1):
        if day["is_over_budget"]:
            style.append(("BACKGROUND", (0, idx), (-1, idx), colors.HexColor("#FEE2E2")))
            style.append(("TEXTCOLOR", (9, idx), (9, idx), colors.HexColor("#991B1B")))
            style.append(("FONTNAME", (9, idx), (9, idx), "Helvetica-Bold"))

    table.setStyle(TableStyle(style))
    elements.append(table)

    doc.build(elements)
    buf.seek(0)
    return buf


# ============================================================
# 3. HOJA DE DOSIFICACIÓN PARA COCINEROS (SIN COSTOS)
# ============================================================
def _format_kitchen_qty(amount: float, unit: str) -> str:
    fam = get_unit_family(unit)
    if fam == "mass":
        grams = convert_quantity(amount, unit, "g")
        return f"{grams / 1000.0:.2f} kg" if grams >= 1000 else f"{grams:.0f} g"
    if fam == "volume":
        ml = convert_quantity(amount, unit, "ml")
        return f"{ml / 1000.0:.2f} l" if ml >= 1000 else f"{ml:.0f} ml"
    return f"{amount:g} {unit}"


def build_dosification_pdf(menu, day_filter: Optional[str] = None) -> BytesIO:
    """
    Genera la Hoja de Dosificación para cocina ordenada por día y 5 tiempos de comida.
    Oculta completamente precios, presupuestos y costos.
    """
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        rightMargin=28,
        leftMargin=28,
        topMargin=24,
        bottomMargin=24,
    )
    styles = getSampleStyleSheet()
    meal_style = ParagraphStyle(
        "MealHeader",
        parent=styles["Heading3"],
        textColor=colors.HexColor("#1A365D"),
        spaceBefore=8,
        spaceAfter=4,
    )
    elements = []

    schedule_items = sort_menu_schedule(
        menu.schedule.prefetch_related("recipe__ingredients__food").all()
    )

    by_day = {}
    for mr in schedule_items:
        if day_filter and mr.day_of_week.strip().lower() != day_filter.strip().lower():
            continue
        by_day.setdefault(mr.day_of_week, []).append(mr)

    ordered_days = sorted(by_day.keys(), key=lambda d: DAY_OF_WEEK_ORDER.get(d, 99))

    for idx, day_name in enumerate(ordered_days):
        elements.append(Paragraph("<b>HOJA DE DOSIFICACIÓN PARA COCINA</b>", styles["Title"]))
        elements.append(
            Paragraph(
                f"<b>Menú:</b> {menu.name} &nbsp;|&nbsp; "
                f"<b>Dieta:</b> {menu.diet_type or 'Normal'} &nbsp;|&nbsp; "
                f"<b>Día:</b> {day_name.upper()}",
                styles["Normal"],
            )
        )
        elements.append(Spacer(1, 8))

        day_items = sorted(
            by_day[day_name],
            key=lambda mr: (MEAL_TIME_ORDER.get(mr.meal_time, 99), mr.id or 0),
        )

        for mr in day_items:
            recipe = mr.recipe
            ratio = mr.portions / (recipe.base_portions or 1)

            elements.append(
                Paragraph(
                    f"{mr.meal_time.upper()}: {recipe.name} — <b>({mr.portions} raciones)</b>",
                    meal_style,
                )
            )

            rows = [["Insumo", "Tipo", "% PC", "Peso Bruto (Limpieza)", "Peso Neto (Olla)"]]
            for ing in recipe.ingredients.all():
                food = ing.food
                edible_pct = float(food.edible_portion) if food.edible_portion is not None else 100.0
                net_qty = float(ing.quantity) * ratio
                gross_qty = net_to_gross(net_qty, edible_pct)

                rows.append([
                    Paragraph(food.name, styles["Normal"]),
                    "Fresco" if food.supply_type == "fresco" else "Seco",
                    f"{edible_pct:.0f}%",
                    _format_kitchen_qty(gross_qty, food.unit),
                    _format_kitchen_qty(net_qty, food.unit),
                ])

            t = Table(rows, colWidths=[235, 60, 45, 100, 95])
            t.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#334155")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("ALIGN", (2, 1), (-1, -1), "RIGHT"),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
            ]))
            elements.append(t)

            if recipe.description and recipe.description.strip():
                elements.append(Spacer(1, 4))
                elements.append(
                    Paragraph(f"<b>Preparación:</b> {recipe.description.strip()}", styles["Normal"])
                )

            elements.append(Spacer(1, 8))

        if idx < len(ordered_days) - 1:
            elements.append(PageBreak())

    if not elements:
        elements.append(
            Paragraph("No hay preparaciones programadas para el día seleccionado.", styles["Normal"])
        )

    doc.build(elements)
    buf.seek(0)
    return buf