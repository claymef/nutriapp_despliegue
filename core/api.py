from datetime import date, timedelta
from decimal import Decimal
from typing import List, Optional
from django.db import IntegrityError, transaction
from django.db.models.deletion import RestrictedError
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from ninja import NinjaAPI
from ninja.errors import HttpError

from accounts.api import auth_router, users_router
from accounts.auth import auth_admin, auth_any, auth_staff, is_admin, is_cocina

from .exports import (
    build_adequacy_excel,
    build_adequacy_pdf,
    build_dosification_pdf,
    build_groceries_excel,
    build_groceries_pdf,
)
from .models import (
    DAYS_OF_WEEK,
    DIET_TYPES,
    MEAL_TIMES,
    Category,
    Food,
    Menu,
    MenuRecipe,
    Recipe,
    RecipeIngredient,
)
from .schemas import (
    AdequacyReportOut,
    CategorySchemaIn,
    CategorySchemaOut,
    FoodSchemaIn,
    FoodSchemaOut,
    GroceryListOut,
    MenuDuplicateRequest,
    MenuSchemaIn,
    MenuSchemaOut,
    RecipeSchemaIn,
    RecipeSchemaOut,
    ScaledRecipeOut,
)
from .services import (
    calculate_menu_adequacy,
    calculate_recipe_totals,
    consolidate_menu_groceries,
    consolidate_multi_menu_groceries,
)

# 1. Instancia principal de NinjaAPI y registro de routers de cuentas
api = NinjaAPI(title="NutriApp API Backend")
api.add_router("/auth", auth_router)
api.add_router("/users", users_router)

XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

DEFAULT_CATEGORIES = [
    "Abarrotes",
    "Carnes y Aves",
    "Frutas",
    "Lácteos y Huevos",
    "Pescados y Mariscos",
    "Verduras y Hortalizas",
]

# Posibles nombres del campo de precio en Food (cubre tu modelo sin romper nada)
FOOD_PRICE_FIELDS = ("unit_price", "price", "price_per_kg", "cost", "cost_per_kg")
COST_KEYWORDS = ("price", "cost", "budget", "precio", "costo", "presupuesto")


def _mask_food_price(food: Food):
    """Enmascara el precio solo en memoria (sin guardar en BD) para rol COCINA."""
    food.unit_price = Decimal("0.00")


def _strip_costs(obj):
    """Pone en 0 solo campos numéricos de costo/precio en dicts o listas para rol COCINA."""
    if isinstance(obj, dict):
        result = {}
        for k, v in obj.items():
            if any(word in k.lower() for word in COST_KEYWORDS) and isinstance(
                v, (int, float, Decimal)
            ):
                result[k] = 0.0
            else:
                result[k] = _strip_costs(v)
        return result
    if isinstance(obj, list):
        return [_strip_costs(item) for item in obj]
    return obj


def _validate_food_payload(data: dict):
    edible = data.get("edible_portion")
    if edible is not None and (edible <= 0 or edible > 100):
        raise HttpError(400, "El porcentaje de porción comestible debe estar entre 1 y 100.")
    supply_type = data.get("supply_type")
    if supply_type is not None and supply_type not in ("fresco", "seco"):
        raise HttpError(400, "El tipo de insumo debe ser 'fresco' o 'seco'.")


def _validate_menu_payload(data: dict, schedule_data: list):
    if not data.get("name", "").strip():
        raise HttpError(400, "El nombre del menú no puede estar vacío.")
    data["name"] = data["name"].strip()

    start_date = data.get("start_date")
    end_date = data.get("end_date")
    if start_date and end_date and end_date < start_date:
        raise HttpError(400, "La fecha de fin no puede ser anterior a la fecha de inicio.")

    diet_type = data.get("diet_type") or "Normal"
    if diet_type not in DIET_TYPES:
        raise HttpError(
            400,
            f"Tipo de dieta inválido. Opciones permitidas: {', '.join(DIET_TYPES)}.",
        )
    data["diet_type"] = diet_type

    if data.get("target_calories", 0) <= 0:
        raise HttpError(400, "La meta calórica diaria debe ser mayor a 0.")

    if data.get("daily_budget_limit", 0) <= 0:
        raise HttpError(400, "El tope presupuestal diario debe ser mayor a 0.")

    for item in schedule_data:
        if item["day_of_week"] not in DAYS_OF_WEEK:
            raise HttpError(400, f"Día de semana inválido: '{item['day_of_week']}'.")
        if item["meal_time"] not in MEAL_TIMES:
            raise HttpError(
                400,
                f"Tiempo de comida inválido: '{item['meal_time']}'. "
                f"Use: {', '.join(MEAL_TIMES)}.",
            )
        if item["portions"] <= 0:
            raise HttpError(400, "Las porciones programadas deben ser mayores a 0.")


