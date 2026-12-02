import { useState, useEffect } from 'react';
import { apiClient } from '../api/client';
import { Plus, Search } from 'lucide-react';
import CreateFoodModal from '../components/CreateFoodModal';
import { useAuth } from '../context/AuthContext';

export default function Foods() {
  const { canEditContent, canDelete, canViewCosts } = useAuth();
  const [foods, setFoods] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [supplyFilter, setSupplyFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editData, setEditData] = useState(null);

  useEffect(() => {
    fetchFoods();
  }, []);

  const fetchFoods = async () => {
    try {
      const response = await apiClient.get('/foods/');
      setFoods(response.data);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('¿Estás seguro de eliminar este alimento?')) return;
    try {
      await apiClient.delete(`/foods/${id}`);
      fetchFoods();
    } catch (error) {
      const msg = error.response?.data?.detail || 'Error eliminando alimento.';
      alert(msg);
    }
  };

  const filteredFoods = foods.filter((food) => {
    const matchesSearch =
      food.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (food.category && food.category.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesSupply =
      supplyFilter === 'all' || (food.supply_type || 'fresco') === supplyFilter;
    return matchesSearch && matchesSupply;
  });

  if (loading) return <div className="text-slate-500">Cargando catálogo...</div>;

  const colCount = 6 + (canViewCosts ? 1 : 0) + (canEditContent ? 1 : 0);

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
      <div className="p-6 border-b border-slate-200 flex flex-wrap justify-between items-center gap-4 bg-slate-50">
        <h3 className="text-lg font-bold text-slate-800">Catálogo de Víveres</h3>
        <div className="flex flex-wrap gap-3 items-center">
          <select
            value={supplyFilter}
            onChange={(e) => setSupplyFilter(e.target.value)}
            className="px-3 py-2 border border-slate-300 rounded-lg bg-white text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2B6CB0]"
          >
            <option value="all">Todos los tipos</option>
            <option value="fresco">Solo Frescos</option>
            <option value="seco">Solo Secos</option>
          </select>

          <div className="relative">
            <Search className="w-5 h-5 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar alimento..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10 pr-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2B6CB0]"
            />
          </div>

          {canEditContent && (
            <button
              onClick={() => {
                setEditData(null);
                setIsModalOpen(true);
              }}
              className="flex items-center gap-2 bg-[#2B6CB0] hover:bg-[#1A365D] text-white px-4 py-2 rounded-lg font-semibold transition-colors"
            >
              <Plus className="w-4 h-4" /> Nuevo Alimento
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-100 text-slate-600 text-sm border-b border-slate-200">
              <th className="p-4 font-semibold">Alimento</th>
              <th className="p-4 font-semibold">Categoría</th>
              <th className="p-4 font-semibold">Tipo</th>
              <th className="p-4 font-semibold text-center">% PC</th>
              <th className="p-4 font-semibold">Unidad</th>
              {canViewCosts && <th className="p-4 font-semibold">Precio Ref.</th>}
              <th className="p-4 font-semibold">Energía (PN)</th>
              {canEditContent && <th className="p-4 font-semibold text-right">Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {filteredFoods.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="p-8 text-center text-slate-500">
                  No hay alimentos registrados.
                </td>
              </tr>
            ) : (
              filteredFoods.map((food) => {
                const isFresco = (food.supply_type || 'fresco') === 'fresco';
                const ediblePct =
                  food.edible_portion !== null && food.edible_portion !== undefined
                    ? Number(food.edible_portion)
                    : 100;

                return (
                  <tr key={food.id} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="p-4 font-medium text-slate-800">{food.name}</td>
                    <td className="p-4">
                      <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded-full text-xs font-semibold">
                        {food.category || 'General'}
                      </span>
                    </td>
                    <td className="p-4">
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                          isFresco
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {isFresco ? 'Fresco' : 'Seco'}
                      </span>
                    </td>
                    <td className="p-4 text-center">
                      <span
                        className={`font-mono text-xs px-2 py-1 rounded font-semibold ${
                          ediblePct < 100
                            ? 'bg-orange-50 text-orange-700 border border-orange-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {ediblePct}%
                      </span>
                    </td>
                    <td className="p-4">
                      <span className="font-mono bg-slate-100 px-2 py-1 rounded text-sm">
                        {food.unit}
                      </span>
                    </td>
                    {canViewCosts && (
                      <td className="p-4 text-slate-600 font-medium">
                        S/. {Number(food.unit_price || 0).toFixed(2)} / {food.price_unit}
                      </td>
                    )}
                    <td className="p-4 text-slate-600">
                      {food.calories !== null && food.calories !== undefined
                        ? `${food.calories} kcal`
                        : '—'}
                    </td>
                    {canEditContent && (
                      <td className="p-4 flex gap-2 justify-end">
                        <button
                          onClick={() => {
                            setEditData(food);
                            setIsModalOpen(true);
                          }}
                          className="text-blue-600 hover:text-blue-800 text-sm font-medium px-2"
                        >
                          Editar
                        </button>
                        {canDelete && (
                          <button
                            onClick={() => handleDelete(food.id)}
                            className="text-red-600 hover:text-red-800 text-sm font-medium px-2"
                          >
                            Eliminar
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {isModalOpen && canEditContent && (
        <CreateFoodModal
          initialData={editData}
          onClose={() => {
            setIsModalOpen(false);
            setEditData(null);
          }}
          onSuccess={() => {
            setIsModalOpen(false);
            setEditData(null);
            fetchFoods();
          }}
        />
      )}
    </div>
  );
}