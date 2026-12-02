import { useState, useEffect } from 'react';
import { apiClient } from '../api/client';
import {
  Plus,
  X,
  CalendarDays,
  ClipboardList,
  Activity,
  Target,
  Flame,
  PieChart,
  ShoppingCart,
  AlertTriangle,
  CheckCircle2,
  Wallet,
  Grid3X3,
  Copy,
  FileSpreadsheet,
  FileText,
  ChefHat,
  Layers,
} from 'lucide-react';
import CreateRecipeModal from '../components/CreateRecipeModal';
import { useAuth } from '../context/AuthContext';

const DAYS_OF_WEEK = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
  'Domingo',
];

const MEAL_TIMES = [
  'Desayuno',
  'Media Mañana',
  'Almuerzo',
  'Media Tarde',
  'Cena',
];

const DIET_TYPES = [
  'Normal',
  'Blanda',
  'Hiposódica',
  'Hipocalórica',
  'Hiperproteica',
  'Diabética',
  'Vegetariana',
];

const EMPTY_MENU = {
  name: '',
  start_date: '',
  end_date: '',
  diet_type: 'Normal',
  daily_budget_limit: 14.0,
  target_calories: 2000,
  schedule: [],
};

const MENU_MACROS = [
  { key: 'protein', label: 'Proteínas', unit: 'g', style: 'bg-blue-50 border-blue-200 text-blue-800' },
  { key: 'carbohydrates', label: 'Carbohidratos', unit: 'g', style: 'bg-amber-50 border-amber-200 text-amber-800' },
  { key: 'fats', label: 'Grasas', unit: 'g', style: 'bg-yellow-50 border-yellow-200 text-yellow-800' },
  { key: 'fiber', label: 'Fibra', unit: 'g', style: 'bg-emerald-50 border-emerald-200 text-emerald-800' },
  { key: 'sodium', label: 'Sodio', unit: 'mg', style: 'bg-slate-50 border-slate-200 text-slate-800' },
];

const formatDateShort = (isoDate) => {
  if (!isoDate) return null;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
};

const addDaysISO = (isoDate, days) => {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
};

const normalizeLegacyMealTime = (mealTime) => {
  if (MEAL_TIMES.includes(mealTime)) return mealTime;
  if (mealTime === 'Refrigerio') return 'Media Mañana';
  return 'Almuerzo';
};