def _generate_unique_menu_name(base_name: str) -> str:
    candidate = f"{base_name} (Copia)"
    if not Menu.objects.filter(name__iexact=candidate).exists():
        return candidate
    counter = 2
    while True:
        candidate = f"{base_name} (Copia {counter})"
        if not Menu.objects.filter(name__iexact=candidate).exists():
            return candidate
        counter += 1


def _parse_menu_ids(menu_ids_csv: Optional[str]) -> Optional[List[int]]:
    if not menu_ids_csv:
        return None
    ids = [int(x.strip()) for x in menu_ids_csv.split(",") if x.strip().isdigit()]
    return ids or None


# --- CATEGORÍAS ---
@api.get("/categories/", response=List[CategorySchemaOut], auth=auth_any)
def list_categories(request):
    if not Category.objects.exists():
        existing = (
            Food.objects.exclude(category__isnull=True)
            .exclude(category="")
            .values_list("category", flat=True)
            .distinct()
        )
        initial_names = {
            c.strip() for c in [*DEFAULT_CATEGORIES, *existing] if c and c.strip()
        }
        Category.objects.bulk_create(
            [Category(name=name) for name in sorted(initial_names)],
            ignore_conflicts=True,
        )
    return Category.objects.all().order_by("name")


@api.post("/categories/", response=CategorySchemaOut, auth=auth_staff)
def create_category(request, payload: CategorySchemaIn):
    name = payload.name.strip()
    if not name:
        raise HttpError(400, "El nombre de la categoría no puede estar vacío.")

    existing = Category.objects.filter(name__iexact=name).first()
    if existing:
        raise HttpError(409, f"La categoría '{existing.name}' ya existe.")

    return Category.objects.create(name=name)


# --- ALIMENTOS ---
@api.post("/foods/", response=FoodSchemaOut, auth=auth_staff)
def create_food(request, payload: FoodSchemaIn):
    data = payload.dict()
    _validate_food_payload(data)

    # Solo ADMIN puede asignar precio al crear un insumo
    if not is_admin(request):
        data["unit_price"] = Decimal("0.00")

    try:
        return Food.objects.create(**data)
    except IntegrityError:
        raise HttpError(409, "Ya existe un alimento registrado con ese nombre.")


@api.get("/foods/", response=List[FoodSchemaOut], auth=auth_any)
def list_foods(request):
    foods = list(Food.objects.all().order_by("name"))
    if is_cocina(request):
        for food in foods:
            _mask_food_price(food)
    return foods


@api.put("/foods/{food_id}", response=FoodSchemaOut, auth=auth_staff)
def update_food(request, food_id: int, payload: FoodSchemaIn):
    food = get_object_or_404(Food, id=food_id)
    data = payload.dict()
    _validate_food_payload(data)

    # ASISTENTE no puede modificar el precio ni su unidad de precio
    if not is_admin(request):
        data.pop("unit_price", None)
        data.pop("price_unit", None)

    for attr, value in data.items():
        setattr(food, attr, value)
    try:
        food.save()
    except IntegrityError:
        raise HttpError(409, "Ya existe otro alimento con ese nombre.")
    return food


@api.delete("/foods/{food_id}", auth=auth_admin)
def delete_food(request, food_id: int):
    food = get_object_or_404(Food, id=food_id)
    try:
        food.delete()
    except RestrictedError:
        raise HttpError(
            409,
            "No se puede eliminar este alimento porque está siendo utilizado en una o más recetas.",
        )
    return {"success": True}


