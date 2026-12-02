import { useState, useEffect } from 'react';
import { apiClient } from '../api/client';
import { Plus, X, Calculator, BookOpen, Copy } from 'lucide-react';
import CreateRecipeModal from '../components/CreateRecipeModal';
import { useAuth } from '../context/AuthContext';

const MACRO_CARDS = [
  { key: 'calories', label: 'Energía', unit: 'kcal', style: 'bg-orange-50 border-orange-200 text-orange-800' },
  { key: 'protein', label: 'Proteínas', unit: 'g', style: 'bg-blue-50 border-blue-200 text-blue-800' },
  { key: 'carbohydrates', label: 'Carbohidratos', unit: 'g', style: 'bg-amber-50 border-amber-200 text-amber-800' },
  { key: 'fats', label: 'Grasas', unit: 'g', style: 'bg-yellow-50 border-yellow-200 text-yellow-800' },
  { key: 'fiber', label: 'Fibra', unit: 'g', style: 'bg-emerald-50 border-emerald-200 text-emerald-800' },
  { key: 'sodium', label: 'Sodio', unit: 'mg', style: 'bg-slate-50 border-slate-200 text-slate-800' },
];

function NutritionGrid({ nutrition }) {
  if (!nutrition) return null;
  return (
    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
      {MACRO_CARDS.map(({ key, label, unit, style }) => (
        <div key={key} className={`rounded-lg border p-2.5 text-center ${style}`}>
          <p className="text-[11px] font-semibold opacity-80">{label}</p>
          <p className="text-sm font-bold mt-0.5">
            {Number(nutrition[key] || 0).toFixed(1)}{' '}
            <span className="text-[11px] font-medium">{unit}</span>
          </p>
        </div>
      ))}
    </div>
  );
}

