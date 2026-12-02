from datetime import date
from decimal import Decimal
from io import BytesIO
import json

from django.contrib.auth import get_user_model
from django.test import TestCase
from openpyxl import load_workbook

from .exports import (
    build_adequacy_excel,
    build_adequacy_pdf,
    build_dosification_pdf,
    build_groceries_excel,
    build_groceries_pdf,
)
from .models import Category, Food, Menu, MenuRecipe, Recipe, RecipeIngredient
from .services import (
    calculate_menu_adequacy,
    calculate_recipe_totals,
    consolidate_menu_groceries,
    consolidate_multi_menu_groceries,
    convert_quantity,
    net_to_gross,
    sort_menu_schedule,
)


def _create_base_fixtures():
    """Crea 2 alimentos (fresco y seco) y 1 receta base de 2 porciones."""
    pollo = Food.objects.create(
        name="Pollo Pechuga",
        category="Carnes y Aves",
        supply_type="fresco",
        edible_portion=Decimal("80.00"),
        unit="g",
        unit_price=Decimal("16.00"),
        price_unit="kg",
        calories=Decimal("200.00"),
        protein=Decimal("25.00"),
        carbohydrates=Decimal("0.00"),
        fats=Decimal("10.00"),
        fiber=Decimal("0.00"),
        sodium=Decimal("80.00"),
    )
    arroz = Food.objects.create(
        name="Arroz Superior",
        category="Abarrotes",
        supply_type="seco",
        edible_portion=Decimal("100.00"),
        unit="g",
        unit_price=Decimal("5.00"),
        price_unit="kg",
        calories=Decimal("360.00"),
        protein=Decimal("7.00"),
        carbohydrates=Decimal("80.00"),
        fats=Decimal("1.00"),
        fiber=Decimal("1.00"),
        sodium=Decimal("5.00"),
    )
    recipe = Recipe.objects.create(
        name="Arroz con Pollo",
        description="Cocinar el arroz y dorar el pollo.",
        base_portions=2,
    )
    RecipeIngredient.objects.create(recipe=recipe, food=pollo, quantity=Decimal("160.000"))
    RecipeIngredient.objects.create(recipe=recipe, food=arroz, quantity=Decimal("200.000"))
    return pollo, arroz, recipe