# --- RECETAS ---
@api.post("/recipes/", response=RecipeSchemaOut, auth=auth_staff)
def create_recipe(request, payload: RecipeSchemaIn):
    data = payload.dict()
    ingredients_data = data.pop("ingredients")

    if data.get("base_portions", 0) <= 0:
        raise HttpError(400, "Las porciones base deben ser mayores a 0.")

    try:
        with transaction.atomic():
            recipe = Recipe.objects.create(**data)
            for ing in ingredients_data:
                food = get_object_or_404(Food, id=ing["food_id"])
                RecipeIngredient.objects.create(
                    recipe=recipe,
                    food=food,
                    quantity=ing["quantity"],
                )
    except IntegrityError:
        raise HttpError(409, "Ya existe una receta registrada con ese nombre.")

    return recipe


@api.get("/recipes/", response=List[RecipeSchemaOut], auth=auth_any)
def list_recipes(request):
    recipes = list(Recipe.objects.prefetch_related("ingredients__food").all().order_by("name"))
    if is_cocina(request):
        for recipe in recipes:
            for ing in recipe.ingredients.all():
                _mask_food_price(ing.food)
    return recipes


@api.put("/recipes/{recipe_id}", response=RecipeSchemaOut, auth=auth_staff)
def update_recipe(request, recipe_id: int, payload: RecipeSchemaIn):
    recipe = get_object_or_404(Recipe, id=recipe_id)
    data = payload.dict()
    ingredients_data = data.pop("ingredients")

    if data.get("base_portions", 0) <= 0:
        raise HttpError(400, "Las porciones base deben ser mayores a 0.")

    try:
        with transaction.atomic():
            for attr, value in data.items():
                setattr(recipe, attr, value)
            recipe.save()

            recipe.ingredients.all().delete()
            for ing in ingredients_data:
                food = get_object_or_404(Food, id=ing["food_id"])
                RecipeIngredient.objects.create(
                    recipe=recipe,
                    food=food,
                    quantity=ing["quantity"],
                )
    except IntegrityError:
        raise HttpError(409, "Ya existe otra receta con ese nombre.")

    return recipe


@api.delete("/recipes/{recipe_id}", auth=auth_admin)
def delete_recipe(request, recipe_id: int):
    recipe = get_object_or_404(Recipe, id=recipe_id)
    try:
        recipe.delete()
    except RestrictedError:
        raise HttpError(
            409,
            "No se puede eliminar esta receta porque está asignada a uno o más menús.",
        )
    return {"success": True}


# --- ESCALADO Y COSTEO ---
@api.get("/recipes/{recipe_id}/scale", response=ScaledRecipeOut, auth=auth_any)
def scale_recipe(request, recipe_id: int, target_portions: int):
    if target_portions <= 0:
        raise HttpError(400, "Las porciones deseadas deben ser mayores a 0.")
    recipe = get_object_or_404(
        Recipe.objects.prefetch_related("ingredients__food"),
        id=recipe_id,
    )
    try:
        result = calculate_recipe_totals(recipe, target_portions)
    except ValueError as exc:
        raise HttpError(400, str(exc))

    return _strip_costs(result) if is_cocina(request) else result


# --- CONSOLIDADO MULTI-MENÚ Y EXPORTACIONES GLOBALES ---
@api.get("/menus/groceries/consolidate", response=GroceryListOut, auth=auth_any)
def get_multi_menu_groceries(
    request,
    menu_ids: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    supply_type: str = "all",
):
    if start_date and end_date and end_date < start_date:
        raise HttpError(400, "La fecha de fin no puede ser anterior a la fecha de inicio.")
    data = consolidate_multi_menu_groceries(
        menu_ids=_parse_menu_ids(menu_ids),
        start_date=start_date,
        end_date=end_date,
        supply_type=supply_type,
    )
    return _strip_costs(data) if is_cocina(request) else data


@api.get("/menus/groceries/consolidate/export", auth=auth_any)
def export_multi_menu_groceries(
    request,
    format: str = "xlsx",
    menu_ids: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    supply_type: str = "all",
):
    if start_date and end_date and end_date < start_date:
        raise HttpError(400, "La fecha de fin no puede ser anterior a la fecha de inicio.")
    data = consolidate_multi_menu_groceries(
        menu_ids=_parse_menu_ids(menu_ids),
        start_date=start_date,
        end_date=end_date,
        supply_type=supply_type,
    )

    hide_costs = is_cocina(request)
    if hide_costs:
        data = _strip_costs(data)

    if format.lower() == "pdf":
        buf = build_groceries_pdf(data, hide_costs=hide_costs)
        resp = HttpResponse(buf.getvalue(), content_type="application/pdf")
        resp["Content-Disposition"] = f'attachment; filename="compras_consolidado_{supply_type}.pdf"'
        return resp

    buf = build_groceries_excel(data, hide_costs=hide_costs)
    resp = HttpResponse(buf.getvalue(), content_type=XLSX_CONTENT_TYPE)
    resp["Content-Disposition"] = f'attachment; filename="compras_consolidado_{supply_type}.xlsx"'
    return resp


