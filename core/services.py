from datetime import date, timedelta
from typing import List, Optional
from django.db.models import Q

from .models import DAYS_OF_WEEK, DAY_OF_WEEK_ORDER, MEAL_TIME_ORDER, Menu

# --- CONVERSOR DE UNIDADES ---
MASS_FACTORS = {"g": 1.0, "kg": 1000.0, "mg": 0.001}
VOLUME_FACTORS = {"ml": 1.0, "l": 1000.0, "cc": 1.0}
DISCRETE_FACTORS = {"unidad": 1.0, "u": 1.0}
NUTRIENT_KEYS = ("calories", "protein", "carbohydrates", "fats", "fiber", "sodium")


def normalize_unit(unit: str) -> str:
    if not unit:
        return ""
    u = unit.strip().lower()
    if u in ("kilogramo", "kilogramos"):
        return "kg"
    if u in ("gramo", "gramos"):
        return "g"
    if u in ("litro", "litros", "lt"):
        return "l"
    if u in ("mililitro", "mililitros"):
        return "ml"
    return u


def get_unit_family(unit: str) -> str:
    norm = normalize_unit(unit)
    if norm in MASS_FACTORS:
        return "mass"
    if norm in VOLUME_FACTORS:
        return "volume"
    if norm in DISCRETE_FACTORS:
        return "discrete"
    return "unknown"


def convert_quantity(amount: float, from_unit: str, to_unit: str) -> float:
    """Convierte cantidades. Lanza error si son incompatibles (ej. masa a volumen)."""
    norm_from = normalize_unit(from_unit)
    norm_to = normalize_unit(to_unit)

    if norm_from == norm_to:
        return float(amount)

    fam_from = get_unit_family(norm_from)
    fam_to = get_unit_family(norm_to)

    if fam_from != fam_to or fam_from == "unknown":
        raise ValueError(f"No se puede convertir de {from_unit} a {to_unit}.")

    if fam_from == "mass":
        return (amount * MASS_FACTORS[norm_from]) / MASS_FACTORS[norm_to]
    if fam_from == "volume":
        return (amount * VOLUME_FACTORS[norm_from]) / VOLUME_FACTORS[norm_to]
    if fam_from == "discrete":
        return (amount * DISCRETE_FACTORS[norm_from]) / DISCRETE_FACTORS[norm_to]


def net_to_gross(net_qty: float, edible_portion) -> float:
    """Convierte Peso Neto (PN) a Peso Bruto (PB) según % de porción comestible."""
    pct = float(edible_portion) if edible_portion is not None else 100.0
    if pct <= 0 or pct > 100:
        pct = 100.0
    return net_qty / (pct / 100.0)


def _empty_nutrition() -> dict:
    return {k: 0.0 for k in NUTRIENT_KEYS}


def _round_nutrition(data: dict) -> dict:
    return {k: round(data[k], 2) for k in NUTRIENT_KEYS}


def _adequacy_status(adequacy_pct: float, has_meals: bool = True) -> str:
    if not has_meals:
        return "Sin programación"
    if 90 <= adequacy_pct <= 110:
        return "Óptimo"
    if adequacy_pct < 90:
        return "Déficit"
    return "Exceso"


def sort_menu_schedule(schedule_items):
    """Ordena cronológicamente por día de semana y los 5 tiempos de comida."""
    return sorted(
        schedule_items,
        key=lambda mr: (
            DAY_OF_WEEK_ORDER.get(mr.day_of_week, 99),
            MEAL_TIME_ORDER.get(mr.meal_time, 99),
            mr.id or 0,
        ),
    )


