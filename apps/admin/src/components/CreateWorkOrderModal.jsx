import { useState, useEffect } from 'react';
import { X, Wind, Box, QrCode } from 'lucide-react';
import { supabase } from '@4s-clima/shared/supabase';
import { getArgentinaDate } from '@4s-clima/shared';
import { WORK_ORDER_TYPES, WORK_ORDER_TYPE_LABELS, TARGET_UNITS, TARGET_UNIT_LABELS } from '@4s-clima/shared/constants';
import LocationPickerMap from './geo/LocationPickerMap';

export default function CreateWorkOrderModal({ isOpen, onClose, onCreated }) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Opciones para los select
  const [clients, setClients] = useState([]);
  const [plants, setPlants] = useState([]);
  const [equipment, setEquipment] = useState([]);
  const [technicians, setTechnicians] = useState([]);
  const [checklistTemplates, setChecklistTemplates] = useState([]);

  // Form state
  const [clientId, setClientId] = useState('');
  const [plantId, setPlantId] = useState('');
  const [equipmentId, setEquipmentId] = useState('');
  const [targetUnit, setTargetUnit] = useState(TARGET_UNITS.BOTH);
  const [technicianId, setTechnicianId] = useState('');
  const [checklistTemplateId, setChecklistTemplateId] = useState('');
  const [type, setType] = useState(WORK_ORDER_TYPES.PREVENTIVE);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [observations, setObservations] = useState('');

  // Geolocalización y clientes eventuales (1 sola vez)
  const [customCoords, setCustomCoords] = useState({ lat: null, lng: null });
  const [customAddress, setCustomAddress] = useState('');

  // Cargar datos iniciales (clientes y técnicos)
  useEffect(() => {
    if (isOpen) {
      loadInitialData();
      resetForm();
    }
  }, [isOpen]);

  // Cargar plantas cuando cambia el cliente
  useEffect(() => {
    if (clientId) {
      loadPlants(clientId);
      setPlantId('');
      setEquipmentId('');
    } else {
      setPlants([]);
    }
  }, [clientId]);

  // Cargar equipos y heredar coordenadas cuando cambia la planta
  useEffect(() => {
    if (plantId && plantId !== 'custom') {
      loadEquipment(plantId);
      setEquipmentId('');
      const selected = plants.find(p => p.id === plantId);
      if (selected?.latitude && selected?.longitude) {
        setCustomCoords({ lat: selected.latitude, lng: selected.longitude });
      } else {
        setCustomCoords({ lat: null, lng: null });
      }
      setCustomAddress(selected?.address || '');
    } else {
      setEquipment([]);
      if (plantId === 'custom') {
        setEquipmentId('');
      }
    }
  }, [plantId, plants]);

  const loadInitialData = async () => {
    const [clientsRes, techRes, tplRes] = await Promise.all([
      supabase.from('clients').select('id, name').neq('active', false).order('name'),
      supabase.from('users').select('id, name').eq('role', 'tecnico').neq('active', false).order('name'),
      supabase.from('checklist_templates').select('id, name, equipment_type').eq('active', true).order('name')
    ]);
    if (clientsRes.data) setClients(clientsRes.data);
    if (techRes.data) setTechnicians(techRes.data);
    if (tplRes.data) setChecklistTemplates(tplRes.data);
  };

  const loadPlants = async (cId) => {
    const { data } = await supabase.from('plants').select('id, name, address, latitude, longitude').eq('client_id', cId).order('name');
    if (data) setPlants(data);
  };

  const loadEquipment = async (pId) => {
    const { data } = await supabase.from('equipment').select('*').eq('plant_id', pId);
    if (data) setEquipment(data);
  };

  const resetForm = () => {
    setClientId('');
    setPlantId('');
    setEquipmentId('');
    setTargetUnit(TARGET_UNITS.BOTH);
    setTechnicianId('');
    setChecklistTemplateId('');
    setType(WORK_ORDER_TYPES.PREVENTIVE);
    setDate(getArgentinaDate()); // Hoy
    setTime('');
    setObservations('');
    setCustomCoords({ lat: null, lng: null });
    setCustomAddress('');
    setError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const isCustom = plantId === 'custom' || (!plantId && plants.length === 0);
    if (!clientId || (!plantId && !isCustom) || !technicianId || !date) {
      setError('Por favor completá los campos obligatorios.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    // Generar un número de orden aleatorio para MVP (ej: OT-20231024-XXXX)
    const randomHex = Math.random().toString(16).slice(2, 6).toUpperCase();
    const orderNumber = `OT-${date.replace(/-/g, '')}-${randomHex}`;

    let { data: insertedOrder, error: insertError } = await supabase.from('work_orders').insert({
      order_number: orderNumber,
      client_id: clientId,
      plant_id: isCustom ? null : plantId,
      equipment_id: equipmentId || null,
      target_unit: equipmentId ? targetUnit : 'both',
      assigned_to: technicianId,
      type,
      is_survey_only: type === WORK_ORDER_TYPES.SURVEY,
      scheduled_date: date,
      scheduled_time: time || null,
      observations,
      status: 'pending',
      checklist_status: 'draft',
      checklist_template_id: checklistTemplateId || null,
      custom_address: isCustom ? (customAddress || null) : null,
      custom_latitude: customCoords.lat,
      custom_longitude: customCoords.lng,
      is_custom_location: isCustom,
    }).select().single();

    // Fallback resiliente si target_unit o is_survey_only no fueron migrados aún
    if (insertError && insertError.message && (insertError.message.includes('target_unit') || insertError.message.includes('is_survey_only'))) {
      console.warn('Columna opcional no detectada aún, reintentando insert sin ella:', insertError.message);
      const resRetry = await supabase.from('work_orders').insert({
        order_number: orderNumber,
        client_id: clientId,
        plant_id: isCustom ? null : plantId,
        equipment_id: equipmentId || null,
        assigned_to: technicianId,
        type,
        scheduled_date: date,
        scheduled_time: time || null,
        observations: [
          observations ? observations : '',
          equipmentId && targetUnit !== 'both' ? `[Alcance: ${TARGET_UNIT_LABELS[targetUnit] || targetUnit}]` : ''
        ].filter(Boolean).join(' | ') || null,
        status: 'pending',
        checklist_status: 'draft',
        checklist_template_id: checklistTemplateId || null,
        custom_address: isCustom ? (customAddress || null) : null,
        custom_latitude: customCoords.lat,
        custom_longitude: customCoords.lng,
        is_custom_location: isCustom,
      }).select().single();
      insertedOrder = resRetry.data;
      insertError = resRetry.error;
    }

    setIsSubmitting(false);

    if (insertError) {
      if (insertError.message?.includes('work_order_type') && type === WORK_ORDER_TYPES.SURVEY) {
        setError('Falta ejecutar la migración 043_add_survey_work_order_type.sql en Supabase para habilitar el tipo "Relevamiento / Visita Técnica".');
      } else {
        setError(insertError.message);
      }
    } else {
      if (technicianId) {
        supabase.functions.invoke('notify-assignment', {
          body: { record: insertedOrder || { order_number: orderNumber, assigned_to: technicianId } }
        }).catch(() => {});
      }
      onCreated();
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-elevated w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col animate-slide-up border border-transparent dark:border-slate-700">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 dark:border-slate-700 flex items-center justify-between">
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">Nueva Orden de Trabajo</h2>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-full text-gray-500 dark:text-gray-400 transition-colors">
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto">
          {error && (
            <div className="mb-6 p-4 bg-red-50 border border-red-100 text-red-600 rounded-xl text-sm">
              {error}
            </div>
          )}

          <form id="create-ot-form" onSubmit={handleSubmit} className="space-y-5">
            {/* Cliente y Planta */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Cliente *</label>
                <select className="select" value={clientId} onChange={(e) => setClientId(e.target.value)} required>
                  <option value="">Seleccionar cliente...</option>
                  {clients.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Planta / Destino *</label>
                <select className="select" value={plantId} onChange={(e) => setPlantId(e.target.value)} disabled={!clientId} required>
                  <option value="">Seleccionar destino...</option>
                  {plants.map(p => (
                    <option key={p.id} value={p.id}>{p.name} {p.address ? `(${p.address})` : ''}</option>
                  ))}
                  <option value="custom">Ubicación eventual / Sin sucursal fija (1 sola vez)</option>
                </select>
              </div>
            </div>

            {/* Dirección para trabajo eventual de 1 sola vez */}
            {plantId === 'custom' && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Dirección del Trabajo Eventual *</label>
                <input
                  type="text"
                  className="input"
                  placeholder="Ej: Av. Callao 1234, CABA"
                  value={customAddress}
                  onChange={(e) => setCustomAddress(e.target.value)}
                  required
                />
              </div>
            )}

            {/* Mapa interactivo: hereda coordenadas de planta o permite fijar pin eventual */}
            {(plantId || customCoords.lat) && (
              <LocationPickerMap
                latitude={customCoords.lat}
                longitude={customCoords.lng}
                addressText={customAddress || plants.find(p => p.id === plantId)?.address || ''}
                onChange={({ lat, lng }) => setCustomCoords({ lat, lng })}
                label={plantId === 'custom' ? "Ubicación GPS (Cliente Eventual)" : "Ubicación GPS de la Orden"}
              />
            )}

            {/* Equipo */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Equipo a mantener (Opcional)</label>
              <select
                className="select"
                value={equipmentId}
                onChange={(e) => {
                  const eqId = e.target.value;
                  setEquipmentId(eqId);
                  if (eqId) {
                    const selectedEq = equipment.find(item => item.id === eqId);
                    if (selectedEq) {
                      const matchingTpl = checklistTemplates.find(t => t.equipment_type === selectedEq.type);
                      if (matchingTpl) {
                        setChecklistTemplateId(matchingTpl.id);
                      }
                    }
                  }
                }}
                disabled={!plantId || plantId === 'custom'}
              >
                <option value="">Aplica a toda la planta / Múltiples equipos</option>
                {equipment.map(e => (
                  <option key={e.id} value={e.id}>
                    {e.qr_token ? `[${e.qr_token}] ` : ''}{e.type.toUpperCase()} {e.brand} {e.indoor_model || e.model || ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Recuadro informativo del Equipo Dual y Selector de Alcance */}
            {(() => {
              const selectedEq = equipment.find(e => e.id === equipmentId);
              if (!selectedEq) return null;

              const uiModel = selectedEq.indoor_model || selectedEq.model || 'S/D';
              const uiSerial = selectedEq.indoor_serial || selectedEq.serial_number || 'S/D';
              const uiLoc = selectedEq.indoor_location || selectedEq.location_description || 'No especificada';

              const ueModel = selectedEq.outdoor_model || 'S/D';
              const ueSerial = selectedEq.outdoor_serial || 'S/D';
              const ueLoc = selectedEq.outdoor_location || 'No especificada';

              return (
                <div className="p-4 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/80 rounded-2xl space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                        {selectedEq.qr_token || 'S/TOKEN'}
                      </span>
                      <span className="text-xs font-bold text-gray-800 dark:text-gray-200">
                        {selectedEq.brand} {uiModel}
                      </span>
                    </div>
                    <span className="text-[11px] text-gray-500 font-medium">1 QR Vinculado (UI + UE)</span>
                  </div>

                  {/* Fichas desglosadas UI y UE */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="bg-sky-50/70 dark:bg-sky-950/30 p-2.5 rounded-xl border border-sky-200/70 dark:border-sky-800/50 space-y-1">
                      <div className="flex items-center gap-1.5 font-bold text-sky-900 dark:text-sky-300">
                        <Wind size={13} className="text-sky-600 dark:text-sky-400" />
                        <span>Unidad Interior (UI - Evaporadora)</span>
                      </div>
                      <div className="text-gray-700 dark:text-gray-300">Modelo: <span className="font-medium">{uiModel}</span></div>
                      <div className="text-gray-500 font-mono text-[11px]">Serie: {uiSerial}</div>
                      <div className="text-gray-600 dark:text-gray-400 text-[11px] truncate">Ubicación: {uiLoc}</div>
                    </div>

                    <div className="bg-amber-50/70 dark:bg-amber-950/30 p-2.5 rounded-xl border border-amber-200/70 dark:border-amber-800/50 space-y-1">
                      <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-300">
                        <Box size={13} className="text-amber-600 dark:text-amber-400" />
                        <span>Unidad Exterior (UE - Condensadora)</span>
                      </div>
                      <div className="text-gray-700 dark:text-gray-300">Modelo: <span className="font-medium">{ueModel}</span></div>
                      <div className="text-gray-500 font-mono text-[11px]">Serie: {ueSerial}</div>
                      <div className="text-gray-600 dark:text-gray-400 text-[11px] truncate">Ubicación: {ueLoc}</div>
                    </div>
                  </div>

                  {/* Selector rápido: Alcance sobre el Equipo */}
                  <div>
                    <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                      Alcance de la Orden sobre el Equipo (target_unit) *
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {Object.entries(TARGET_UNIT_LABELS).map(([val, label]) => {
                        const isChosen = targetUnit === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setTargetUnit(val)}
                            className={`p-2 rounded-xl text-left border text-xs font-semibold transition-all ${
                              isChosen
                                ? 'bg-brand-50 border-brand-500 text-brand-900 dark:bg-brand-950/50 dark:border-brand-500 dark:text-brand-200 shadow-sm'
                                : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-gray-300 hover:border-gray-300'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span>{label}</span>
                              {isChosen && <div className="w-2 h-2 rounded-full bg-brand-500" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })()}

            <hr className="border-gray-100" />

            {/* Técnico, Fecha y Hora */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Técnico Asignado *</label>
                <select className="select" value={technicianId} onChange={(e) => setTechnicianId(e.target.value)} required>
                  <option value="">Seleccionar técnico...</option>
                  {technicians.map(t => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Fecha Prog. *</label>
                <input 
                  type="date" 
                  className="input" 
                  value={date} 
                  onChange={(e) => setDate(e.target.value)}
                  required 
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Hora Prog. (Opcional)</label>
                <input 
                  type="time" 
                  className="input" 
                  value={time} 
                  onChange={(e) => setTime(e.target.value)}
                />
              </div>
            </div>

            {/* Tipo y Plantilla de Checklist */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Tipo de Tarea *</label>
                <select className="select" value={type} onChange={(e) => setType(e.target.value)} required>
                  {Object.values(WORK_ORDER_TYPES).map((val) => (
                    <option key={val} value={val}>{WORK_ORDER_TYPE_LABELS[val] || val}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Plantilla de Checklist</label>
                <select 
                  className="select" 
                  value={checklistTemplateId} 
                  onChange={(e) => setChecklistTemplateId(e.target.value)}
                >
                  <option value="">Por defecto (Según tipo de equipo)</option>
                  {checklistTemplates.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {type === WORK_ORDER_TYPES.SURVEY && (
              <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/60 text-xs text-teal-900 dark:text-teal-200">
                <strong>Modo Relevamiento / Visita Técnica:</strong> El técnico relevará el sitio, sacará fotos de referencia y anotará la lista de materiales necesarios para que Administración arme el presupuesto.
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Observaciones para el técnico</label>
              <textarea 
                className="input min-h-[100px] resize-y" 
                placeholder={
                  type === WORK_ORDER_TYPES.SURVEY
                    ? 'Ej: Primera visita de obra. Relevar medidas, trazado de cañería y listado de materiales necesarios...'
                    : 'Ej: Pedir llave del subsuelo en recepción...'
                }
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
              />
            </div>
          </form>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-100 dark:border-slate-700 bg-gray-50 dark:bg-slate-900/50 flex justify-end gap-3 rounded-b-2xl">
          <button 
            type="button" 
            onClick={onClose} 
            className="btn-secondary"
            disabled={isSubmitting}
          >
            Cancelar
          </button>
          <button 
            form="create-ot-form" 
            type="submit" 
            className="btn-primary"
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Creando...' : 'Crear Orden'}
          </button>
        </div>
      </div>
    </div>
  );
}