# ============================================================
# 1. PRUEBAS UNITARIAS DE SERVICIOS (CÁLCULOS Y CONSOLIDACIÓN)
# ============================================================
class CoreServicesUnitTests(TestCase):
    def setUp(self):
        self.pollo, self.arroz, self.recipe = _create_base_fixtures()

    def test_unit_conversions_and_incompatible_error(self):
        self.assertAlmostEqual(convert_quantity(500, "g", "kg"), 0.5)
        self.assertAlmostEqual(convert_quantity(1.5, "kilogramos", "g"), 1500.0)
        self.assertAlmostEqual(convert_quantity(250, "ml", "lt"), 0.25)
        self.assertAlmostEqual(convert_quantity(3, "unidad", "u"), 3.0)
        with self.assertRaises(ValueError):
            convert_quantity(100, "g", "ml")

    def test_net_to_gross(self):
        self.assertAlmostEqual(net_to_gross(80.0, 80.0), 100.0)
        self.assertAlmostEqual(net_to_gross(100.0, 100.0), 100.0)
        # Valores fuera de rango caen a 100%
        self.assertAlmostEqual(net_to_gross(100.0, 0), 100.0)
        self.assertAlmostEqual(net_to_gross(100.0, 150), 100.0)

    def test_calculate_recipe_totals_net_nutrition_and_gross_cost(self):
        # 2 porciones (ratio 1.0):
        # Pollo: PN 160g -> PB 200g (0.2kg * 16 = 3.20) | 320 kcal, 40g prot
        # Arroz: PN 200g -> PB 200g (0.2kg * 5 = 1.00)  | 720 kcal, 14g prot
        res = calculate_recipe_totals(self.recipe, target_portions=2)
        self.assertEqual(res["total_cost"], 4.2)
        self.assertEqual(res["cost_per_portion"], 2.1)
        self.assertEqual(res["total_calories"], 1040.0)
        self.assertEqual(res["nutrition_per_portion"]["calories"], 520.0)
        self.assertEqual(res["nutrition_per_portion"]["protein"], 27.0)

        # Escalado a 10 porciones (ratio 5.0)
        scaled = calculate_recipe_totals(self.recipe, target_portions=10)
        self.assertEqual(scaled["total_cost"], 21.0)
        self.assertEqual(scaled["cost_per_portion"], 2.1)
        self.assertEqual(scaled["total_calories"], 5200.0)
        pollo_row = next(i for i in scaled["required_ingredients"] if i["food_name"] == "Pollo Pechuga")
        self.assertEqual(pollo_row["net_quantity"], 800.0)
        self.assertEqual(pollo_row["gross_quantity"], 1000.0)
        self.assertEqual(pollo_row["cost"], 16.0)

    def test_calculate_recipe_totals_invalid_portions(self):
        with self.assertRaises(ValueError):
            calculate_recipe_totals(self.recipe, target_portions=0)
        self.recipe.base_portions = 0
        with self.assertRaises(ValueError):
            calculate_recipe_totals(self.recipe, target_portions=2)

    def test_calculate_menu_adequacy_optimal_and_budget_alerts(self):
        # 2026-06-01 es Lunes, 2026-06-07 es Domingo
        menu = Menu.objects.create(
            name="Menú Semanal Prueba",
            start_date=date(2026, 6, 1),
            end_date=date(2026, 6, 7),
            diet_type="Normal",
            daily_budget_limit=Decimal("5.50"),
            target_calories=Decimal("1000.00"),
        )
        # Lunes: 2 comidas -> 1040 kcal (104% Óptimo), S/. 4.20/comensal (OK)
        MenuRecipe.objects.create(menu=menu, recipe=self.recipe, day_of_week="Lunes", meal_time="Cena", portions=10)
        MenuRecipe.objects.create(menu=menu, recipe=self.recipe, day_of_week="Lunes", meal_time="Almuerzo", portions=10)
        # Martes: 3 comidas -> 1560 kcal (156% Exceso), S/. 6.30/comensal (Excedido)
        MenuRecipe.objects.create(menu=menu, recipe=self.recipe, day_of_week="Martes", meal_time="Desayuno", portions=10)
        MenuRecipe.objects.create(menu=menu, recipe=self.recipe, day_of_week="Martes", meal_time="Almuerzo", portions=10)
        MenuRecipe.objects.create(menu=menu, recipe=self.recipe, day_of_week="Martes", meal_time="Cena", portions=10)

        report = calculate_menu_adequacy(menu)
        self.assertEqual(report["planned_days"], 2)
        self.assertEqual(report["cycle_days"], 7)
        # Promedio costo/comensal = (4.20 + 6.30) / 2 = 5.25 <= 5.50 pero Martes excedió
        self.assertEqual(report["average_daily_cost_per_diner"], 5.25)
        self.assertFalse(report["is_over_budget"])
        self.assertTrue(report["any_day_over_budget"])
        self.assertEqual(report["days_over_budget"], ["Martes"])
        self.assertEqual(report["budget_status"], "Alerta diaria")

        # Verifica orden cronológico de días y tiempos de comida
        lunes = report["daily_breakdown"][0]
        self.assertEqual(lunes["day_of_week"], "Lunes")
        self.assertEqual(lunes["meal_times"], ["Almuerzo", "Cena"])
        self.assertEqual(lunes["status"], "Óptimo")
        self.assertFalse(lunes["is_over_budget"])

        martes = report["daily_breakdown"][1]
        self.assertEqual(martes["day_of_week"], "Martes")
        self.assertEqual(martes["status"], "Exceso")
        self.assertTrue(martes["is_over_budget"])

    def test_calculate_menu_adequacy_empty_menu(self):
        menu = Menu.objects.create(
            name="Menú Vacío",
            diet_type="Blanda",
            daily_budget_limit=Decimal("14.00"),
            target_calories=Decimal("2000.00"),
        )
        report = calculate_menu_adequacy(menu)
        self.assertEqual(report["planned_days"], 0)
        self.assertEqual(report["status"], "Sin programación")
        self.assertEqual(report["total_cost"], 0.0)
        self.assertEqual(report["budget_status"], "Dentro de presupuesto")

    def test_consolidate_single_and_multi_menu_groceries(self):
        m1 = Menu.objects.create(
            name="Menú A",
            start_date=date(2026, 6, 1),
            end_date=date(2026, 6, 7),
            target_calories=Decimal("2000.00"),
        )
        MenuRecipe.objects.create(menu=m1, recipe=self.recipe, day_of_week="Lunes", meal_time="Almuerzo", portions=10)
        MenuRecipe.objects.create(menu=m1, recipe=self.recipe, day_of_week="Martes", meal_time="Almuerzo", portions=10)

        # Ciclo completo (20 porciones = 10x base)
        full = consolidate_menu_groceries(m1, supply_type="all")
        self.assertEqual(full["total_menu_cost"], 42.0)
        self.assertEqual(len(full["items"]), 2)

        # Solo frescos
        frescos = consolidate_menu_groceries(m1, supply_type="fresco")
        self.assertEqual(len(frescos["items"]), 1)
        self.assertEqual(frescos["items"][0]["food_name"], "Pollo Pechuga")
        self.assertEqual(frescos["items"][0]["total_quantity"], 2.0)
        self.assertEqual(frescos["items"][0]["unit"], "kg")
        self.assertEqual(frescos["total_menu_cost"], 32.0)

        # Solo Lunes 2026-06-01 (10 porciones)
        only_mon = consolidate_menu_groceries(m1, start_date=date(2026, 6, 1), end_date=date(2026, 6, 1))
        self.assertEqual(only_mon["total_menu_cost"], 21.0)

        # Multi-menú
        m2 = Menu.objects.create(
            name="Menú B",
            start_date=date(2026, 6, 1),
            end_date=date(2026, 6, 7),
            target_calories=Decimal("2000.00"),
        )
        MenuRecipe.objects.create(menu=m2, recipe=self.recipe, day_of_week="Lunes", meal_time="Cena", portions=10)

        multi = consolidate_multi_menu_groceries(menu_ids=[m1.id, m2.id])
        self.assertEqual(multi["total_menu_cost"], 63.0)
        self.assertEqual(len(multi["menus_included"]), 2)
        self.assertEqual(multi["items"][0]["source_menus"], ["Menú A", "Menú B"])