# --- CALCULADORA NUTRICIONAL Y DE COSTOS ---
def calculate_recipe_totals(recipe, target_portions: int) -> dict:
    """Calcula costos sobre Peso Bruto y perfil nutricional completo sobre Peso Neto."""
    if recipe.base_portions <= 0:
        raise ValueError("Las porciones base de la receta deben ser mayores a 0.")
    if target_portions <= 0:
        raise ValueError("Las porciones objetivo deben ser mayores a 0.")

    ratio = target_portions / recipe.base_portions
    total_cost = 0.0
    total_nutrition = _empty_nutrition()
    scaled_ingredients = []

    for ing in recipe.ingredients.all():
        food = ing.food
        edible_pct = float(food.edible_portion) if food.edible_portion is not None else 100.0

        net_quantity = float(ing.quantity) * ratio
        gross_quantity = net_to_gross(net_quantity, edible_pct)

        # 1. Costo calculado sobre PESO BRUTO (lo que realmente se compra)
        try:
            qty_in_price_unit = convert_quantity(gross_quantity, food.unit, food.price_unit)
            ing_cost = qty_in_price_unit * float(food.unit_price)
        except ValueError:
            ing_cost = 0.0

        # 2. Nutrientes calculados sobre PESO NETO (porción comestible)
        fam = get_unit_family(food.unit)
        if fam == "mass":
            qty_for_nutrients = convert_quantity(net_quantity, food.unit, "g")
            ref_base = 100.0
        elif fam == "volume":
            qty_for_nutrients = convert_quantity(net_quantity, food.unit, "ml")
            ref_base = 100.0
        else:
            qty_for_nutrients = net_quantity
            ref_base = 1.0

        factor = qty_for_nutrients / ref_base
        for key in NUTRIENT_KEYS:
            val = float(getattr(food, key) or 0)
            total_nutrition[key] += val * factor

        total_cost += ing_cost

        scaled_ingredients.append({
            "food_name": food.name,
            "supply_type": food.supply_type,
            "edible_portion": round(edible_pct, 2),
            "net_quantity": round(net_quantity, 3),
            "gross_quantity": round(gross_quantity, 3),
            "required_quantity": round(gross_quantity, 3),
            "unit": food.unit,
            "cost": round(ing_cost, 2),
        })

    nutrition_per_portion = {
        k: round(total_nutrition[k] / target_portions, 2) for k in NUTRIENT_KEYS
    }
    rounded_total_nutrition = _round_nutrition(total_nutrition)

    return {
        "target_portions": target_portions,
        "total_cost": round(total_cost, 2),
        "cost_per_portion": round(total_cost / target_portions, 2),
        "total_calories": rounded_total_nutrition["calories"],
        "total_nutrition": rounded_total_nutrition,
        "nutrition_per_portion": nutrition_per_portion,
        "required_ingredients": scaled_ingredients,
    }


