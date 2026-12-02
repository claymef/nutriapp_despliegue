from django.db import models

DAYS_OF_WEEK = [
    "Lunes",
    "Martes",
    "Miércoles",
    "Jueves",
    "Viernes",
    "Sábado",
    "Domingo",
]

MEAL_TIMES = [
    "Desayuno",
    "Media Mañana",
    "Almuerzo",
    "Media Tarde",
    "Cena",
]

DIET_TYPES = [
    "Normal",
    "Blanda",
    "Hiposódica",
    "Hipocalórica",
    "Hiperproteica",
    "Diabética",
    "Vegetariana",
]

DAY_OF_WEEK_ORDER = {day: idx for idx, day in enumerate(DAYS_OF_WEEK)}
MEAL_TIME_ORDER = {meal: idx for idx, meal in enumerate(MEAL_TIMES)}


class Category(models.Model):
    name = models.CharField(max_length=100, unique=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name


class Food(models.Model):
    SUPPLY_TYPE_CHOICES = [
        ("fresco", "Fresco"),
        ("seco", "Seco"),
    ]

    name = models.CharField(max_length=255, unique=True)
    category = models.CharField(max_length=100, null=True, blank=True)
    supply_type = models.CharField(
        max_length=10,
        choices=SUPPLY_TYPE_CHOICES,
        default="fresco",
    )
    edible_portion = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=100.00,
        help_text="Porcentaje de porción comestible (1 a 100)",
    )
    unit = models.CharField(max_length=20)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    price_unit = models.CharField(max_length=20)

    # Perfil nutricional (por 100g/ml o 1 unidad de Peso Neto)
    calories = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    protein = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    carbohydrates = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    fats = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    fiber = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    sodium = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)

    def __str__(self):
        return self.name


class Recipe(models.Model):
    name = models.CharField(max_length=255, unique=True)
    description = models.TextField(null=True, blank=True)
    base_portions = models.PositiveIntegerField(default=1)

    def __str__(self):
        return self.name


class RecipeIngredient(models.Model):
    recipe = models.ForeignKey(Recipe, on_delete=models.CASCADE, related_name='ingredients')
    food = models.ForeignKey(Food, on_delete=models.RESTRICT, related_name='recipe_ingredients')
    quantity = models.DecimalField(max_digits=10, decimal_places=3)

    def __str__(self):
        return f"{self.quantity} {self.food.unit} de {self.food.name}"


class Menu(models.Model):
    DIET_TYPE_CHOICES = [(d, d) for d in DIET_TYPES]

    name = models.CharField(max_length=255, unique=True)
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    diet_type = models.CharField(
        max_length=50,
        choices=DIET_TYPE_CHOICES,
        default="Normal",
    )
    daily_budget_limit = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        default=14.00,
        help_text="Tope presupuestal diario por comensal (S/.)",
    )
    target_calories = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        help_text="Requerimiento calórico diario objetivo por comensal",
    )

    def __str__(self):
        return self.name


class MenuRecipe(models.Model):
    DAY_OF_WEEK_CHOICES = [(d, d) for d in DAYS_OF_WEEK]
    MEAL_TIME_CHOICES = [(m, m) for m in MEAL_TIMES]

    menu = models.ForeignKey(Menu, on_delete=models.CASCADE, related_name='schedule')
    recipe = models.ForeignKey(Recipe, on_delete=models.RESTRICT)
    day_of_week = models.CharField(max_length=20, choices=DAY_OF_WEEK_CHOICES)
    meal_time = models.CharField(max_length=50, choices=MEAL_TIME_CHOICES)
    portions = models.PositiveIntegerField(default=1)

    def __str__(self):
        return f"{self.recipe.name} - {self.day_of_week} ({self.meal_time})"