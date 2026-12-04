/**
 * @4s-clima/shared
 * Módulo central compartido entre la PWA del técnico y el panel administrativo.
 * 
 * Exporta: cliente Supabase, constantes, utilidades.
 */

// Supabase
export { supabase } from './supabase/client.js';

// Constantes
export {
  WORK_ORDER_STATUS,
  WORK_ORDER_TYPES,
  CHECKLIST_STATUS,
  USER_ROLES,
  EQUIPMENT_TYPES,
  PHOTO_TYPES,
  PHOTO_TYPE_LABELS,
  EXTRA_UNITS,
  CHECKLIST_ORDER_STATUS,
  WORK_ORDER_STATUS_LABELS,
  WORK_ORDER_TYPE_LABELS,
  EQUIPMENT_TYPE_LABELS,
  CHECKLIST_STATUS_LABELS,
  TARGET_UNITS,
  TARGET_UNIT_LABELS,
  UNIT_SCOPES,
  UNIT_SCOPE_LABELS,
  HOLD_REASONS,
  HOLD_REASON_LABELS,
  VISIT_OUTCOMES,
  VISIT_OUTCOME_LABELS,
} from './constants/index.js';

// Checklists predefinidos
export {
  CHECKLIST_TEMPLATES,
  OFFICIAL_4S_CHECKLIST_TEMPLATES,
  getChecklistByEquipmentType,
  SURVEY_CHECKLIST_TEMPLATE,
} from './constants/checklists.js';

// Catálogo Técnico Sanitizado para Técnicos (Sin Precios ni Márgenes)
export {
  TECHNICAL_CAPACITY_OPTIONS,
  TECHNICAL_COMBOS_BY_CAPACITY,
  getTechnicalMaterialChips,
  getFilteredTechnicalMaterialChips,
  getTechnicianSpecialCatalogItems,
} from './constants/technicalMaterials.js';

// Catálogo Oficial y Motor Dinámico de Costos e Inflación (Hoja 1 de Walter - Administración)
export {
  INSTALLATION_COMBOS_BY_CAPACITY,
  ARMORED_PIPE_SIZE_OPTIONS,
  CAPACITY_PIPE_CONFIG,
  CATALOG_CATEGORIES,
  EXTRA_CATALOG_CATEGORY_SUGGESTIONS,
  OFFICIAL_MATERIALS_CATALOG,
  DEFAULT_PRICING_PARAMETERS,
  calculateCopperPipePrice,
  calculateArmoredPipeBreakdown,
  calculateArmoredPipeCost,
  calculateArmoredPipePrice,
  calculateLaborPrice,
  calculateUninstallationPrice,
  buildCombosByCapacity,
  buildMaterialsCatalog,
  applyInflationAdjustment,
  findSuggestedPrice,
  calculateComboBudget,
} from './constants/materialsCatalog.js';

// Utilidades
export {
  formatDate,
  formatLocalDate,
  getArgentinaDate,
  formatTime,
  formatDateTime,
  formatCurrency,
  roundCurrency,
  generateOrderNumber,
  getStatusLabel,
  getStatusColor,
  truncateText,
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  resolveOrderLocation,
  calculateDistance,
  formatDistance,
  searchAddressCoordinates,
  calculateEtaMinutes,
  formatEta,
  calculateEstimatedArrival,
  evaluateSchedulePunctuality,
  isNearDestination,
  generateWhatsAppTrackingUrl,
} from './utils/index.js';
