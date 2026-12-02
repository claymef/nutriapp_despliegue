import { useState, useEffect } from 'react';
import { X, Plus, Check, Lock } from 'lucide-react';
import { apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';

const NUTRIENT_FIELDS = [
  { key: 'calories', label: 'Calorías (kcal)' },
  { key: 'protein', label: 'Proteínas (g)' },
  { key: 'carbohydrates', label: 'Carbohidratos (g)' },
  { key: 'fats', label: 'Grasas (g)' },
  { key: 'fiber', label: 'Fibra (g)' },
  { key: 'sodium', label: 'Sodio (mg)' },
];

const ADD_NEW_CATEGORY_VALUE = '__ADD_NEW__';

const parseOptionalNumber = (val) =>
  val === '' || val === null || val === undefined ? null : Number(val);

export default function CreateFoodModal({ onClose, onSuccess, initialData = null }) {
  const { canEditPrices } = useAuth();

  const [formData, setFormData] = useState({
    name: initialData?.name ?? '',
    category: initialData?.category ?? '',
    supply_type: initialData?.supply_type ?? 'fresco',
    edible_portion: initialData?.edible_portion ?? 100,
    unit: initialData?.unit ?? 'g',
    unit_price: initialData?.unit_price ?? (canEditPrices ? '' : 0),
    price_unit: initialData?.price_unit ?? 'kg',
    calories: initialData?.calories ?? '',
    protein: initialData?.protein ?? '',
    carbohydrates: initialData?.carbohydrates ?? '',
    fats: initialData?.fats ?? '',
    fiber: initialData?.fiber ?? '',
    sodium: initialData?.sodium ?? '',
  });
  const [submitting, setSubmitting] = useState(false);

  const [categories, setCategories] = useState([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState('');

  useEffect(() => {
    const fetchCategories = async () => {
      try {
        const response = await apiClient.get('/categories/');
        setCategories(response.data);
      } catch (error) {
        console.error('Error cargando categorías:', error);
      } finally {
        setLoadingCategories(false);
      }
    };
    fetchCategories();
  }, []);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleCategorySelect = (e) => {
    const { value } = e.target;
    if (value === ADD_NEW_CATEGORY_VALUE) {
      setIsAddingCategory(true);
      setCategoryError('');
      return;
    }
    setFormData((prev) => ({ ...prev, category: value }));
  };

  const handleCreateCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setCategoryError('Ingresa un nombre para la categoría.');
      return;
    }

    setCreatingCategory(true);
    setCategoryError('');

    try {
      const response = await apiClient.post('/categories/', { name: trimmed });
      const created = response.data;

      setCategories((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'es'))
      );
      setFormData((prev) => ({ ...prev, category: created.name }));
      setNewCategoryName('');
      setIsAddingCategory(false);
    } catch (error) {
      console.error('Error creando categoría:', error);
      setCategoryError(
        error.response?.data?.detail || 'No se pudo crear la categoría.'
      );
    } finally {
      setCreatingCategory(false);
    }
  };

  const handleCancelNewCategory = () => {
    setIsAddingCategory(false);
    setNewCategoryName('');
    setCategoryError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const edibleVal = Number(formData.edible_portion);
    if (Number.isNaN(edibleVal) || edibleVal <= 0 || edibleVal > 100) {
      alert('El % de porción comestible debe estar entre 1 y 100.');
      return;
    }

    setSubmitting(true);

    const payload = {
      name: formData.name.trim(),
      category: formData.category.trim() || null,
      supply_type: formData.supply_type,
      edible_portion: edibleVal,
      unit: formData.unit,
      unit_price: canEditPrices ? Number(formData.unit_price) : Number(initialData?.unit_price ?? 0),
      price_unit: canEditPrices ? formData.price_unit : (initialData?.price_unit ?? formData.price_unit),
      calories: parseOptionalNumber(formData.calories),
      protein: parseOptionalNumber(formData.protein),
      carbohydrates: parseOptionalNumber(formData.carbohydrates),
      fats: parseOptionalNumber(formData.fats),
      fiber: parseOptionalNumber(formData.fiber),
      sodium: parseOptionalNumber(formData.sodium),
    };

    try {
      if (initialData?.id) {
        await apiClient.put(`/foods/${initialData.id}`, payload);
      } else {
        await apiClient.post('/foods/', payload);
      }
      if (onSuccess) onSuccess();
    } catch (error) {
      console.error('Error guardando alimento:', error);
      const msg = error.response?.data?.detail || 'Hubo un error al guardar el alimento.';
      alert(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const hasCurrentCategoryInList = categories.some(
    (cat) => cat.name === formData.category
  );

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center p-6 border-b border-slate-200 sticky top-0 bg-white">
          <h2 className="text-xl font-bold text-slate-800">
            {initialData ? 'Editar Alimento' : 'Registrar Nuevo Alimento'}
          </h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="w-6 h-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="block text-sm font-semibold text-slate-700 mb-1">Nombre (*)</label>
              <input
                type="text"
                name="name"
                required
                value={formData.name}
                onChange={handleInputChange}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Categoría</label>
              {isAddingCategory ? (
                <div className="space-y-1">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      autoFocus
                      placeholder="Nueva categoría..."
                      value={newCategoryName}
                      onChange={(e) => {
                        setNewCategoryName(e.target.value);
                        if (categoryError) setCategoryError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCreateCategory();
                        } else if (e.key === 'Escape') {
                          handleCancelNewCategory();
                        }
                      }}
                      disabled={creatingCategory}
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#2B6CB0]"
                    />
                    <button
                      type="button"
                      onClick={handleCreateCategory}
                      disabled={creatingCategory}
                      title="Guardar categoría"
                      className="px-2.5 py-2 bg-[#2F855A] text-white rounded-lg hover:bg-[#276749] disabled:opacity-50 shrink-0"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelNewCategory}
                      disabled={creatingCategory}
                      title="Cancelar"
                      className="px-2.5 py-2 border border-slate-300 text-slate-600 rounded-lg hover:bg-slate-50 shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  {categoryError && (
                    <p className="text-xs text-red-600">{categoryError}</p>
                  )}
                </div>
              ) : (
                <div className="flex gap-1.5">
                  <select
                    name="category"
                    value={formData.category}
                    onChange={handleCategorySelect}
                    disabled={loadingCategories}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
                  >
                    <option value="">
                      {loadingCategories ? 'Cargando categorías...' : 'Sin categoría'}
                    </option>
                    {formData.category && !hasCurrentCategoryInList && (
                      <option value={formData.category}>{formData.category}</option>
                    )}
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.name}>
                        {cat.name}
                      </option>
                    ))}
                    <option value={ADD_NEW_CATEGORY_VALUE}>+ Agregar nueva categoría...</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingCategory(true);
                      setCategoryError('');
                    }}
                    title="Agregar nueva categoría"
                    className="px-2.5 py-2 border border-slate-300 rounded-lg text-slate-600 hover:bg-slate-100 shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                Tipo de Insumo (*)
              </label>
              <select
                name="supply_type"
                value={formData.supply_type}
                onChange={handleInputChange}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="fresco">Fresco (perecible / compra diaria)</option>
                <option value="seco">Seco (abarrotes / almacén)</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                % Porción Comestible (*)
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                max="100"
                name="edible_portion"
                required
                value={formData.edible_portion}
                onChange={handleInputChange}
                className="w-full border border-slate-300 rounded-lg px-3 py-2"
              />
              <p className="text-xs text-slate-500 mt-1">
                Ej. 100% arroz, 85% papa, 70% pollo con hueso.
              </p>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Unidad Física (*)</label>
              <select
                name="unit"
                value={formData.unit}
                onChange={handleInputChange}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white"
              >
                <option value="g">Gramos (g)</option>
                <option value="kg">Kilogramos (kg)</option>
                <option value="ml">Mililitros (ml)</option>
                <option value="l">Litros (l)</option>
                <option value="unidad">Unidad</option>
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 mb-1">
                <span>Precio Unitario (S/.) (*)</span>
                {!canEditPrices && <Lock className="w-3.5 h-3.5 text-amber-600" />}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                name="unit_price"
                required
                disabled={!canEditPrices}
                value={formData.unit_price}
                onChange={handleInputChange}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 disabled:bg-slate-100 disabled:text-slate-500"
              />
              {!canEditPrices && (
                <p className="text-[11px] text-amber-700 mt-1">
                  Solo el Administrador puede definir o editar precios.
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">Por cada (Unidad Precio)</label>
              <select
                name="price_unit"
                disabled={!canEditPrices}
                value={formData.price_unit}
                onChange={handleInputChange}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="kg">Kilogramo (kg)</option>
                <option value="g">Gramo (g)</option>
                <option value="l">Litro (l)</option>
                <option value="ml">Mililitro (ml)</option>
                <option value="unidad">Unidad</option>
              </select>
            </div>
          </div>

          <h4 className="font-bold text-slate-800 border-b pb-2">
            Perfil Nutricional (por 100g/ml o 1 unidad de Peso Neto — opcional)
          </h4>
          <div className="grid grid-cols-3 gap-4">
            {NUTRIENT_FIELDS.map(({ key, label }) => (
              <div key={key}>
                <label className="block text-sm font-semibold text-slate-700 mb-1">{label}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  name={key}
                  placeholder="Opcional"
                  value={formData[key]}
                  onChange={handleInputChange}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 rounded-lg font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 bg-[#2F855A] text-white rounded-lg font-semibold hover:bg-[#276749] disabled:opacity-50"
            >
              {submitting ? 'Guardando...' : 'Guardar Alimento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}