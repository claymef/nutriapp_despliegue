from datetime import date
from typing import List, Optional
from ninja import ModelSchema, Schema

from .models import Category, Food, Menu, MenuRecipe, Recipe, RecipeIngredient
from .services import calculate_recipe_totals, sort_menu_schedule


class CategorySchemaIn(Schema):
    name: str


class CategorySchemaOut(ModelSchema):
    class Meta:
        model = Category
        fields = ['id', 'name']


class FoodSchemaIn(ModelSchema):
    class Meta:
        model = Food
        exclude = ['id']


class FoodSchemaOut(ModelSchema):
    class Meta:
        model = Food
        fields = '__all__'


class NutritionProfileOut(Schema):
    calories: float
    protein: float
    carbohydrates: float
    fats: float
    fiber: float
    sodium: float


class IngredientSchemaIn(Schema):
    food_id: int
    quantity: float


class IngredientSchemaOut(ModelSchema):
    food: FoodSchemaOut

    class Meta:
        model = RecipeIngredient
        fields = ['id', 'quantity']


class RecipeSchemaIn(Schema):
    name: str
    description: Optional[str] = None
    base_portions: int = 1
    ingredients: List[IngredientSchemaIn]


class RecipeSummaryOut(Schema):
    total_cost: float
    cost_per_portion: float
    total_nutrition: NutritionProfileOut
    nutrition_per_portion: NutritionProfileOut


class RecipeSchemaOut(ModelSchema):
    ingredients: List[IngredientSchemaOut]
    summary: RecipeSummaryOut

    class Meta:
        model = Recipe
        fields = ['id', 'name', 'description', 'base_portions']

    @staticmethod
    def resolve_summary(obj):
        totals = calculate_recipe_totals(obj, obj.base_portions or 1)
        return {
            "total_cost": totals["total_cost"],
            "cost_per_portion": totals["cost_per_portion"],
            "total_nutrition": totals["total_nutrition"],
            "nutrition_per_portion": totals["nutrition_per_portion"],
        }


class ScaledIngredientOut(Schema):
    food_name: str
    supply_type: str
    edible_portion: float
    net_quantity: float
    gross_quantity: float
    required_quantity: float
    unit: str
    cost: float


class ScaledRecipeOut(Schema):
    target_portions: int
    total_cost: float
    cost_per_portion: float
    total_calories: float
    total_nutrition: NutritionProfileOut
    nutrition_per_portion: NutritionProfileOut
    required_ingredients: List[ScaledIngredientOut]


class MenuRecipeSchemaIn(Schema):
    recipe_id: int
    day_of_week: str
    meal_time: str
    portions: int


class MenuSchemaIn(Schema):
    name: str
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    diet_type: str = "Normal"
    daily_budget_limit: float = 14.00
    target_calories: float
    schedule: List[MenuRecipeSchemaIn]


class MenuDuplicateRequest(Schema):
    name: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None


class MenuRecipeSchemaOut(ModelSchema):
    recipe: RecipeSchemaOut

    class Meta:
        model = MenuRecipe
        fields = ['id', 'day_of_week', 'meal_time', 'portions']


class MenuSchemaOut(ModelSchema):
    schedule: List[MenuRecipeSchemaOut]

    class Meta:
        model = Menu
        fields = [
            'id',
            'name',
            'start_date',
            'end_date',
            'diet_type',
            'daily_budget_limit',
            'target_calories',
        ]

    @staticmethod
    def resolve_schedule(obj):
        return sort_menu_schedule(obj.schedule.all())


class DailyAdequacyOut(Schema):
    day_of_week: str
    meals_count: int
    meal_times: List[str]
    total_calories: float
    adequacy_percentage: float
    status: str
    nutrition: NutritionProfileOut
    cost_per_diner: float
    total_day_cost: float
    budget_limit: float
    budget_difference: float
    is_over_budget: bool
    budget_status: str


class AdequacyReportOut(Schema):
    menu_name: str
    diet_type: str
    start_date: Optional[date]
    end_date: Optional[date]
    planned_days: int
    cycle_days: Optional[int]
    target_calories: float
    total_calories: float
    adequacy_percentage: float
    status: str
    total_cost: float
    total_nutrition: NutritionProfileOut
    daily_budget_limit: float
    average_daily_cost_per_diner: float
    budget_difference: float
    is_over_budget: bool
    any_day_over_budget: bool
    days_over_budget: List[str]
    budget_status: str
    daily_breakdown: List[DailyAdequacyOut]


class GroceryItemOut(Schema):
    food_name: str
    category: Optional[str]
    supply_type: str
    edible_portion: float
    net_quantity: float
    total_quantity: float
    unit: str
    estimated_cost: float
    source_menus: List[str] = []


class GroceryListOut(Schema):
    menu_name: str
    menus_included: List[str] = []
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    supply_type_filter: str = "all"
    total_menu_cost: float
    items: List[GroceryItemOut]