# ============================================================
# 2. PRUEBAS UNITARIAS DE EXPORTACIONES (XLSX / PDF)
# ============================================================
class CoreExportsUnitTests(TestCase):
    def setUp(self):
        self.pollo, self.arroz, self.recipe = _create_base_fixtures()
        self.menu = Menu.objects.create(
            name="Menú Export",
            start_date=date(2026, 6, 1),
            end_date=date(2026, 6, 7),
            daily_budget_limit=Decimal("14.00"),
            target_calories=Decimal("2000.00"),
        )
        MenuRecipe.objects.create(
            menu=self.menu,
            recipe=self.recipe,
            day_of_week="Lunes",
            meal_time="Almuerzo",
            portions=10,
        )

    def test_groceries_excel_with_and_without_costs(self):
        data = consolidate_menu_groceries(self.menu)

        wb_full = load_workbook(build_groceries_excel(data, hide_costs=False))
        headers_full = [cell.value for cell in wb_full.active[5]]
        self.assertIn("Costo Estimado (S/.)", headers_full)

        wb_hidden = load_workbook(build_groceries_excel(data, hide_costs=True))
        headers_hidden = [cell.value for cell in wb_hidden.active[5]]
        self.assertNotIn("Costo Estimado (S/.)", headers_hidden)

    def test_groceries_adequacy_and_dosification_pdfs_and_excel(self):
        data = consolidate_menu_groceries(self.menu)
        self.assertTrue(build_groceries_pdf(data, hide_costs=False).getvalue().startswith(b"%PDF"))
        self.assertTrue(build_groceries_pdf(data, hide_costs=True).getvalue().startswith(b"%PDF"))

        report = calculate_menu_adequacy(self.menu)
        wb_adq = load_workbook(build_adequacy_excel(report))
        all_values = [cell.value for row in wb_adq.active.iter_rows() for cell in row]
        self.assertIn("PROMEDIO DIARIO", all_values)
        self.assertTrue(build_adequacy_pdf(report).getvalue().startswith(b"%PDF"))

        # Dosificación: semana completa, día existente y día sin preparaciones
        self.assertTrue(build_dosification_pdf(self.menu).getvalue().startswith(b"%PDF"))
        self.assertTrue(build_dosification_pdf(self.menu, day_filter="Lunes").getvalue().startswith(b"%PDF"))
        self.assertTrue(build_dosification_pdf(self.menu, day_filter="Domingo").getvalue().startswith(b"%PDF"))