export default function Recipes() {
  const { canEditContent, canDelete, canViewCosts } = useAuth();
  const [recipes, setRecipes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isEditMode, setIsEditMode] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [inheritData, setInheritData] = useState(null);
  const [viewRecipe, setViewRecipe] = useState(null);
  const [detailNutritionMode, setDetailNutritionMode] = useState('per_portion');

  const [scaleRecipe, setScaleRecipe] = useState(null);
  const [targetPortions, setTargetPortions] = useState(1);
  const [scaledResult, setScaledResult] = useState(null);
  const [scalingLoading, setScalingLoading] = useState(false);
  const [scaleNutritionMode, setScaleNutritionMode] = useState('per_portion');

  useEffect(() => {
    fetchRecipes();
  }, []);

  useEffect(() => {
    if (!scaleRecipe || targetPortions < 1) return;

    let cancelled = false;
    setScalingLoading(true);

    const timer = setTimeout(async () => {
      try {
        const res = await apiClient.get(`/recipes/${scaleRecipe.id}/scale`, {
          params: { target_portions: targetPortions },
        });
        if (!cancelled) setScaledResult(res.data);
      } catch (error) {
        console.error('Error escalando receta:', error);
      } finally {
        if (!cancelled) setScalingLoading(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [scaleRecipe, targetPortions]);

  const fetchRecipes = async () => {
    try {
      const response = await apiClient.get('/recipes/');
      setRecipes(response.data);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenScale = (recipe) => {
    setScaledResult(null);
    setScaleNutritionMode('per_portion');
    setScaleRecipe(recipe);
    setTargetPortions(recipe.base_portions);
  };

  const handleInherit = (recipe) => {
    setIsEditMode(false);
    setInheritData({ ...recipe, name: `${recipe.name} (Copia)` });
    setIsModalOpen(true);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('¿Eliminar esta receta permanentemente?')) return;
    try {
      await apiClient.delete(`/recipes/${id}`);
      fetchRecipes();
    } catch (error) {
      const msg = error.response?.data?.detail || 'Error eliminando receta.';
      alert(msg);
    }
  };

  if (loading) return <div className="text-slate-500 p-6">Cargando recetas...</div>;

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden relative">
      <div className="p-6 border-b border-slate-200 flex justify-between items-center bg-slate-50">
        <h3 className="text-lg font-bold text-slate-800">Recetas y Preparaciones</h3>
        {canEditContent && (
          <button
            onClick={() => {
              setInheritData(null);
              setIsEditMode(false);
              setIsModalOpen(true);
            }}
            className="flex items-center gap-2 bg-[#2B6CB0] hover:bg-[#1A365D] text-white px-4 py-2 rounded-lg font-semibold transition-colors"
          >
            <Plus className="w-4 h-4" /> Nueva Receta
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-100 text-slate-600 text-sm border-b border-slate-200">
              <th className="p-4 font-semibold">Nombre de la Receta</th>
              <th className="p-4 font-semibold">Porciones Base</th>
              <th className="p-4 font-semibold">Insumos</th>
              {canViewCosts && <th className="p-4 font-semibold">Costo / Ración</th>}
              <th className="p-4 font-semibold">Energía / Ración</th>
              <th className="p-4 font-semibold text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {recipes.length === 0 ? (
              <tr>
                <td colSpan={canViewCosts ? 6 : 5} className="p-8 text-center text-slate-500">
                  No hay recetas registradas.
                </td>
              </tr>
            ) : (
              recipes.map((recipe) => (
                <tr key={recipe.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                  <td className="p-4 font-medium text-slate-800">{recipe.name}</td>
                  <td className="p-4 text-slate-600">{recipe.base_portions}</td>
                  <td className="p-4">
                    <span className="bg-emerald-100 text-emerald-800 px-2 py-1 rounded-full text-xs font-semibold shadow-sm">
                      {recipe.ingredients?.length || 0} insumos
                    </span>
                  </td>
                  {canViewCosts && (
                    <td className="p-4 font-semibold text-emerald-700">
                      S/. {Number(recipe.summary?.cost_per_portion || 0).toFixed(2)}
                    </td>
                  )}
                  <td className="p-4 text-slate-700 font-medium">
                    {Number(recipe.summary?.nutrition_per_portion?.calories || 0).toFixed(1)} kcal
                  </td>
                  <td className="p-4 flex gap-2 justify-end">
                    {canEditContent && (
                      <button
                        onClick={() => handleInherit(recipe)}
                        className="flex items-center gap-1 text-emerald-600 hover:text-emerald-800 text-sm font-medium border border-emerald-200 px-3 py-1 rounded hover:bg-emerald-50 bg-white"
                        title="Crear copia modificable"
                      >
                        <Copy className="w-3 h-3" /> Heredar
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setDetailNutritionMode('per_portion');
                        setViewRecipe(recipe);
                      }}
                      className="text-blue-600 hover:text-blue-800 text-sm font-medium border border-blue-200 px-3 py-1 rounded hover:bg-blue-50 bg-white"
                    >
                      Ver detalle
                    </button>
                    <button
                      onClick={() => handleOpenScale(recipe)}
                      className="text-amber-600 hover:text-amber-800 text-sm font-medium border border-amber-200 px-3 py-1 rounded hover:bg-amber-50 bg-white"
                    >
                      Escalar
                    </button>
                    {canEditContent && (
                      <button
                        onClick={() => {
                          setInheritData(recipe);
                          setIsEditMode(true);
                          setIsModalOpen(true);
                        }}
                        className="text-indigo-600 hover:text-indigo-800 text-sm border border-indigo-200 px-3 py-1 rounded"
                      >
                        Editar
                      </button>
                    )}
                    {canDelete && (
                      <button
                        onClick={() => handleDelete(recipe.id)}
                        className="text-red-600 hover:text-red-800 text-sm border border-red-200 px-3 py-1 rounded"
                      >
                        Eliminar
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal de Creación / Herencia / Edición */}
      {isModalOpen && canEditContent && (
        <CreateRecipeModal
          initialData={inheritData}
          isEdit={isEditMode}
          onClose={() => {
            setIsModalOpen(false);
            setInheritData(null);
            setIsEditMode(false);
          }}
          onSuccess={() => {
            setIsModalOpen(false);
            setInheritData(null);
            setIsEditMode(false);
            fetchRecipes();
          }}
        />
      )}

      {/* Modal Ver Detalles */}
      {viewRecipe && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex justify-between items-center p-6 border-b border-slate-200 bg-slate-50">
              <h2 className="text-xl font-bold flex items-center gap-2 text-slate-800">
                <BookOpen className="text-blue-600 w-5 h-5" /> Detalles de Receta
              </h2>
              <button onClick={() => setViewRecipe(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-6">
              <div>
                <h3 className="text-2xl font-bold text-slate-800 mb-1">{viewRecipe.name}</h3>
                <p className="text-slate-600">{viewRecipe.description || 'Sin descripción detallada.'}</p>

                <div className={`grid ${canViewCosts ? 'grid-cols-3' : 'grid-cols-1'} gap-3 mt-4`}>
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                    <p className="text-xs font-semibold text-blue-700">Rinde para</p>
                    <p className="text-lg font-bold text-blue-900">{viewRecipe.base_portions} porciones</p>
                  </div>
                  {canViewCosts && (
                    <>
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                        <p className="text-xs font-semibold text-slate-500">Costo Total (PB)</p>
                        <p className="text-lg font-bold text-slate-800">
                          S/. {Number(viewRecipe.summary?.total_cost || 0).toFixed(2)}
                        </p>
                      </div>
                      <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                        <p className="text-xs font-semibold text-emerald-700">Costo / Ración</p>
                        <p className="text-lg font-bold text-emerald-800">
                          S/. {Number(viewRecipe.summary?.cost_per_portion || 0).toFixed(2)}
                        </p>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {viewRecipe.summary && (
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <h4 className="font-bold text-slate-800">Perfil Nutricional (Peso Neto)</h4>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setDetailNutritionMode('per_portion')}
                        className={`px-2.5 py-1 rounded-md transition-colors ${
                          detailNutritionMode === 'per_portion'
                            ? 'bg-white text-slate-800 shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        Por Ración
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailNutritionMode('total')}
                        className={`px-2.5 py-1 rounded-md transition-colors ${
                          detailNutritionMode === 'total'
                            ? 'bg-white text-slate-800 shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        Total Receta
                      </button>
                    </div>
                  </div>
                  <NutritionGrid
                    nutrition={
                      detailNutritionMode === 'per_portion'
                        ? viewRecipe.summary.nutrition_per_portion
                        : viewRecipe.summary.total_nutrition
                    }
                  />
                </div>
              )}

              <div>
                <h4 className="font-bold text-slate-800 mb-3 border-b pb-2">
                  Ingredientes (Cantidades en Peso Neto)
                </h4>
                <ul className="space-y-2">
                  {viewRecipe.ingredients?.map((ing, idx) => {
                    const ediblePct = Number(ing.food?.edible_portion ?? 100);
                    const grossQty = ediblePct > 0 ? Number(ing.quantity) / (ediblePct / 100) : Number(ing.quantity);
                    const isFresco = (ing.food?.supply_type || 'fresco') === 'fresco';

                    return (
                      <li
                        key={idx}
                        className="flex flex-wrap justify-between items-center gap-2 p-3 bg-slate-50 rounded-lg border border-slate-100"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-700">{ing.food?.name}</span>
                          <span
                            className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                              isFresco
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-amber-100 text-amber-700'
                            }`}
                          >
                            {isFresco ? 'Fresco' : 'Seco'}
                          </span>
                          <span className="text-xs text-slate-500 font-mono">
                            PC {ediblePct}%
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-sm">
                          <span className="font-bold text-slate-700 bg-white px-3 py-1 rounded border border-slate-200">
                            PN: {ing.quantity} {ing.food?.unit}
                          </span>
                          <span className="font-semibold text-amber-700 bg-amber-50 px-3 py-1 rounded border border-amber-200">
                            PB: {grossQty.toFixed(2)} {ing.food?.unit}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                  {!viewRecipe.ingredients?.length && (
                    <li className="text-slate-500">No hay ingredientes registrados.</li>
                  )}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Escalar Receta */}
      {scaleRecipe && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex justify-between items-center p-6 border-b border-slate-200 bg-slate-50">
              <h2 className="text-xl font-bold flex items-center gap-2 text-slate-800">
                <Calculator className="text-amber-600 w-5 h-5" /> Calculadora de Porciones y Dosificación
              </h2>
              <button onClick={() => setScaleRecipe(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 bg-amber-50 p-4 rounded-lg border border-amber-200">
                <div>
                  <h3 className="text-lg font-bold text-slate-800">{scaleRecipe.name}</h3>
                  <p className="text-xs text-slate-600">
                    Receta base: {scaleRecipe.base_portions} porciones · Peso Bruto (limpieza) vs. Peso Neto (olla)
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <label className="text-sm font-semibold text-slate-700">Porciones deseadas:</label>
                  <input
                    type="number"
                    min="1"
                    value={targetPortions}
                    onChange={(e) => setTargetPortions(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-28 p-2 border border-amber-300 rounded-lg bg-white font-bold text-center"
                  />
                </div>
              </div>

              {scaledResult && (
                <>
                  <div className={`grid grid-cols-2 ${canViewCosts ? 'sm:grid-cols-4' : 'sm:grid-cols-2'} gap-3`}>
                    {canViewCosts && (
                      <>
                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                          <p className="text-xs font-semibold text-slate-500">Costo Total (Compras)</p>
                          <p className="text-xl font-bold text-slate-800">
                            S/. {Number(scaledResult.total_cost || 0).toFixed(2)}
                          </p>
                        </div>
                        <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                          <p className="text-xs font-semibold text-emerald-700">Costo / Ración</p>
                          <p className="text-xl font-bold text-emerald-800">
                            S/. {Number(scaledResult.cost_per_portion || 0).toFixed(2)}
                          </p>
                        </div>
                      </>
                    )}
                    <div className="bg-orange-50 border border-orange-200 rounded-lg p-3">
                      <p className="text-xs font-semibold text-orange-700">Energía / Ración</p>
                      <p className="text-xl font-bold text-orange-800">
                        {Number(scaledResult.nutrition_per_portion?.calories || 0).toFixed(1)} kcal
                      </p>
                    </div>
                    <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                      <p className="text-xs font-semibold text-blue-700">Energía Total</p>
                      <p className="text-xl font-bold text-blue-800">
                        {Number(scaledResult.total_calories || 0).toFixed(1)} kcal
                      </p>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <h4 className="font-bold text-slate-800 text-sm">
                        Perfil Nutricional Completo (Peso Neto)
                      </h4>
                      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() => setScaleNutritionMode('per_portion')}
                          className={`px-2.5 py-1 rounded-md transition-colors ${
                            scaleNutritionMode === 'per_portion'
                              ? 'bg-white text-slate-800 shadow-sm'
                              : 'text-slate-500'
                          }`}
                        >
                          Por Ración (1)
                        </button>
                        <button
                          type="button"
                          onClick={() => setScaleNutritionMode('total')}
                          className={`px-2.5 py-1 rounded-md transition-colors ${
                            scaleNutritionMode === 'total'
                              ? 'bg-white text-slate-800 shadow-sm'
                              : 'text-slate-500'
                          }`}
                        >
                          Total ({scaledResult.target_portions} porc.)
                        </button>
                      </div>
                    </div>
                    <NutritionGrid
                      nutrition={
                        scaleNutritionMode === 'per_portion'
                          ? scaledResult.nutrition_per_portion
                          : scaledResult.total_nutrition
                      }
                    />
                  </div>
                </>
              )}

              {scalingLoading ? (
                <div className="text-center py-6 text-slate-500 text-sm">
                  Calculando merma y cantidades...
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600 text-xs uppercase border-b border-slate-200">
                        <th className="p-3 font-semibold">Ingrediente</th>
                        <th className="p-3 font-semibold text-center">% PC</th>
                        <th className="p-3 font-semibold text-right">Peso Neto (PN)</th>
                        <th className="p-3 font-semibold text-right text-amber-700">Peso Bruto (Compra)</th>
                        {canViewCosts && <th className="p-3 font-semibold text-right">Costo Est.</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {scaledResult?.required_ingredients?.map((ing, idx) => {
                        const isFresco = (ing.supply_type || 'fresco') === 'fresco';
                        return (
                          <tr key={idx} className="hover:bg-slate-50">
                            <td className="p-3">
                              <span className="text-slate-800 font-medium">{ing.food_name}</span>
                              <span
                                className={`ml-2 text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                                  isFresco
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-amber-100 text-amber-700'
                                }`}
                              >
                                {isFresco ? 'Fresco' : 'Seco'}
                              </span>
                            </td>
                            <td className="p-3 text-center font-mono text-xs text-slate-600">
                              {ing.edible_portion}%
                            </td>
                            <td className="p-3 text-right text-slate-700 font-medium">
                              {ing.net_quantity} {ing.unit}
                            </td>
                            <td className="p-3 text-right font-bold text-amber-700 bg-amber-50/40">
                              {ing.gross_quantity} {ing.unit}
                            </td>
                            {canViewCosts && (
                              <td className="p-3 text-right text-slate-800 font-semibold">
                                S/. {Number(ing.cost || 0).toFixed(2)}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  onClick={() => setScaleRecipe(null)}
                  className="px-4 py-2 text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-50 font-medium"
                >
                  Cerrar
                </button>
                {canEditContent && (
                  <button
                    onClick={() => {
                      const factor = targetPortions / scaleRecipe.base_portions;
                      const scaledData = {
                        ...scaleRecipe,
                        name: `${scaleRecipe.name} (${targetPortions} porciones)`,
                        base_portions: targetPortions,
                        ingredients: scaleRecipe.ingredients.map((ing) => ({
                          ...ing,
                          quantity: Number((ing.quantity * factor).toFixed(3)),
                        })),
                      };

                      setScaleRecipe(null);
                      setIsEditMode(false);
                      setInheritData(scaledData);
                      setIsModalOpen(true);
                    }}
                    className="px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 font-medium flex items-center gap-2"
                  >
                    Guardar como nueva receta
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}