# --- MENÚS Y CRONOGRAMAS ---
@api.post("/menus/", response=MenuSchemaOut, auth=auth_staff)
def create_menu(request, payload: MenuSchemaIn):
    data = payload.dict()
    schedule_data = data.pop("schedule")
    _validate_menu_payload(data, schedule_data)

    try:
        with transaction.atomic():
            menu = Menu.objects.create(**data)
            for item in schedule_data:
                recipe = get_object_or_404(Recipe, id=item["recipe_id"])
                MenuRecipe.objects.create(
                    menu=menu,
                    recipe=recipe,
                    day_of_week=item["day_of_week"],
                    meal_time=item["meal_time"],
                    portions=item["portions"],
                )
    except IntegrityError:
        raise HttpError(409, "Ya existe un menú registrado con ese nombre.")

    return Menu.objects.prefetch_related("schedule__recipe__ingredients__food").get(id=menu.id)


@api.get("/menus/", response=List[MenuSchemaOut], auth=auth_any)
def list_menus(request):
    menus = list(Menu.objects.prefetch_related("schedule__recipe__ingredients__food").all().order_by("-id"))
    if is_cocina(request):
        for menu in menus:
            menu.daily_budget_limit = Decimal("0.00")
            for mr in menu.schedule.all():
                for ing in mr.recipe.ingredients.all():
                    _mask_food_price(ing.food)
    return menus


@api.put("/menus/{menu_id}", response=MenuSchemaOut, auth=auth_staff)
def update_menu(request, menu_id: int, payload: MenuSchemaIn):
    menu = get_object_or_404(Menu, id=menu_id)
    data = payload.dict()
    schedule_data = data.pop("schedule")
    _validate_menu_payload(data, schedule_data)

    try:
        with transaction.atomic():
            for attr, value in data.items():
                setattr(menu, attr, value)
            menu.save()

            menu.schedule.all().delete()
            for item in schedule_data:
                recipe = get_object_or_404(Recipe, id=item["recipe_id"])
                MenuRecipe.objects.create(
                    menu=menu,
                    recipe=recipe,
                    day_of_week=item["day_of_week"],
                    meal_time=item["meal_time"],
                    portions=item["portions"],
                )
    except IntegrityError:
        raise HttpError(409, "Ya existe otro menú con ese nombre.")

    return Menu.objects.prefetch_related("schedule__recipe__ingredients__food").get(id=menu.id)


@api.post("/menus/{menu_id}/duplicate", response=MenuSchemaOut, auth=auth_staff)
def duplicate_menu(request, menu_id: int, payload: MenuDuplicateRequest):
    original = get_object_or_404(
        Menu.objects.prefetch_related("schedule__recipe"),
        id=menu_id,
    )

    new_name = (payload.name or "").strip() or _generate_unique_menu_name(original.name)
    new_start = payload.start_date or (
        original.start_date + timedelta(days=7) if original.start_date else None
    )
    new_end = payload.end_date or (
        original.end_date + timedelta(days=7) if original.end_date else None
    )

    if new_start and new_end and new_end < new_start:
        raise HttpError(400, "La fecha de fin no puede ser anterior a la fecha de inicio.")

    try:
        with transaction.atomic():
            cloned = Menu.objects.create(
                name=new_name,
                start_date=new_start,
                end_date=new_end,
                diet_type=original.diet_type,
                daily_budget_limit=original.daily_budget_limit,
                target_calories=original.target_calories,
            )
            MenuRecipe.objects.bulk_create([
                MenuRecipe(
                    menu=cloned,
                    recipe=mr.recipe,
                    day_of_week=mr.day_of_week,
                    meal_time=mr.meal_time,
                    portions=mr.portions,
                )
                for mr in original.schedule.all()
            ])
    except IntegrityError:
        raise HttpError(409, "Ya existe un menú con ese nombre.")

    return Menu.objects.prefetch_related("schedule__recipe__ingredients__food").get(id=cloned.id)