# ============================================================
# 3. PRUEBAS DE INTEGRACIÓN DE LA API Y PERMISOS POR ROL
# ============================================================
class CoreAPITests(TestCase):
    API_PREFIX = "/api"
    LOGIN_URL = "/api/auth/login"

    @classmethod
    def _resolve_role_value(cls, model_cls, target_role: str):
        try:
            field = model_cls._meta.get_field("role")
            if field.choices:
                for val, _ in field.choices:
                    if str(val).lower() == target_role.lower():
                        return val
        except Exception:
            pass
        return target_role

    def _create_user_and_headers(self, username: str, role: str):
        User = get_user_model()
        password = "TestPassword123!"
        email = f"{username}@nutriapp.test"

        user_kwargs = {"username": username, "email": email}
        # Asignar role si existe en el modelo User
        user_fields = {f.name for f in User._meta.fields}
        if "role" in user_fields:
            user_kwargs["role"] = self._resolve_role_value(User, role)
        if role.upper() == "ADMIN":
            user_kwargs["is_staff"] = True
            user_kwargs["is_superuser"] = True

        user = User.objects.create_user(password=password, **user_kwargs)

        # Si el rol vive en un perfil relacionado (ej. user.profile.role)
        if "role" not in user_fields and hasattr(user, "profile"):
            profile = user.profile
            profile.role = self._resolve_role_value(type(profile), role)
            profile.save()

        # Login para obtener JWT / Bearer token
        resp = self.client.post(
            self.LOGIN_URL,
            data=json.dumps({"username": username, "password": password}),
            content_type="application/json",
        )
        if resp.status_code not in (200, 201):
            resp = self.client.post(
                self.LOGIN_URL,
                data=json.dumps({"email": email, "password": password}),
                content_type="application/json",
            )
        self.assertIn(
            resp.status_code,
            (200, 201),
            f"No se pudo autenticar {username} en {self.LOGIN_URL}: {resp.status_code} {resp.content}",
        )
        body = resp.json()
        token = body.get("access") or body.get("access_token") or body.get("token")
        self.assertIsNotNone(token, f"No se encontró token en la respuesta de login: {body}")
        return user, {"HTTP_AUTHORIZATION": f"Bearer {token}"}

    def setUp(self):
        self.admin_user, self.admin_headers = self._create_user_and_headers("admin_core", "ADMIN")
        self.asistente_user, self.asistente_headers = self._create_user_and_headers("asistente_core", "ASISTENTE")
        self.cocina_user, self.cocina_headers = self._create_user_and_headers("cocina_core", "COCINA")
        self.pollo, self.arroz, self.recipe = _create_base_fixtures()

    # --- AUTENTICACIÓN GENERAL ---
    def test_unauthenticated_rejected(self):
        resp = self.client.get(f"{self.API_PREFIX}/foods/")
        self.assertEqual(resp.status_code, 401)

    # --- CATEGORÍAS ---
    def test_categories_autoseed_create_and_permissions(self):
        resp = self.client.get(f"{self.API_PREFIX}/categories/", **self.cocina_headers)
        self.assertEqual(resp.status_code, 200)
        names = [c["name"] for c in resp.json()]
        self.assertIn("Abarrotes", names)
        self.assertIn("Verduras y Hortalizas", names)

        # Cocina no puede crear categorías
        resp_forbidden = self.client.post(
            f"{self.API_PREFIX}/categories/",
            data=json.dumps({"name": "Bebidas"}),
            content_type="application/json",
            **self.cocina_headers,
        )
        self.assertEqual(resp_forbidden.status_code, 403)

        # Asistente sí puede crear
        resp_ok = self.client.post(
            f"{self.API_PREFIX}/categories/",
            data=json.dumps({"name": "Bebidas"}),
            content_type="application/json",
            **self.asistente_headers,
        )
        self.assertEqual(resp_ok.status_code, 200)
        self.assertEqual(resp_ok.json()["name"], "Bebidas")

        # Duplicado case-insensitive -> 409
        resp_dup = self.client.post(
            f"{self.API_PREFIX}/categories/",
            data=json.dumps({"name": "bebidas"}),
            content_type="application/json",
            **self.admin_headers,
        )
        self.assertEqual(resp_dup.status_code, 409)

        # Vacío -> 400
        resp_empty = self.client.post(
            f"{self.API_PREFIX}/categories/",
            data=json.dumps({"name": "   "}),
            content_type="application/json",
            **self.admin_headers,
        )
        self.assertEqual(resp_empty.status_code, 400)

    # --- ALIMENTOS ---
    def test_foods_crud_validations_and_role_price_rules(self):
        payload = {
            "name": "Papa Blanca",
            "category": "Verduras y Hortalizas",
            "supply_type": "fresco",
            "edible_portion": 85.0,
            "unit": "g",
            "unit_price": 3.50,
            "price_unit": "kg",
            "calories": 86.0,
            "protein": 2.0,
            "carbohydrates": 20.0,
            "fats": 0.1,
            "fiber": 1.8,
            "sodium": 5.0,
        }

        # ASISTENTE crea alimento -> precio forzado a 0.00
        resp_asist = self.client.post(
            f"{self.API_PREFIX}/foods/",
            data=json.dumps(payload),
            content_type="application/json",
            **self.asistente_headers,
        )
        self.assertEqual(resp_asist.status_code, 200)
        papa_id = resp_asist.json()["id"]
        self.assertEqual(float(resp_asist.json()["unit_price"]), 0.0)

        # ADMIN actualiza precio de Papa a 3.50
        resp_admin_put = self.client.put(
            f"{self.API_PREFIX}/foods/{papa_id}",
            data=json.dumps(payload),
            content_type="application/json",
            **self.admin_headers,
        )
        self.assertEqual(resp_admin_put.status_code, 200)
        self.assertEqual(float(resp_admin_put.json()["unit_price"]), 3.5)

        # ASISTENTE intenta modificar precio -> debe ignorar unit_price y price_unit
        payload_mod = {**payload, "unit_price": 99.99, "price_unit": "g", "edible_portion": 90.0}
        resp_asist_put = self.client.put(
            f"{self.API_PREFIX}/foods/{papa_id}",
            data=json.dumps(payload_mod),
            content_type="application/json",
            **self.asistente_headers,
        )
        self.assertEqual(resp_asist_put.status_code, 200)
        self.assertEqual(float(resp_asist_put.json()["unit_price"]), 3.5)
        self.assertEqual(resp_asist_put.json()["price_unit"], "kg")
        self.assertEqual(float(resp_asist_put.json()["edible_portion"]), 90.0)

        # COCINA lista alimentos -> precios enmascarados a 0.00 en memoria (BD intacta)
        resp_cocina = self.client.get(f"{self.API_PREFIX}/foods/", **self.cocina_headers)
        self.assertEqual(resp_cocina.status_code, 200)
        self.assertTrue(all(float(f["unit_price"]) == 0.0 for f in resp_cocina.json()))
        self.assertEqual(Food.objects.get(id=papa_id).unit_price, Decimal("3.50"))

        # Validaciones -> 400
        bad_payload = {**payload, "name": "Bad Food", "edible_portion": 120.0}
        self.assertEqual(
            self.client.post(
                f"{self.API_PREFIX}/foods/",
                data=json.dumps(bad_payload),
                content_type="application/json",
                **self.admin_headers,
            ).status_code,
            400,
        )

        # DELETE: Asistente -> 403 | Admin en alimento usado en receta -> 409 | Admin libre -> 200
        self.assertEqual(
            self.client.delete(f"{self.API_PREFIX}/foods/{papa_id}", **self.asistente_headers).status_code,
            403,
        )
        self.assertEqual(
            self.client.delete(f"{self.API_PREFIX}/foods/{self.pollo.id}", **self.admin_headers).status_code,
            409,
        )
        self.assertEqual(
            self.client.delete(f"{self.API_PREFIX}/foods/{papa_id}", **self.admin_headers).status_code,
            200,
        )

    # --- RECETAS Y ESCALADO ---
    def test_recipes_scale_and_cocina_cost_masking(self):
        # Escalar como Admin
        resp_admin = self.client.get(
            f"{self.API_PREFIX}/recipes/{self.recipe.id}/scale?target_portions=10",
            **self.admin_headers,
        )
        self.assertEqual(resp_admin.status_code, 200)
        self.assertEqual(resp_admin.json()["total_cost"], 21.0)

        # Escalar como Cocina -> costos en 0
        resp_cocina = self.client.get(
            f"{self.API_PREFIX}/recipes/{self.recipe.id}/scale?target_portions=10",
            **self.cocina_headers,
        )
        self.assertEqual(resp_cocina.status_code, 200)
        body = resp_cocina.json()
        self.assertEqual(body["total_cost"], 0.0)
        self.assertEqual(body["cost_per_portion"], 0.0)
        self.assertTrue(all(i["cost"] == 0.0 for i in body["required_ingredients"]))

        # Listar recetas como Cocina -> summary.total_cost == 0
        resp_list = self.client.get(f"{self.API_PREFIX}/recipes/", **self.cocina_headers)
        self.assertEqual(resp_list.status_code, 200)
        self.assertEqual(resp_list.json()[0]["summary"]["total_cost"], 0.0)

        # Porciones inválidas -> 400
        self.assertEqual(
            self.client.get(
                f"{self.API_PREFIX}/recipes/{self.recipe.id}/scale?target_portions=0",
                **self.admin_headers,
            ).status_code,
            400,
        )

    # --- MENÚS, DUPLICACIÓN, ADECUACIÓN, COMPRAS Y EXPORTACIONES ---
    def test_menus_full_workflow_and_exports(self):
        menu_payload = {
            "name": "Menú Institucional S1",
            "start_date": "2026-06-01",
            "end_date": "2026-06-07",
            "diet_type": "Normal",
            "daily_budget_limit": 14.0,
            "target_calories": 1000.0,
            "schedule": [
                {
                    "recipe_id": self.recipe.id,
                    "day_of_week": "Lunes",
                    "meal_time": "Cena",
                    "portions": 10,
                },
                {
                    "recipe_id": self.recipe.id,
                    "day_of_week": "Lunes",
                    "meal_time": "Almuerzo",
                    "portions": 10,
                },
            ],
        }

        # Crear menú
        resp_create = self.client.post(
            f"{self.API_PREFIX}/menus/",
            data=json.dumps(menu_payload),
            content_type="application/json",
            **self.admin_headers,
        )
        self.assertEqual(resp_create.status_code, 200)
        menu_data = resp_create.json()
        menu_id = menu_data["id"]
        # Ordenado cronológicamente: Almuerzo antes que Cena
        self.assertEqual([s["meal_time"] for s in menu_data["schedule"]], ["Almuerzo", "Cena"])

        # Receta asignada a menú no se puede eliminar -> 409
        self.assertEqual(
            self.client.delete(f"{self.API_PREFIX}/recipes/{self.recipe.id}", **self.admin_headers).status_code,
            409,
        )

        # Duplicar menú como Asistente -> fechas +7 días y "(Copia)"
        resp_dup = self.client.post(
            f"{self.API_PREFIX}/menus/{menu_id}/duplicate",
            data=json.dumps({}),
            content_type="application/json",
            **self.asistente_headers,
        )
        self.assertEqual(resp_dup.status_code, 200)
        dup_data = resp_dup.json()
        self.assertEqual(dup_data["name"], "Menú Institucional S1 (Copia)")
        self.assertEqual(dup_data["start_date"], "2026-06-08")
        self.assertEqual(dup_data["end_date"], "2026-06-14")

        # Cocina ve daily_budget_limit enmascarado a 0 en listado
        resp_menus_cocina = self.client.get(f"{self.API_PREFIX}/menus/", **self.cocina_headers)
        self.assertEqual(resp_menus_cocina.status_code, 200)
        self.assertTrue(all(float(m["daily_budget_limit"]) == 0.0 for m in resp_menus_cocina.json()))

        # Adecuación: Staff OK, Cocina 403
        resp_adq = self.client.get(f"{self.API_PREFIX}/menus/{menu_id}/adequacy", **self.asistente_headers)
        self.assertEqual(resp_adq.status_code, 200)
        self.assertEqual(resp_adq.json()["status"], "Óptimo")
        self.assertEqual(
            self.client.get(f"{self.API_PREFIX}/menus/{menu_id}/adequacy", **self.cocina_headers).status_code,
            403,
        )

        # Compras single y multi-menú (Admin con costo, Cocina sin costo)
        resp_groc_admin = self.client.get(
            f"{self.API_PREFIX}/menus/{menu_id}/groceries?supply_type=all",
            **self.admin_headers,
        )
        self.assertEqual(resp_groc_admin.status_code, 200)
        self.assertEqual(resp_groc_admin.json()["total_menu_cost"], 42.0)

        resp_groc_cocina = self.client.get(
            f"{self.API_PREFIX}/menus/{menu_id}/groceries?supply_type=all",
            **self.cocina_headers,
        )
        self.assertEqual(resp_groc_cocina.status_code, 200)
        self.assertEqual(resp_groc_cocina.json()["total_menu_cost"], 0.0)

        resp_multi = self.client.get(
            f"{self.API_PREFIX}/menus/groceries/consolidate?menu_ids={menu_id},{dup_data['id']}",
            **self.admin_headers,
        )
        self.assertEqual(resp_multi.status_code, 200)
        self.assertEqual(resp_multi.json()["total_menu_cost"], 84.0)

        # Exportaciones: XLSX groceries para Cocina NO incluye columna de costos
        resp_xlsx_cocina = self.client.get(
            f"{self.API_PREFIX}/menus/{menu_id}/export/groceries?format=xlsx",
            **self.cocina_headers,
        )
        self.assertEqual(resp_xlsx_cocina.status_code, 200)
        wb = load_workbook(BytesIO(resp_xlsx_cocina.content))
        headers = [cell.value for cell in wb.active[5]]
        self.assertNotIn("Costo Estimado (S/.)", headers)

        # Exportación Adequacy PDF: Admin OK, Cocina 403
        resp_adq_pdf = self.client.get(
            f"{self.API_PREFIX}/menus/{menu_id}/export/adequacy?format=pdf",
            **self.admin_headers,
        )
        self.assertEqual(resp_adq_pdf.status_code, 200)
        self.assertEqual(resp_adq_pdf["Content-Type"], "application/pdf")
        self.assertTrue(resp_adq_pdf.content.startswith(b"%PDF"))

        self.assertEqual(
            self.client.get(
                f"{self.API_PREFIX}/menus/{menu_id}/export/adequacy?format=pdf",
                **self.cocina_headers,
            ).status_code,
            403,
        )

        # Exportación Dosificación PDF: Cocina OK
        resp_dosif = self.client.get(
            f"{self.API_PREFIX}/menus/{menu_id}/export/dosification?day_of_week=Lunes",
            **self.cocina_headers,
        )
        self.assertEqual(resp_dosif.status_code, 200)
        self.assertEqual(resp_dosif["Content-Type"], "application/pdf")
        self.assertTrue(resp_dosif.content.startswith(b"%PDF"))