def calculate_menu_adequacy(menu) -> dict:
    """
    Calcula adecuación nutricional y costo DIARIO POR COMENSAL,
    desglosado por día planificado y promediado para el ciclo.
    """
    target = float(menu.target_calories) if menu.target_calories else 0.0
    budget_limit = (
        float(menu.daily_budget_limit)
        if menu.daily_budget_limit is not None
        else 14.0
    )

    cycle_days = None
    if menu.start_date and menu.end_date and menu.end_date >= menu.start_date:
        cycle_days = (menu.end_date - menu.start_date).days + 1

    schedule_items = sort_menu_schedule(
        menu.schedule.prefetch_related("recipe__ingredients__food").all()
    )

    days_map = {}
    total_cycle_cost = 0.0

    for mr in schedule_items:
        totals = calculate_recipe_totals(mr.recipe, mr.portions)
        total_cycle_cost += totals["total_cost"]

        day_key = mr.day_of_week
        if day_key not in days_map:
            days_map[day_key] = {
                "day_of_week": day_key,
                "meals_count": 0,
                "meal_times": [],
                "nutrition": _empty_nutrition(),
                "cost_per_diner": 0.0,
                "total_day_cost": 0.0,
            }

        day_bucket = days_map[day_key]
        day_bucket["meals_count"] += 1
        if mr.meal_time not in day_bucket["meal_times"]:
            day_bucket["meal_times"].append(mr.meal_time)

        day_bucket["cost_per_diner"] += totals["cost_per_portion"]
        day_bucket["total_day_cost"] += totals["total_cost"]
        for key in NUTRIENT_KEYS:
            day_bucket["nutrition"][key] += totals["nutrition_per_portion"][key]

    ordered_days = sorted(
        days_map.values(),
        key=lambda d: DAY_OF_WEEK_ORDER.get(d["day_of_week"], 99),
    )

    daily_breakdown = []
    days_over_budget = []
    sum_daily_nutrition = _empty_nutrition()
    sum_daily_cost_per_diner = 0.0

    for day_data in ordered_days:
        day_nutrition = _round_nutrition(day_data["nutrition"])
        day_cals = day_nutrition["calories"]
        day_adequacy = (day_cals / target * 100) if target > 0 else 0.0
        day_cost_per_diner = round(day_data["cost_per_diner"], 2)
        day_budget_diff = round(day_cost_per_diner - budget_limit, 2)
        day_is_over = day_cost_per_diner > budget_limit

        if day_is_over:
            days_over_budget.append(day_data["day_of_week"])

        ordered_meal_times = sorted(
            day_data["meal_times"],
            key=lambda m: MEAL_TIME_ORDER.get(m, 99),
        )

        daily_breakdown.append({
            "day_of_week": day_data["day_of_week"],
            "meals_count": day_data["meals_count"],
            "meal_times": ordered_meal_times,
            "total_calories": day_cals,
            "adequacy_percentage": round(day_adequacy, 2),
            "status": _adequacy_status(day_adequacy, has_meals=True),
            "nutrition": day_nutrition,
            "cost_per_diner": day_cost_per_diner,
            "total_day_cost": round(day_data["total_day_cost"], 2),
            "budget_limit": round(budget_limit, 2),
            "budget_difference": day_budget_diff,
            "is_over_budget": day_is_over,
            "budget_status": "Excedido" if day_is_over else "Dentro de presupuesto",
        })

        sum_daily_cost_per_diner += day_data["cost_per_diner"]
        for key in NUTRIENT_KEYS:
            sum_daily_nutrition[key] += day_data["nutrition"][key]

    planned_days = len(daily_breakdown)

    if planned_days > 0:
        avg_nutrition = {
            k: round(sum_daily_nutrition[k] / planned_days, 2)
            for k in NUTRIENT_KEYS
        }
        avg_cost_per_diner = round(sum_daily_cost_per_diner / planned_days, 2)
    else:
        avg_nutrition = _empty_nutrition()
        avg_cost_per_diner = 0.0

    avg_cals = avg_nutrition["calories"]
    avg_adequacy = (avg_cals / target * 100) if (target > 0 and planned_days > 0) else 0.0
    avg_budget_diff = round(avg_cost_per_diner - budget_limit, 2)
    is_over_budget = avg_cost_per_diner > budget_limit
    any_day_over_budget = len(days_over_budget) > 0

    if is_over_budget:
        budget_status = "Excedido"
    elif any_day_over_budget:
        budget_status = "Alerta diaria"
    else:
        budget_status = "Dentro de presupuesto"

    return {
        "menu_name": menu.name,
        "diet_type": menu.diet_type or "Normal",
        "start_date": menu.start_date,
        "end_date": menu.end_date,
        "planned_days": planned_days,
        "cycle_days": cycle_days,
        "target_calories": round(target, 2),
        "total_calories": avg_cals,
        "adequacy_percentage": round(avg_adequacy, 2),
        "status": _adequacy_status(avg_adequacy, has_meals=planned_days > 0),
        "total_cost": round(total_cycle_cost, 2),
        "total_nutrition": avg_nutrition,
        "daily_budget_limit": round(budget_limit, 2),
        "average_daily_cost_per_diner": avg_cost_per_diner,
        "budget_difference": avg_budget_diff,
        "is_over_budget": is_over_budget,
        "any_day_over_budget": any_day_over_budget,
        "days_over_budget": days_over_budget,
        "budget_status": budget_status,
        "daily_breakdown": daily_breakdown,
    }