export default function Menus() {
  const { canEditContent, canDelete, canViewCosts } = useAuth();

  const [menus, setMenus] = useState([]);
  const [recipes, setRecipes] = useState([]);
  const [editMenuId, setEditMenuId] = useState(null);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [activeDayTab, setActiveDayTab] = useState('Lunes');
  const [defaultPortions, setDefaultPortions] = useState(1);

  const [showQuickRecipe, setShowQuickRecipe] = useState(false);
  const [activeReport, setActiveReport] = useState(null);
  const [gridMenu, setGridMenu] = useState(null);
  const [dosificationDay, setDosificationDay] = useState('');

  const [duplicateTarget, setDuplicateTarget] = useState(null);
  const [duplicateForm, setDuplicateForm] = useState({ name: '', start_date: '', end_date: '' });

  const [groceryFilters, setGroceryFilters] = useState({
    mode: 'single',
    singleMenuId: null,
    selectedMenuIds: [],
    supplyType: 'all',
    startDate: '',
    endDate: '',
  });

  const [formData, setFormData] = useState(EMPTY_MENU);

  useEffect(() => {
    fetchMenus();
    fetchRecipes();
  }, []);

  const fetchMenus = async () => {
    try {
      const res = await apiClient.get('/menus/');
      setMenus(res.data);
    } catch (error) {
      console.error(error);
    }
  };

  const fetchRecipes = async () => {
    try {
      const res = await apiClient.get('/recipes/');
      setRecipes(res.data);
    } catch (error) {
      console.error(error);
    }
  };

  const downloadFile = async (url, filename) => {
    try {
      const res = await apiClient.get(url, { responseType: 'blob' });
      const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = blobUrl;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (error) {
      console.error(error);
      alert(error.response?.data?.detail || 'No se pudo descargar el archivo.');
    }
  };

  const resetForm = () => {
    setIsCreateOpen(false);
    setEditMenuId(null);
    setActiveDayTab('Lunes');
    setDefaultPortions(1);
    setFormData(EMPTY_MENU);
  };

  const handleOpenCreate = () => {
    setEditMenuId(null);
    setActiveDayTab('Lunes');
    setDefaultPortions(1);
    setFormData(EMPTY_MENU);
    setIsCreateOpen(true);
  };

  const handleOpenDuplicate = (menu) => {
    setDuplicateTarget(menu);
    setDuplicateForm({
      name: `${menu.name} (Copia)`,
      start_date: addDaysISO(menu.start_date, 7),
      end_date: addDaysISO(menu.end_date, 7),
    });
  };

  const handleConfirmDuplicate = async (e) => {
    e.preventDefault();
    if (!duplicateTarget) return;
    try {
      await apiClient.post(`/menus/${duplicateTarget.id}/duplicate`, {
        name: duplicateForm.name.trim() || null,
        start_date: duplicateForm.start_date || null,
        end_date: duplicateForm.end_date || null,
      });
      setDuplicateTarget(null);
      fetchMenus();
    } catch (error) {
      alert(error.response?.data?.detail || 'Error al duplicar el menú.');
    }
  };

  const handleAddMealToSlot = (dayOfWeek, mealTime) => {
    setFormData((prev) => ({
      ...prev,
      schedule: [
        ...prev.schedule,
        {
          day_of_week: dayOfWeek,
          meal_time: mealTime,
          recipe_id: '',
          portions: Number(defaultPortions) > 0 ? Number(defaultPortions) : 1,
        },
      ],
    }));
  };

  const handleScheduleChange = (index, field, value) => {
    setFormData((prev) => {
      const next = [...prev.schedule];
      next[index] = { ...next[index], [field]: value };
      return { ...prev, schedule: next };
    });
  };

  const handleRemoveScheduleItem = (index) => {
    setFormData((prev) => {
      const next = [...prev.schedule];
      next.splice(index, 1);
      return { ...prev, schedule: next };
    });
  };

  const handleDeleteMenu = async (id) => {
    if (!window.confirm('¿Eliminar menú?')) return;
    try {
      await apiClient.delete(`/menus/${id}`);
      fetchMenus();
    } catch (error) {
      alert(error.response?.data?.detail || 'Error al eliminar el menú.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (formData.schedule.length === 0) {
      return alert('Agrega al menos una comida en el cronograma.');
    }

    if (formData.start_date && formData.end_date && formData.end_date < formData.start_date) {
      return alert('La fecha de fin no puede ser anterior a la fecha de inicio.');
    }

    if (Number(formData.daily_budget_limit) <= 0) {
      return alert('El tope presupuestal diario debe ser mayor a 0.');
    }

    const incomplete = formData.schedule.find((s) => !s.recipe_id || Number(s.portions) <= 0);
    if (incomplete) {
      setActiveDayTab(incomplete.day_of_week);
      return alert(
        `Completa la receta y porciones en ${incomplete.day_of_week} (${incomplete.meal_time}).`
      );
    }

    const payload = {
      name: formData.name.trim(),
      start_date: formData.start_date || null,
      end_date: formData.end_date || null,
      diet_type: formData.diet_type || 'Normal',
      daily_budget_limit: Number(formData.daily_budget_limit),
      target_calories: Number(formData.target_calories),
      schedule: formData.schedule.map((item) => ({
        day_of_week: item.day_of_week,
        meal_time: item.meal_time,
        recipe_id: Number(item.recipe_id),
        portions: Number(item.portions),
      })),
    };

    try {
      if (editMenuId) {
        await apiClient.put(`/menus/${editMenuId}`, payload);
      } else {
        await apiClient.post('/menus/', payload);
      }
      resetForm();
      fetchMenus();
    } catch (error) {
      console.error(error);
      alert(error.response?.data?.detail || 'Error al guardar el menú.');
    }
  };

  const handleEditMenu = (menu) => {
    const mappedSchedule = menu.schedule.map((s) => ({
      day_of_week: s.day_of_week,
      meal_time: normalizeLegacyMealTime(s.meal_time),
      recipe_id: s.recipe.id,
      portions: s.portions,
    }));

    setFormData({
      name: menu.name,
      start_date: menu.start_date || '',
      end_date: menu.end_date || '',
      diet_type: menu.diet_type || 'Normal',
      daily_budget_limit: Number(menu.daily_budget_limit ?? 14.0),
      target_calories: Number(menu.target_calories),
      schedule: mappedSchedule,
    });
    setActiveDayTab(mappedSchedule[0]?.day_of_week || 'Lunes');
    setDefaultPortions(mappedSchedule[0]?.portions || 1);
    setEditMenuId(menu.id);
    setIsCreateOpen(true);
  };

  const buildGroceryQueryString = (filters) => {
    const params = new URLSearchParams();
    if (filters.supplyType) params.set('supply_type', filters.supplyType);
    if (filters.startDate) params.set('start_date', filters.startDate);
    if (filters.endDate) params.set('end_date', filters.endDate);
    if (filters.mode === 'multi' && filters.selectedMenuIds.length > 0) {
      params.set('menu_ids', filters.selectedMenuIds.join(','));
    }
    return params.toString();
  };

  const loadGroceriesWithFilters = async (nextFilters) => {
    if (nextFilters.startDate && nextFilters.endDate && nextFilters.endDate < nextFilters.startDate) {
      return alert('La fecha de fin no puede ser anterior a la fecha de inicio.');
    }
    setGroceryFilters(nextFilters);
    const qs = buildGroceryQueryString(nextFilters);
    const endpoint =
      nextFilters.mode === 'single' && nextFilters.singleMenuId
        ? `/menus/${nextFilters.singleMenuId}/groceries?${qs}`
        : `/menus/groceries/consolidate?${qs}`;

    try {
      const res = await apiClient.get(endpoint);
      setActiveReport({ type: 'groceries', data: res.data });
    } catch (error) {
      console.error(error);
      alert('No se pudo calcular el consolidado de víveres.');
    }
  };

  const handleExportGroceries = (format) => {
    const qs = buildGroceryQueryString(groceryFilters);
    const url =
      groceryFilters.mode === 'single' && groceryFilters.singleMenuId
        ? `/menus/${groceryFilters.singleMenuId}/export/groceries?format=${format}&${qs}`
        : `/menus/groceries/consolidate/export?format=${format}&${qs}`;
    downloadFile(url, `lista_compras_${groceryFilters.supplyType}.${format}`);
  };

  const viewReport = async (menuId, type) => {
    if (type === 'groceries') {
      const initialFilters = {
        mode: 'single',
        singleMenuId: menuId,
        selectedMenuIds: [menuId],
        supplyType: 'all',
        startDate: '',
        endDate: '',
      };
      await loadGroceriesWithFilters(initialFilters);
      return;
    }

    try {
      const res = await apiClient.get(`/menus/${menuId}/adequacy`);
      setActiveReport({ type: 'adequacy', menuId, data: res.data });
    } catch (error) {
      console.error(error);
      alert(error.response?.data?.detail || 'No se pudo generar el reporte de adecuación.');
    }
  };

  const openMultiMenuGroceries = () => {
    const initialFilters = {
      mode: 'multi',
      singleMenuId: menus[0]?.id || null,
      selectedMenuIds: [],
      supplyType: 'all',
      startDate: '',
      endDate: '',
    };
    loadGroceriesWithFilters(initialFilters);
  };

  const groceryItems = activeReport?.type === 'groceries' ? activeReport.data.items || [] : [];
  const frescosCount = groceryItems.filter((i) => (i.supply_type || 'fresco') === 'fresco').length;
  const secosCount = groceryItems.filter((i) => i.supply_type === 'seco').length;

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
      <div className="p-6 border-b border-slate-200 flex flex-wrap justify-between items-center gap-3 bg-slate-50">
        <div>
          <h3 className="text-lg font-bold text-slate-800">Menús y Cronogramas Semanales</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Planificación por tipo de dieta, 5 tiempos de comida y reportes para cocina/logística.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={openMultiMenuGroceries}
            className="flex items-center gap-2 bg-white text-[#1A365D] border border-slate-300 px-4 py-2 rounded-lg font-semibold hover:bg-slate-100 transition-colors"
          >
            <Layers className="w-4 h-4 text-[#2B6CB0]" /> Consolidado Multi-Menú
          </button>
          {canEditContent && (
            <button
              onClick={handleOpenCreate}
              className="flex items-center gap-2 bg-[#2B6CB0] text-white px-4 py-2 rounded-lg font-semibold hover:bg-[#1A365D] transition-colors"
            >
              <CalendarDays className="w-4 h-4" /> Planificar Menú
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-100 text-slate-600 text-sm border-b border-slate-200">
              <th className="p-4 font-semibold">Menú / Dieta</th>
              <th className="p-4 font-semibold">Vigencia</th>
              <th className="p-4 font-semibold">
                {canViewCosts ? 'Meta y Presupuesto' : 'Meta Calórica'}
              </th>
              <th className="p-4 font-semibold">Programación</th>
              <th className="p-4 font-semibold text-right">Operación y Reportes</th>
            </tr>
          </thead>
          <tbody>
            {menus.length === 0 ? (
              <tr>
                <td colSpan="5" className="p-8 text-center text-slate-500">
                  No hay menús registrados.
                </td>
              </tr>
            ) : (
              menus.map((m) => {
                const uniqueDays = new Set(m.schedule.map((s) => s.day_of_week)).size;
                return (
                  <tr key={m.id} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="p-4">
                      <p className="font-semibold text-slate-800">{m.name}</p>
                      <span className="inline-block mt-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                        Dieta {m.diet_type || 'Normal'}
                      </span>
                    </td>
                    <td className="p-4 text-sm text-slate-600">
                      {m.start_date || m.end_date ? (
                        <span>
                          {formatDateShort(m.start_date) || '—'} al {formatDateShort(m.end_date) || '—'}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">Sin rango definido</span>
                      )}
                    </td>
                    <td className="p-4 text-sm text-slate-600">
                      <div className="font-medium text-slate-700">{m.target_calories} kcal/día</div>
                      {canViewCosts && (
                        <div className="text-xs text-emerald-700 font-semibold">
                          Tope: S/. {Number(m.daily_budget_limit ?? 14).toFixed(2)}/día
                        </div>
                      )}
                    </td>
                    <td className="p-4 text-slate-600">
                      <span className="bg-slate-100 px-2.5 py-1 rounded text-xs font-semibold border border-slate-200">
                        {uniqueDays} {uniqueDays === 1 ? 'día' : 'días'} · {m.schedule.length} platos
                      </span>
                    </td>
                    <td className="p-4 flex flex-wrap gap-1.5 justify-end">
                      <button
                        onClick={() => {
                          setDosificationDay('');
                          setGridMenu(m);
                        }}
                        className="flex items-center gap-1 text-slate-700 hover:bg-slate-100 px-2.5 py-1.5 rounded border border-slate-300 text-xs font-semibold transition-colors bg-white"
                      >
                        <Grid3X3 className="w-3.5 h-3.5" /> Grilla
                      </button>
                      <button
                        onClick={() =>
                          downloadFile(
                            `/menus/${m.id}/export/dosification`,
                            `dosificacion_cocina_${m.id}.pdf`
                          )
                        }
                        className="flex items-center gap-1 text-amber-800 hover:bg-amber-50 px-2.5 py-1.5 rounded border border-amber-200 text-xs font-semibold transition-colors bg-white"
                        title="Descargar Hoja de Dosificación para Cocineros (sin costos)"
                      >
                        <ChefHat className="w-3.5 h-3.5" /> Cocina PDF
                      </button>
                      {canViewCosts && (
                        <button
                          onClick={() => viewReport(m.id, 'adequacy')}
                          className="flex items-center gap-1 text-[#2F855A] hover:bg-green-50 px-2.5 py-1.5 rounded border border-green-200 text-xs font-semibold transition-colors bg-white"
                        >
                          <Activity className="w-3.5 h-3.5" /> Adecuación
                        </button>
                      )}
                      <button
                        onClick={() => viewReport(m.id, 'groceries')}
                        className="flex items-center gap-1 text-[#2B6CB0] hover:bg-blue-50 px-2.5 py-1.5 rounded border border-blue-200 text-xs font-semibold transition-colors bg-white"
                      >
                        <ShoppingCart className="w-3.5 h-3.5" /> Víveres
                      </button>
                      {canEditContent && (
                        <>
                          <button
                            onClick={() => handleOpenDuplicate(m)}
                            className="flex items-center gap-1 text-purple-700 hover:bg-purple-50 px-2.5 py-1.5 rounded border border-purple-200 text-xs font-semibold transition-colors bg-white"
                            title="Copiar menú para la siguiente semana"
                          >
                            <Copy className="w-3.5 h-3.5" /> Duplicar
                          </button>
                          <button
                            onClick={() => handleEditMenu(m)}
                            className="text-indigo-600 hover:text-indigo-800 text-xs border border-indigo-200 px-2.5 py-1.5 rounded bg-white font-semibold"
                          >
                            Editar
                          </button>
                        </>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => handleDeleteMenu(m.id)}
                          className="text-red-600 hover:text-red-800 text-xs border border-red-200 px-2.5 py-1.5 rounded bg-white font-semibold"
                        >
                          Eliminar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Duplicar Menú */}
      {duplicateTarget && canEditContent && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="flex justify-between items-center p-5 border-b border-slate-200">
              <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <Copy className="w-5 h-5 text-purple-600" /> Duplicar Menú
              </h3>
              <button onClick={() => setDuplicateTarget(null)}>
                <X className="w-5 h-5 text-slate-400 hover:text-slate-600" />
              </button>
            </div>
            <form onSubmit={handleConfirmDuplicate} className="p-5 space-y-4">
              <p className="text-xs text-slate-500">
                Se copiarán todos los platos, tiempos de comida y raciones de{' '}
                <strong>{duplicateTarget.name}</strong>. Si el menú tenía fechas, se desplazaron
                automáticamente +7 días.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombre del nuevo menú
                </label>
                <input
                  type="text"
                  required
                  value={duplicateForm.name}
                  onChange={(e) => setDuplicateForm((prev) => ({ ...prev, name: e.target.value }))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Fecha de Inicio
                  </label>
                  <input
                    type="date"
                    value={duplicateForm.start_date}
                    onChange={(e) =>
                      setDuplicateForm((prev) => ({ ...prev, start_date: e.target.value }))
                    }
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Fecha de Fin
                  </label>
                  <input
                    type="date"
                    min={duplicateForm.start_date || undefined}
                    value={duplicateForm.end_date}
                    onChange={(e) =>
                      setDuplicateForm((prev) => ({ ...prev, end_date: e.target.value }))
                    }
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDuplicateTarget(null)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-purple-600 text-white rounded-lg text-sm font-semibold hover:bg-purple-700"
                >
                  Crear Copia
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Crear / Editar Menú */}
      {isCreateOpen && canEditContent && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-40 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-5xl max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center p-6 border-b border-slate-200 sticky top-0 bg-white z-10">
              <h2 className="text-xl font-bold text-slate-800">
                {editMenuId ? 'Editar Cronograma Semanal' : 'Planificar Cronograma Semanal'}
              </h2>
              <button type="button" onClick={resetForm}>
                <X className="w-6 h-6 text-slate-400 hover:text-slate-600" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div className="md:col-span-2">
                  <label className="block text-sm font-semibold text-slate-700 mb-1">
                    Nombre del Menú (Ej: Semana 1 - Diciembre)
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white focus:ring-2 focus:ring-[#2B6CB0] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">
                    Tipo de Dieta
                  </label>
                  <select
                    value={formData.diet_type}
                    onChange={(e) => setFormData((prev) => ({ ...prev, diet_type: e.target.value }))}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white focus:ring-2 focus:ring-[#2B6CB0] outline-none"
                  >
                    {DIET_TYPES.map((diet) => (
                      <option key={diet} value={diet}>
                        {diet}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">
                    Fecha de Inicio
                  </label>
                  <input
                    type="date"
                    value={formData.start_date}
                    onChange={(e) => setFormData((prev) => ({ ...prev, start_date: e.target.value }))}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white focus:ring-2 focus:ring-[#2B6CB0] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">
                    Fecha de Fin
                  </label>
                  <input
                    type="date"
                    min={formData.start_date || undefined}
                    value={formData.end_date}
                    onChange={(e) => setFormData((prev) => ({ ...prev, end_date: e.target.value }))}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white focus:ring-2 focus:ring-[#2B6CB0] outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">
                      Meta (Kcal/día)
                    </label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={formData.target_calories}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, target_calories: e.target.value }))
                      }
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white focus:ring-2 focus:ring-[#2B6CB0] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">
                      Tope (S/./día)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={formData.daily_budget_limit}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, daily_budget_limit: e.target.value }))
                      }
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white focus:ring-2 focus:ring-[#2B6CB0] outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-3">
                  <div className="flex items-center gap-4">
                    <h4 className="font-bold text-slate-800 text-lg">
                      Grilla Diaria (5 Tiempos de Comida)
                    </h4>
                    <button
                      type="button"
                      onClick={() => setShowQuickRecipe(true)}
                      className="text-sm text-[#2B6CB0] font-bold hover:underline"
                    >
                      + Registrar receta faltante
                    </button>
                  </div>

                  <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-sm">
                    <span className="text-slate-600 font-medium">Raciones por defecto:</span>
                    <input
                      type="number"
                      min="1"
                      value={defaultPortions}
                      onChange={(e) => setDefaultPortions(e.target.value)}
                      className="w-20 border border-slate-300 rounded px-2 py-1 bg-white text-center font-semibold"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
                  {DAYS_OF_WEEK.map((day) => {
                    const count = formData.schedule.filter((s) => s.day_of_week === day).length;
                    const isActive = activeDayTab === day;
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => setActiveDayTab(day)}
                        className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors flex items-center gap-1.5 border ${
                          isActive
                            ? 'bg-[#2B6CB0] text-white border-[#2B6CB0] shadow-sm'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {day}
                        {count > 0 && (
                          <span
                            className={`text-xs px-1.5 py-0.5 rounded-full ${
                              isActive
                                ? 'bg-white/20 text-white'
                                : 'bg-blue-50 text-[#2B6CB0]'
                            }`}
                          >
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-3">
                  {MEAL_TIMES.map((mealTime, mealIdx) => {
                    const slotEntries = formData.schedule
                      .map((item, globalIndex) => ({ item, globalIndex }))
                      .filter(
                        ({ item }) =>
                          item.day_of_week === activeDayTab && item.meal_time === mealTime
                      );

                    return (
                      <div
                        key={mealTime}
                        className="border border-slate-200 rounded-xl overflow-hidden bg-white"
                      >
                        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full bg-[#1A365D] text-white text-xs font-bold flex items-center justify-center">
                              {mealIdx + 1}
                            </span>
                            <span className="font-bold text-slate-800 text-sm">{mealTime}</span>
                            <span className="text-xs text-slate-400">
                              ({slotEntries.length}{' '}
                              {slotEntries.length === 1 ? 'plato' : 'platos'})
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAddMealToSlot(activeDayTab, mealTime)}
                            className="flex items-center gap-1 text-xs bg-[#2F855A] text-white px-2.5 py-1 rounded-md font-semibold hover:bg-[#276749] transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" /> Agregar Receta
                          </button>
                        </div>

                        <div className="p-3 space-y-2">
                          {slotEntries.length === 0 ? (
                            <p className="text-xs text-slate-400 italic px-1">
                              Sin recetas asignadas para {mealTime.toLowerCase()} del {activeDayTab}.
                            </p>
                          ) : (
                            slotEntries.map(({ item, globalIndex }) => (
                              <div
                                key={globalIndex}
                                className="flex flex-wrap sm:flex-nowrap gap-3 items-center bg-slate-50/70 p-2.5 rounded-lg border border-slate-200"
                              >
                                <select
                                  required
                                  value={item.recipe_id}
                                  onChange={(e) =>
                                    handleScheduleChange(globalIndex, 'recipe_id', e.target.value)
                                  }
                                  className="flex-1 border border-slate-300 rounded-lg px-3 py-2 bg-white text-sm outline-none focus:ring-2 focus:ring-[#2B6CB0]"
                                >
                                  <option value="">Seleccione Receta...</option>
                                  {recipes.map((r) => (
                                    <option key={r.id} value={r.id}>
                                      {r.name} (S/. {Number(r.summary?.cost_per_portion || 0).toFixed(2)}/porc ·{' '}
                                      {Number(r.summary?.nutrition_per_portion?.calories || 0).toFixed(0)} kcal)
                                    </option>
                                  ))}
                                </select>

                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-semibold text-slate-500">Raciones</span>
                                  <input
                                    type="number"
                                    min="1"
                                    required
                                    value={item.portions}
                                    onChange={(e) =>
                                      handleScheduleChange(globalIndex, 'portions', e.target.value)
                                    }
                                    className="w-24 border border-slate-300 rounded-lg px-3 py-2 bg-white text-sm text-center outline-none focus:ring-2 focus:ring-[#2B6CB0]"
                                  />
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleRemoveScheduleItem(globalIndex)}
                                  className="text-slate-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50 transition-colors"
                                  title="Quitar plato"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-between items-center pt-6 border-t border-slate-200">
                <span className="text-xs text-slate-500">
                  Total programado en el ciclo: <strong>{formData.schedule.length}</strong> asignaciones
                </span>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="px-5 py-2.5 border border-slate-300 rounded-lg font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2.5 bg-[#2B6CB0] text-white rounded-lg font-semibold hover:bg-[#1A365D]"
                  >
                    Guardar Menú
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Vista Grilla Semanal + Descarga de Hoja de Dosificación para Cocineros */}
      {gridMenu && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-6xl flex flex-col max-h-[90vh]">
            <div className="flex flex-wrap justify-between items-center gap-3 p-6 border-b border-slate-200">
              <div>
                <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                  <Grid3X3 className="w-5 h-5 text-[#2B6CB0]" />
                  Grilla Semanal: {gridMenu.name}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Dieta <strong>{gridMenu.diet_type || 'Normal'}</strong>
                  {gridMenu.start_date || gridMenu.end_date
                    ? ` · ${formatDateShort(gridMenu.start_date) || '—'} al ${formatDateShort(gridMenu.end_date) || '—'}`
                    : ''}
                  {' · '}Meta: {gridMenu.target_calories} kcal/día
                  {canViewCosts &&
                    ` · Tope: S/. ${Number(gridMenu.daily_budget_limit ?? 14).toFixed(2)}/día`}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                  <ChefHat className="w-4 h-4 text-amber-700" />
                  <select
                    value={dosificationDay}
                    onChange={(e) => setDosificationDay(e.target.value)}
                    className="text-xs font-semibold text-slate-700 bg-transparent outline-none"
                  >
                    <option value="">Toda la semana</option>
                    {DAYS_OF_WEEK.map((d) => (
                      <option key={d} value={d}>
                        Solo {d}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const qs = dosificationDay
                        ? `?day_of_week=${encodeURIComponent(dosificationDay)}`
                        : '';
                      downloadFile(
                        `/menus/${gridMenu.id}/export/dosification${qs}`,
                        `dosificacion_cocina_${gridMenu.id}${dosificationDay ? `_${dosificationDay}` : ''}.pdf`
                      );
                    }}
                    className="bg-amber-700 text-white text-xs font-semibold px-2.5 py-1 rounded hover:bg-amber-800"
                  >
                    Hoja Cocina (PDF)
                  </button>
                </div>

                <button
                  onClick={() => setGridMenu(null)}
                  className="text-slate-400 hover:text-slate-700 bg-slate-50 hover:bg-slate-100 p-2 rounded-full"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-700">
                    <th className="p-3 border border-slate-200 text-left w-36 font-bold">
                      Tiempo de Comida
                    </th>
                    {DAYS_OF_WEEK.map((day) => (
                      <th key={day} className="p-3 border border-slate-200 text-center font-bold">
                        {day}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {MEAL_TIMES.map((mealTime, idx) => (
                    <tr key={mealTime} className="align-top">
                      <td className="p-3 border border-slate-200 bg-slate-50 font-bold text-slate-800">
                        <span className="text-[#2B6CB0] mr-1">{idx + 1}.</span> {mealTime}
                      </td>
                      {DAYS_OF_WEEK.map((day) => {
                        const cellItems = gridMenu.schedule.filter(
                          (s) =>
                            s.day_of_week === day &&
                            normalizeLegacyMealTime(s.meal_time) === mealTime
                        );
                        return (
                          <td key={day} className="p-2.5 border border-slate-200 min-w-[130px]">
                            {cellItems.length === 0 ? (
                              <span className="text-slate-300">—</span>
                            ) : (
                              <div className="space-y-1.5">
                                {cellItems.map((entry) => (
                                  <div
                                    key={entry.id}
                                    className="p-1.5 rounded bg-blue-50/70 border border-blue-100"
                                  >
                                    <p className="font-semibold text-slate-800 leading-tight">
                                      {entry.recipe.name}
                                    </p>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                      {entry.portions} rac.
                                      {canViewCosts &&
                                        ` · S/. ${Number(entry.recipe.summary?.cost_per_portion || 0).toFixed(2)}/rac.`}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Visores de Reportes (Adecuación y Consolidado de Víveres) */}
      {activeReport && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-5xl flex flex-col max-h-[92vh]">
            <div className="flex flex-wrap justify-between items-center gap-3 p-6 border-b border-slate-100">
              <div>
                <h2 className="text-xl font-bold flex items-center gap-3 text-slate-800">
                  {activeReport.type === 'adequacy' ? (
                    <>
                      <div className="p-2 bg-green-100 rounded-lg">
                        <Activity className="text-green-600 w-6 h-6" />
                      </div>
                      Adecuación Diaria por Comensal y Presupuesto
                    </>
                  ) : (
                    <>
                      <div className="p-2 bg-blue-100 rounded-lg">
                        <ClipboardList className="text-blue-600 w-6 h-6" />
                      </div>
                      Consolidado de Víveres (Peso Bruto)
                    </>
                  )}
                </h2>
                {activeReport.type === 'adequacy' && (
                  <p className="text-xs text-slate-500 mt-1 ml-12">
                    <strong>{activeReport.data.menu_name}</strong> · Dieta{' '}
                    <strong>{activeReport.data.diet_type}</strong>
                    {activeReport.data.start_date || activeReport.data.end_date
                      ? ` · ${formatDateShort(activeReport.data.start_date) || '—'} al ${formatDateShort(activeReport.data.end_date) || '—'}`
                      : ''}
                    {' · '}
                    {activeReport.data.planned_days}{' '}
                    {activeReport.data.planned_days === 1 ? 'día planificado' : 'días planificados'}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {activeReport.type === 'adequacy' && activeReport.menuId && canViewCosts && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(
                          `/menus/${activeReport.menuId}/export/adequacy?format=xlsx`,
                          `reporte_nutricional_${activeReport.menuId}.xlsx`
                        )
                      }
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
                    >
                      <FileSpreadsheet className="w-4 h-4" /> Excel
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(
                          `/menus/${activeReport.menuId}/export/adequacy?format=pdf`,
                          `reporte_nutricional_${activeReport.menuId}.pdf`
                        )
                      }
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800"
                    >
                      <FileText className="w-4 h-4" /> PDF
                    </button>
                  </>
                )}

                {activeReport.type === 'groceries' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleExportGroceries('xlsx')}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
                    >
                      <FileSpreadsheet className="w-4 h-4" /> Exportar Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportGroceries('pdf')}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800"
                    >
                      <FileText className="w-4 h-4" /> Exportar PDF
                    </button>
                  </>
                )}

                <button
                  onClick={() => setActiveReport(null)}
                  className="text-slate-400 hover:text-slate-700 bg-slate-50 hover:bg-slate-100 p-2 rounded-full transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto">
              {activeReport.type === 'adequacy' && canViewCosts && (
                <div className="space-y-6">
                  {activeReport.data.any_day_over_budget || activeReport.data.is_over_budget ? (
                    <div className="p-4 rounded-xl bg-red-50 border border-red-300 text-red-800 flex items-start gap-3">
                      <AlertTriangle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
                      <div className="text-sm">
                        <p className="font-bold">
                          ALERTA PRESUPUESTAL ({activeReport.data.budget_status.toUpperCase()})
                        </p>
                        <p className="mt-0.5">
                          El tope diario por comensal es de{' '}
                          <strong>S/. {Number(activeReport.data.daily_budget_limit).toFixed(2)}</strong>.
                          {activeReport.data.days_over_budget?.length > 0 && (
                            <>
                              {' '}
                              Días que exceden el presupuesto:{' '}
                              <strong>{activeReport.data.days_over_budget.join(', ')}</strong>.
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-2.5 text-sm font-semibold">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                      Todos los días planificados cumplen con el tope presupuestal de S/.{' '}
                      {Number(activeReport.data.daily_budget_limit).toFixed(2)} por comensal/día.
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex items-center gap-3">
                      <div className="bg-white p-2.5 rounded-full shadow-sm border border-slate-100">
                        <Target className="w-5 h-5 text-indigo-500" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-slate-500">Meta Diaria</p>
                        <p className="text-xl font-bold text-slate-800">
                          {activeReport.data.target_calories}{' '}
                          <span className="text-xs font-medium text-slate-500">kcal</span>
                        </p>
                      </div>
                    </div>

                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex items-center gap-3">
                      <div className="bg-white p-2.5 rounded-full shadow-sm border border-slate-100">
                        <Flame className="w-5 h-5 text-orange-500" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-slate-500">Promedio / Comensal</p>
                        <p className="text-xl font-bold text-slate-800">
                          {activeReport.data.total_calories}{' '}
                          <span className="text-xs font-medium text-slate-500">kcal/día</span>
                        </p>
                      </div>
                    </div>

                    <div
                      className={`p-4 rounded-xl border flex items-center gap-3 ${
                        activeReport.data.is_over_budget
                          ? 'bg-red-50 border-red-300'
                          : 'bg-emerald-50 border-emerald-200'
                      }`}
                    >
                      <div className="bg-white p-2.5 rounded-full shadow-sm border border-slate-100">
                        <Wallet
                          className={`w-5 h-5 ${
                            activeReport.data.is_over_budget ? 'text-red-600' : 'text-emerald-600'
                          }`}
                        />
                      </div>
                      <div>
                        <p
                          className={`text-xs font-semibold ${
                            activeReport.data.is_over_budget ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          Costo Prom. / Comensal
                        </p>
                        <p
                          className={`text-xl font-bold ${
                            activeReport.data.is_over_budget ? 'text-red-900' : 'text-emerald-900'
                          }`}
                        >
                          S/. {Number(activeReport.data.average_daily_cost_per_diner || 0).toFixed(2)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Tope: S/. {Number(activeReport.data.daily_budget_limit || 14).toFixed(2)}
                        </p>
                      </div>
                    </div>

                    <div className="bg-blue-50 p-4 rounded-xl border border-blue-200 flex items-center gap-3">
                      <div className="bg-white p-2.5 rounded-full shadow-sm border border-blue-100">
                        <ShoppingCart className="w-5 h-5 text-[#2B6CB0]" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-blue-700">Costo Total Ciclo</p>
                        <p className="text-xl font-bold text-[#1A365D]">
                          S/. {Number(activeReport.data.total_cost || 0).toFixed(2)}
                        </p>
                        <p className="text-[11px] text-blue-700/70">Todas las raciones (PB)</p>
                      </div>
                    </div>
                  </div>

                  {activeReport.data.total_nutrition && (
                    <div>
                      <h4 className="font-bold text-slate-700 text-sm mb-2">
                        Perfil Nutricional Promedio Diario por Comensal (Peso Neto)
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                        {MENU_MACROS.map(({ key, label, unit, style }) => (
                          <div key={key} className={`rounded-xl border p-3 text-center ${style}`}>
                            <p className="text-xs font-semibold opacity-80">{label}</p>
                            <p className="text-lg font-bold mt-1">
                              {Number(activeReport.data.total_nutrition[key] || 0).toFixed(1)}{' '}
                              <span className="text-xs font-medium">{unit}</span>
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                    <div className="flex justify-between items-end mb-2">
                      <div className="flex items-center gap-2">
                        <PieChart className="w-5 h-5 text-slate-400" />
                        <span className="font-semibold text-slate-700">
                          Adecuación Calórica Promedio del Ciclo
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-bold px-2.5 py-1 rounded-full border ${
                            activeReport.data.status === 'Óptimo'
                              ? 'bg-green-50 border-green-200 text-green-700'
                              : 'bg-red-50 border-red-200 text-red-700'
                          }`}
                        >
                          {activeReport.data.status}
                        </span>
                        <span className="text-2xl font-black text-slate-800">
                          {activeReport.data.adequacy_percentage}%
                        </span>
                      </div>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-3.5 mt-3 overflow-hidden border border-slate-200">
                      <div
                        className={`h-3.5 rounded-full transition-all duration-700 ${
                          activeReport.data.status === 'Óptimo' ? 'bg-green-500' : 'bg-red-500'
                        }`}
                        style={{
                          width: `${Math.min(activeReport.data.adequacy_percentage, 100)}%`,
                        }}
                      />
                    </div>
                    <p className="text-xs text-slate-400 mt-1.5 text-right">
                      Regla de oro institucional: 90% - 110%
                    </p>
                  </div>

                  <div>
                    <h4 className="font-bold text-slate-800 text-sm mb-2">
                      Desglose Diario por Comensal (Evaluación Nutricional y Presupuestal)
                    </h4>
                    <div className="border border-slate-200 rounded-xl overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                            <th className="p-3 font-semibold">Día / Tiempos</th>
                            <th className="p-3 font-semibold text-right">Energía</th>
                            <th className="p-3 font-semibold text-center">Adecuación</th>
                            <th className="p-3 font-semibold text-right">Prot / Carb / Gras</th>
                            <th className="p-3 font-semibold text-right">Costo / Comensal</th>
                            <th className="p-3 font-semibold text-center">Presupuesto</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(activeReport.data.daily_breakdown || []).map((day) => (
                            <tr
                              key={day.day_of_week}
                              className={day.is_over_budget ? 'bg-red-50/70' : 'hover:bg-slate-50'}
                            >
                              <td className="p-3">
                                <p className="font-bold text-slate-800">{day.day_of_week}</p>
                                <p className="text-xs text-slate-500">
                                  {day.meal_times.join(' · ')}
                                </p>
                              </td>
                              <td className="p-3 text-right font-mono font-semibold text-slate-700">
                                {day.total_calories} kcal
                              </td>
                              <td className="p-3 text-center">
                                <span
                                  className={`text-xs font-bold px-2 py-0.5 rounded-full border ${
                                    day.status === 'Óptimo'
                                      ? 'bg-green-50 border-green-200 text-green-700'
                                      : 'bg-amber-50 border-amber-200 text-amber-800'
                                  }`}
                                >
                                  {day.adequacy_percentage}% · {day.status}
                                </span>
                              </td>
                              <td className="p-3 text-right font-mono text-xs text-slate-600">
                                {Number(day.nutrition.protein).toFixed(0)}g /{' '}
                                {Number(day.nutrition.carbohydrates).toFixed(0)}g /{' '}
                                {Number(day.nutrition.fats).toFixed(0)}g
                              </td>
                              <td className="p-3 text-right font-mono font-bold text-slate-800">
                                S/. {Number(day.cost_per_diner).toFixed(2)}
                              </td>
                              <td className="p-3 text-center">
                                {day.is_over_budget ? (
                                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-red-100 text-red-700 border border-red-300">
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                    +S/. {Number(day.budget_difference).toFixed(2)}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    OK (S/. {Math.abs(Number(day.budget_difference)).toFixed(2)} libre)
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {activeReport.type === 'groceries' && (
                <div className="space-y-5">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
                    <div className="flex flex-wrap justify-between items-center gap-3">
                      <div className="inline-flex rounded-lg border border-slate-300 bg-white p-1 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() =>
                            loadGroceriesWithFilters({
                              ...groceryFilters,
                              mode: 'single',
                              singleMenuId: groceryFilters.singleMenuId || menus[0]?.id,
                            })
                          }
                          className={`px-3 py-1.5 rounded-md transition-colors ${
                            groceryFilters.mode === 'single'
                              ? 'bg-[#2B6CB0] text-white'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Solo un menú
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            loadGroceriesWithFilters({
                              ...groceryFilters,
                              mode: 'multi',
                            })
                          }
                          className={`px-3 py-1.5 rounded-md transition-colors ${
                            groceryFilters.mode === 'multi'
                              ? 'bg-[#2B6CB0] text-white'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Varios menús a la vez
                        </button>
                      </div>

                      {groceryFilters.mode === 'single' && menus.length > 0 && (
                        <select
                          value={groceryFilters.singleMenuId || ''}
                          onChange={(e) =>
                            loadGroceriesWithFilters({
                              ...groceryFilters,
                              singleMenuId: Number(e.target.value),
                            })
                          }
                          className="border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold bg-white"
                        >
                          {menus.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.diet_type || 'Normal'})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {groceryFilters.mode === 'multi' && (
                      <div className="p-3 bg-white rounded-lg border border-slate-200">
                        <p className="text-xs text-slate-500 mb-2">
                          Marca los menús que deseas sumar (si no marcas ninguno, se sumarán
                          automáticamente todos los menús vigentes en el rango de fechas):
                        </p>
                        <div className="flex flex-wrap gap-3">
                          {menus.map((m) => {
                            const checked = groceryFilters.selectedMenuIds.includes(m.id);
                            return (
                              <label
                                key={m.id}
                                className="flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer bg-slate-50 px-2.5 py-1.5 rounded border border-slate-200"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    const nextIds = e.target.checked
                                      ? [...groceryFilters.selectedMenuIds, m.id]
                                      : groceryFilters.selectedMenuIds.filter((id) => id !== m.id);
                                    loadGroceriesWithFilters({
                                      ...groceryFilters,
                                      selectedMenuIds: nextIds,
                                    });
                                  }}
                                />
                                <span>
                                  {m.name} ({m.diet_type || 'Normal'})
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div className="flex flex-wrap items-end gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Desde (Fecha)
                          </label>
                          <input
                            type="date"
                            value={groceryFilters.startDate}
                            onChange={(e) =>
                              loadGroceriesWithFilters({
                                ...groceryFilters,
                                startDate: e.target.value,
                              })
                            }
                            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Hasta (Fecha)
                          </label>
                          <input
                            type="date"
                            min={groceryFilters.startDate || undefined}
                            value={groceryFilters.endDate}
                            onChange={(e) =>
                              loadGroceriesWithFilters({
                                ...groceryFilters,
                                endDate: e.target.value,
                              })
                            }
                            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                          />
                        </div>
                        {(groceryFilters.startDate || groceryFilters.endDate) && (
                          <button
                            type="button"
                            onClick={() =>
                              loadGroceriesWithFilters({
                                ...groceryFilters,
                                startDate: '',
                                endDate: '',
                              })
                            }
                            className="text-xs text-slate-500 hover:text-slate-800 underline px-2 py-1.5"
                          >
                            Limpiar fechas
                          </button>
                        )}
                      </div>

                      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() =>
                            loadGroceriesWithFilters({ ...groceryFilters, supplyType: 'all' })
                          }
                          className={`px-3 py-1.5 rounded-md transition-colors ${
                            groceryFilters.supplyType === 'all'
                              ? 'bg-slate-800 text-white shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          Todos ({groceryItems.length})
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            loadGroceriesWithFilters({ ...groceryFilters, supplyType: 'fresco' })
                          }
                          className={`px-3 py-1.5 rounded-md transition-colors ${
                            groceryFilters.supplyType === 'fresco'
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          Frescos {groceryFilters.supplyType === 'all' ? `(${frescosCount})` : ''}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            loadGroceriesWithFilters({ ...groceryFilters, supplyType: 'seco' })
                          }
                          className={`px-3 py-1.5 rounded-md transition-colors ${
                            groceryFilters.supplyType === 'seco'
                              ? 'bg-amber-600 text-white shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          Secos {groceryFilters.supplyType === 'all' ? `(${secosCount})` : ''}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Resumen Total de Compras */}
                  <div className="p-5 bg-gradient-to-r from-[#2B6CB0] to-[#1A365D] text-white rounded-xl shadow-md flex flex-wrap justify-between items-center gap-4">
                    <div>
                      <p className="text-blue-100 font-medium text-xs mb-1">
                        {activeReport.data.menus_included?.join(' + ') || activeReport.data.menu_name}
                      </p>
                      {canViewCosts ? (
                        <>
                          <h3 className="text-3xl font-bold">
                            S/. {Number(activeReport.data.total_menu_cost || 0).toFixed(2)}
                          </h3>
                          <p className="text-xs text-blue-200 mt-1">
                            Costo estimado total en Peso Bruto · {groceryItems.length} insumos
                          </p>
                        </>
                      ) : (
                        <>
                          <h3 className="text-2xl font-bold">
                            {groceryItems.length} insumos requeridos
                          </h3>
                          <p className="text-xs text-blue-200 mt-1">
                            Cantidades calculadas en Peso Bruto para despacho/almacén
                          </p>
                        </>
                      )}
                    </div>
                    <span className="text-xs text-blue-100 bg-white/10 px-3 py-1.5 rounded-lg">
                      PN = Peso Neto (consumo) · PB = Peso Bruto (orden de compra)
                    </span>
                  </div>

                  {/* Tabla de Víveres */}
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                          <th className="p-4 font-semibold">Insumo / Clasificación</th>
                          <th className="p-4 font-semibold text-center">% PC</th>
                          <th className="p-4 font-semibold text-right">Peso Neto (PN)</th>
                          <th className="p-4 font-semibold text-right text-[#2B6CB0]">
                            Peso Bruto (Compra)
                          </th>
                          {canViewCosts && (
                            <th className="p-4 font-semibold text-right">Costo Estimado</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {groceryItems.length === 0 ? (
                          <tr>
                            <td colSpan={canViewCosts ? 5 : 4} className="p-6 text-center text-slate-500">
                              No hay insumos para los filtros seleccionados.
                            </td>
                          </tr>
                        ) : (
                          groceryItems.map((item, idx) => {
                            const isFresco = (item.supply_type || 'fresco') === 'fresco';
                            return (
                              <tr key={idx} className="hover:bg-slate-50 transition-colors">
                                <td className="p-4">
                                  <p className="font-semibold text-slate-800">{item.food_name}</p>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                    <span
                                      className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                                        isFresco
                                          ? 'bg-emerald-100 text-emerald-700'
                                          : 'bg-amber-100 text-amber-700'
                                      }`}
                                    >
                                      {isFresco ? 'Fresco' : 'Seco'}
                                    </span>
                                    <span className="bg-blue-50 text-blue-700 text-xs px-2 py-0.5 rounded font-medium border border-blue-100">
                                      {item.category || 'General'}
                                    </span>
                                    {groceryFilters.mode === 'multi' &&
                                      item.source_menus?.length > 0 && (
                                        <span className="text-[11px] text-slate-400">
                                          ({item.source_menus.join(', ')})
                                        </span>
                                      )}
                                  </div>
                                </td>
                                <td className="p-4 text-center font-mono text-xs text-slate-600">
                                  {item.edible_portion}%
                                </td>
                                <td className="p-4 text-right font-mono text-slate-600">
                                  {item.net_quantity} {item.unit}
                                </td>
                                <td className="p-4 text-right">
                                  <span className="font-mono font-bold bg-blue-50 text-[#1A365D] px-3 py-1 rounded-md border border-blue-200">
                                    {item.total_quantity} {item.unit}
                                  </span>
                                </td>
                                {canViewCosts && (
                                  <td className="p-4 font-bold text-slate-700 text-right">
                                    S/. {Number(item.estimated_cost || 0).toFixed(2)}
                                  </td>
                                )}
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Rápido de Receta */}
      {showQuickRecipe && canEditContent && (
        <div className="z-[60] relative">
          <CreateRecipeModal
            onClose={() => setShowQuickRecipe(false)}
            onSuccess={() => {
              setShowQuickRecipe(false);
              fetchRecipes();
            }}
          />
        </div>
      )}
    </div>
  );
}