@api.delete("/menus/{menu_id}", auth=auth_admin)
def delete_menu(request, menu_id: int):
    menu = get_object_or_404(Menu, id=menu_id)
    menu.delete()
    return {"success": True}


# Reporte Nutricional y Presupuestal: solo ADMIN y ASISTENTE (bloqueado para COCINA)
@api.get("/menus/{menu_id}/adequacy", response=AdequacyReportOut, auth=auth_staff)
def get_menu_adequacy(request, menu_id: int):
    menu = get_object_or_404(Menu, id=menu_id)
    return calculate_menu_adequacy(menu)


@api.get("/menus/{menu_id}/groceries", response=GroceryListOut, auth=auth_any)
def get_menu_groceries(
    request,
    menu_id: int,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    supply_type: str = "all",
):
    if start_date and end_date and end_date < start_date:
        raise HttpError(400, "La fecha de fin no puede ser anterior a la fecha de inicio.")
    menu = get_object_or_404(Menu, id=menu_id)
    data = consolidate_menu_groceries(
        menu,
        start_date=start_date,
        end_date=end_date,
        supply_type=supply_type,
    )
    return _strip_costs(data) if is_cocina(request) else data


# --- EXPORTACIONES INDIVIDUALES (EXCEL / PDF) ---
@api.get("/menus/{menu_id}/export/groceries", auth=auth_any)
def export_single_menu_groceries(
    request,
    menu_id: int,
    format: str = "xlsx",
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    supply_type: str = "all",
):
    if start_date and end_date and end_date < start_date:
        raise HttpError(400, "La fecha de fin no puede ser anterior a la fecha de inicio.")
    menu = get_object_or_404(Menu, id=menu_id)
    data = consolidate_menu_groceries(
        menu,
        start_date=start_date,
        end_date=end_date,
        supply_type=supply_type,
    )

    hide_costs = is_cocina(request)
    if hide_costs:
        data = _strip_costs(data)

    if format.lower() == "pdf":
        buf = build_groceries_pdf(data, hide_costs=hide_costs)
        resp = HttpResponse(buf.getvalue(), content_type="application/pdf")
        resp["Content-Disposition"] = f'attachment; filename="compras_consolidado_{supply_type}.pdf"'
        return resp

    buf = build_groceries_excel(data, hide_costs=hide_costs)
    resp = HttpResponse(buf.getvalue(), content_type=XLSX_CONTENT_TYPE)
    resp["Content-Disposition"] = f'attachment; filename="compras_consolidado_{supply_type}.xlsx"'
    return resp


@api.get("/menus/{menu_id}/export/adequacy", auth=auth_staff)
def export_menu_adequacy(request, menu_id: int, format: str = "pdf"):
    menu = get_object_or_404(Menu, id=menu_id)
    report = calculate_menu_adequacy(menu)

    if format.lower() == "xlsx":
        buf = build_adequacy_excel(report)
        resp = HttpResponse(buf.getvalue(), content_type=XLSX_CONTENT_TYPE)
        resp["Content-Disposition"] = f'attachment; filename="reporte_nutricional_menu_{menu_id}.xlsx"'
        return resp

    buf = build_adequacy_pdf(report)
    resp = HttpResponse(buf.getvalue(), content_type="application/pdf")
    resp["Content-Disposition"] = f'attachment; filename="reporte_nutricional_menu_{menu_id}.pdf"'
    return resp


@api.get("/menus/{menu_id}/export/dosification", auth=auth_any)
def export_menu_dosification(
    request,
    menu_id: int,
    day_of_week: Optional[str] = None,
):
    menu = get_object_or_404(Menu, id=menu_id)
    buf = build_dosification_pdf(menu, day_filter=day_of_week)
    suffix = f"_{day_of_week}" if day_of_week else "_semana"
    resp = HttpResponse(buf.getvalue(), content_type="application/pdf")
    resp["Content-Disposition"] = f'attachment; filename="dosificacion_cocina_{menu_id}{suffix}.pdf"'
    return resp