def _consolidate_menus_queryset(
    menus_qs,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    supply_type: str = "all",
) -> dict:
    """
    Consolida requerimientos de compra usando Peso Bruto para uno o varios menús,
    filtrando por tipo de vívere ('all', 'fresco', 'seco') y rango de fechas.
    """
    supply_filter = (supply_type or "all").strip().lower()
    if supply_filter not in ("all", "fresco", "seco"):
        supply_filter = "all"

    # Si pasan solo start_date o solo end_date, evaluamos ese día puntual
    if start_date and not end_date:
        end_date = start_date
    elif end_date and not start_date:
        start_date = end_date

    menus = list(menus_qs.prefetch_related("schedule__recipe__ingredients__food"))
    consolidated = {}
    total_menu_cost = 0.0
    menus_included = []

    for menu in menus:
        menus_included.append(f"{menu.name} ({menu.diet_type or 'Normal'})")
        schedule_list = list(menu.schedule.all())

        # Determinar qué ítems entran según el rango de fechas
        active_entries = []
        if start_date and end_date:
            eff_start = max(start_date, menu.start_date) if menu.start_date else start_date
            eff_end = min(end_date, menu.end_date) if menu.end_date else end_date
            if eff_start <= eff_end:
                current = eff_start
                while current <= eff_end:
                    weekday_name = DAYS_OF_WEEK[current.weekday()]
                    for mr in schedule_list:
                        if mr.day_of_week == weekday_name:
                            active_entries.append(mr)
                    current += timedelta(days=1)
        else:
            active_entries = schedule_list

        for mr in active_entries:
            ratio = mr.portions / mr.recipe.base_portions

            for ing in mr.recipe.ingredients.all():
                food = ing.food
                food_supply = (food.supply_type or "fresco").strip().lower()
                if supply_filter in ("fresco", "seco") and food_supply != supply_filter:
                    continue

                edible_pct = float(food.edible_portion) if food.edible_portion is not None else 100.0
                raw_net_qty = float(ing.quantity) * ratio
                raw_gross_qty = net_to_gross(raw_net_qty, edible_pct)

                fam = get_unit_family(food.unit)
                std_unit = "kg" if fam == "mass" else "l" if fam == "volume" else "u"

                try:
                    net_in_std = convert_quantity(raw_net_qty, food.unit, std_unit)
                    gross_in_std = convert_quantity(raw_gross_qty, food.unit, std_unit)
                except ValueError:
                    net_in_std = raw_net_qty
                    gross_in_std = raw_gross_qty
                    std_unit = food.unit

                try:
                    qty_in_price_unit = convert_quantity(raw_gross_qty, food.unit, food.price_unit)
                    ing_cost = qty_in_price_unit * float(food.unit_price)
                except ValueError:
                    ing_cost = 0.0

                if food.id not in consolidated:
                    consolidated[food.id] = {
                        "food_name": food.name,
                        "category": food.category,
                        "supply_type": food_supply,
                        "edible_portion": round(edible_pct, 2),
                        "net_quantity": 0.0,
                        "total_quantity": 0.0,
                        "unit": std_unit,
                        "estimated_cost": 0.0,
                        "source_menus": set(),
                    }

                consolidated[food.id]["net_quantity"] += net_in_std
                consolidated[food.id]["total_quantity"] += gross_in_std
                consolidated[food.id]["estimated_cost"] += ing_cost
                consolidated[food.id]["source_menus"].add(menu.name)
                total_menu_cost += ing_cost

    items = [
        {
            **data,
            "net_quantity": round(data["net_quantity"], 3),
            "total_quantity": round(data["total_quantity"], 3),
            "estimated_cost": round(data["estimated_cost"], 2),
            "source_menus": sorted(data["source_menus"]),
        }
        for data in sorted(
            consolidated.values(),
            key=lambda x: (x["supply_type"], x["category"] or "", x["food_name"]),
        )
    ]

    title_name = (
        menus[0].name
        if len(menus) == 1
        else f"Consolidado Multi-Menú ({len(menus)} menús)"
    )

    return {
        "menu_name": title_name,
        "menus_included": menus_included,
        "start_date": start_date,
        "end_date": end_date,
        "supply_type_filter": supply_filter,
        "total_menu_cost": round(total_menu_cost, 2),
        "items": items,
    }


def consolidate_menu_groceries(
    menu,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    supply_type: str = "all",
) -> dict:
    """Consolidado de víveres para un solo menú."""
    qs = Menu.objects.filter(id=menu.id)
    return _consolidate_menus_queryset(
        qs,
        start_date=start_date,
        end_date=end_date,
        supply_type=supply_type,
    )


def consolidate_multi_menu_groceries(
    menu_ids: Optional[List[int]] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    supply_type: str = "all",
) -> dict:
    """
    Consolidado de víveres sumando varios menús.
    Si `menu_ids` está vacío pero hay rango de fechas, incluye todos los menús vigentes en esas fechas.
    """
    qs = Menu.objects.all()
    if menu_ids:
        qs = qs.filter(id__in=menu_ids)
    elif start_date or end_date:
        eff_start = start_date or end_date
        eff_end = end_date or start_date
        qs = qs.filter(
            (Q(start_date__isnull=True) | Q(start_date__lte=eff_end))
            & (Q(end_date__isnull=True) | Q(end_date__gte=eff_start))
        )

    return _consolidate_menus_queryset(
        qs.order_by("id"),
        start_date=start_date,
        end_date=end_date,
        supply_type=supply_type,
    )