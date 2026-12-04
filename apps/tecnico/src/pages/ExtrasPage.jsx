import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus, Package, Trash2, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { useWorkOrderStore } from '../stores/workOrderStore';
import { supabase } from '@4s-clima/shared/supabase';
import { db } from '../services/offlineDb';
import {
  TECHNICAL_CAPACITY_OPTIONS,
  getFilteredTechnicalMaterialChips,
  getTechnicianSpecialCatalogItems,
} from '@4s-clima/shared/constants/technicalMaterials';
import ConfirmModal from '../components/ConfirmModal';

const TECH_CATALOG_CACHE_KEY = '4s_tech_catalog_materials';

const UNIT_OPTIONS = [
  { value: 'unidad', label: 'Unidad' },
  { value: 'kg', label: 'Kilogramos (kg)' },
  { value: 'metro', label: 'Metros (m)' },
  { value: 'litro', label: 'Litros (L)' },
  { value: 'hora', label: 'Horas (h)' },
];

export default function ExtrasPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { currentOrder, fetchWorkOrder } = useWorkOrderStore();

  const [extras, setExtras] = useState([]);
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState('unidad');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedCapacity, setSelectedCapacity] = useState('3000');
  const [deletingExtraId, setDeletingExtraId] = useState(null);
  const [remoteCatalogRows, setRemoteCatalogRows] = useState([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const isSurveyOrder = Boolean(
    currentOrder?.is_survey_only ||
    currentOrder?.type === 'survey' ||
    currentOrder?.type === 'diagnostic' ||
    currentOrder?.type === 'technical_visit' ||
    currentOrder?.type === 'relevamiento' ||
    currentOrder?.type === 'evaluacion'
  );

  useEffect(() => {
    try {
      const cached = localStorage.getItem(TECH_CATALOG_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) setRemoteCatalogRows(parsed);
      }
    } catch (e) { }

    if (navigator.onLine) {
      supabase
        .rpc('get_technician_catalog_materials')
        .then(({ data, error }) => {
          if (!error && Array.isArray(data)) {
            setRemoteCatalogRows(data);
            try {
              localStorage.setItem(TECH_CATALOG_CACHE_KEY, JSON.stringify(data));
            } catch (e) { }
          }
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (currentOrder && currentOrder.extras) {
      setExtras(currentOrder.extras);
    }
  }, [currentOrder]);

  const handleAddExtra = async (e) => {
    e.preventDefault();
    if (!description || !quantity) return;

    setIsSubmitting(true);
    const newExtra = {
      work_order_id: id,
      description,
      quantity: parseFloat(quantity),
      unit,
    };

    try {
      if (navigator.onLine) {
        const { data, error } = await supabase
          .from('extras')
          .insert([newExtra])
          .select('id, work_order_id, description, quantity, unit, created_at');

        if (error) throw error;
        if (data && data.length > 0) {
          setExtras((prev) => [...prev, data[0]]);
        }
      } else {
        const tempId = `temp-${Date.now()}`;
        const tempExtra = { ...newExtra, id: tempId, created_at: new Date().toISOString() };

        await db.extras.add({ ...tempExtra, synced: false });
        await db.pendingSync.add({
          table: 'extras',
          action: 'insert',
          data: newExtra,
          created_at: new Date().toISOString(),
        });

        setExtras((prev) => [...prev, tempExtra]);
      }

      setDescription('');
      setQuantity('');
      setUnit('unidad');
      fetchWorkOrder(id);
      toast.success('Material agregado');
    } catch (err) {
      console.error('Error adding extra:', err);
      toast.error('Error al agregar el material. Intentá de nuevo.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = (extraId) => {
    setDeletingExtraId(extraId);
  };

  const handleConfirmDelete = async () => {
    if (!deletingExtraId) return;
    const extraId = deletingExtraId;
    setDeletingExtraId(null);

    try {
      if (navigator.onLine) {
        if (!extraId.toString().startsWith('temp-')) {
          await supabase.from('extras').delete().eq('id', extraId);
        }
      }
      setExtras((prev) => prev.filter(e => e.id !== extraId));
      fetchWorkOrder(id);
      toast.success('Material eliminado');
    } catch (err) {
      console.error('Error deleting extra:', err);
      toast.error('Error al eliminar el material');
    }
  };

  const handleBack = () => {
    if (window.history.state && window.history.state.idx > 0) {
      navigate(-1);
    } else {
      navigate(`/orden/${id}`, { replace: true });
    }
  };

  return (
    <div className="page-container flex flex-col min-h-screen">
      <div className="page-header">
        <div className="flex items-center gap-3">
          <button
            onClick={handleBack}
            className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 flex items-center justify-center border border-gray-200 dark:border-slate-700 active:bg-gray-50 dark:active:bg-slate-800 transition-colors shadow-sm"
          >
            <ArrowLeft size={20} className="text-gray-700 dark:text-gray-300" />
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              {isSurveyOrder ? 'Materiales Necesarios' : 'Relevamiento de Materiales'}
            </h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {isSurveyOrder
                ? 'Anotá los materiales e insumos necesarios para la obra y envialos a Administración'
                : 'Anotá los materiales e insumos utilizados o necesarios para enviar a Administración'}
            </p>
          </div>
        </div>
      </div>

      <div className="flex-1 space-y-4 animate-slide-up">
        {/* Selector Rápido de Materiales Oficiales (Sin Precios para el Técnico) */}
        <div className="card p-4 space-y-3 bg-gradient-to-br from-slate-50 to-white dark:from-slate-900 dark:to-slate-800/80 border-slate-200 dark:border-slate-700">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
              Materiales Rápidos / Frecuentes
            </h2>
            <span className="text-[10px] text-gray-400 font-medium">Toque para autocompletar</span>
          </div>

          {/* Selector de Capacidad / Frigorías */}
          <div>
            <span className="text-[10px] uppercase font-bold text-gray-400 block mb-1.5">Capacidad:</span>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {TECHNICAL_CAPACITY_OPTIONS.map((combo) => (
                <button
                  key={combo.key}
                  type="button"
                  onClick={() => setSelectedCapacity(combo.key)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all border
                    ${selectedCapacity === combo.key
                      ? 'bg-brand-500 text-white border-brand-500 shadow-sm'
                      : 'bg-white dark:bg-slate-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:border-brand-300'
                    }`}
                >
                  {combo.label}
                </button>
              ))}
            </div>
          </div>

          {/* Chips de Materiales Estándar */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {getFilteredTechnicalMaterialChips(selectedCapacity, remoteCatalogRows).map((chip) => (
              <button
                key={chip.desc}
                type="button"
                onClick={() => {
                  setDescription(chip.desc);
                  setUnit(chip.unit);
                  const qtyInput = document.getElementById('extra-quantity-input');
                  if (qtyInput) qtyInput.focus();
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all text-left
                  ${description === chip.desc
                    ? 'bg-brand-50 dark:bg-brand-900/30 border-brand-500 text-brand-700 dark:text-brand-300 font-bold'
                    : 'bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:border-brand-300'
                  }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Catálogo de Materiales Especiales agregados por Administración (sin precios) */}
          {(() => {
            const specialItems = getTechnicianSpecialCatalogItems(remoteCatalogRows);
            if (specialItems.length === 0) return null;
            const q = catalogSearch.trim().toLowerCase();
            const filteredSpecial = q
              ? specialItems.filter(
                  (it) =>
                    it.name.toLowerCase().includes(q) ||
                    it.category.toLowerCase().includes(q) ||
                    it.keywords.some((k) => String(k).toLowerCase().includes(q))
                )
              : specialItems;
            return (
              <div className="pt-3 mt-2 border-t border-gray-200/80 dark:border-slate-700/80 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase font-bold text-brand-600 dark:text-brand-400 tracking-wider">
                    Materiales Especiales / Catálogo ({specialItems.length})
                  </span>
                </div>
                {specialItems.length > 6 && (
                  <div className="relative">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder="Buscar material especial..."
                      className="w-full pl-7 pr-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-white focus:outline-hidden focus:ring-1 focus:ring-brand-500"
                    />
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                  {filteredSpecial.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setDescription(item.name);
                        setUnit(item.unit || 'unidad');
                        const qtyInput = document.getElementById('extra-quantity-input');
                        if (qtyInput) qtyInput.focus();
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-all text-left
                        ${description === item.name
                          ? 'bg-brand-50 dark:bg-brand-900/30 border-brand-500 text-brand-700 dark:text-brand-300 font-bold'
                          : 'bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:border-brand-300'
                        }`}
                    >
                      {item.name}
                    </button>
                  ))}
                  {filteredSpecial.length === 0 && (
                    <span className="text-[11px] text-gray-400 italic">Sin coincidencias</span>
                  )}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Formulario de Carga */}
        <div className="card">
          <form onSubmit={handleAddExtra} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">
                Descripción del material / insumo
              </label>
              <input
                type="text"
                className="input"
                placeholder="Ej: Metros de caño, cable, aislación, gas R410A, ménsula..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Cantidad</label>
                <input
                  id="extra-quantity-input"
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="input font-bold"
                  placeholder="Ej: 2.5"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Unidad</label>
                <select
                  className="select font-medium"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                >
                  {UNIT_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
            </div>
            <button
              type="submit"
              className="btn-primary w-full mt-2"
              disabled={isSubmitting || !description || !quantity}
            >
              <Plus size={18} />
              Agregar a la Orden
            </button>
          </form>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wider mb-3 px-1">
            Cargados ({extras.length})
          </h2>
          {extras.length === 0 ? (
            <div className="text-center py-8 border-2 border-dashed border-gray-200 dark:border-slate-800 rounded-2xl">
              <Package size={32} className="text-gray-400 dark:text-gray-600 mx-auto mb-2" />
              <p className="text-gray-500 text-sm">No se agregaron materiales extra</p>
            </div>
          ) : (
            <div className="space-y-2">
              {extras.map((extra) => (
                <div key={extra.id} className="card py-3 px-4 flex items-center justify-between">
                  <div>
                    <p className="text-slate-900 dark:text-white font-medium text-sm">{extra.description}</p>
                    <p className="text-brand-500 dark:text-brand-400 text-xs font-mono mt-0.5 font-bold">
                      {extra.quantity} {UNIT_OPTIONS.find(u => u.value === extra.unit)?.label || extra.unit}
                    </p>
                  </div>
                  <button
                    onClick={() => handleDelete(extra.id)}
                    className="p-2 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mt-8 mb-4">
        <button
          onClick={handleBack}
          className="btn-secondary w-full"
        >
          Volver a la orden
        </button>
      </div>

      {/* Modal de confirmación para eliminar material */}
      <ConfirmModal
        isOpen={!!deletingExtraId}
        title="Eliminar Material"
        message="¿Confirmás que deseás eliminar este material o repuesto de la orden?"
        confirmText="Eliminar"
        cancelText="Conservar"
        confirmVariant="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingExtraId(null)}
      />
    </div>
  );
}
