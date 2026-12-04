/**
 * Catálogo Técnico de Materiales para PWA del Técnico (Sanitizado - Sin Precios ni Márgenes).
 * 
 * Estándar Industrial FSM: Un técnico en campo solo releva ítems y cantidades físicas.
 * Jamás debe recibir en su bundle web costos de proveedores, precios de venta ni márgenes de ganancia (GM).
 */

export const TECHNICAL_CAPACITY_OPTIONS = [
  { key: '3000', label: '3.000 frig/h', pipeSpecs: '1/2" y 1/4"', gasPipe: '1/2', liquidPipe: '1/4' },
  { key: '4500', label: '4.500 frig/h', pipeSpecs: '1/2" y 3/8"', gasPipe: '1/2', liquidPipe: '3/8' },
  { key: '5500', label: '5.500 frig/h', pipeSpecs: '3/4" y 1/4"', gasPipe: '3/4', liquidPipe: '1/4' },
  { key: '6000', label: '6.000 frig/h', pipeSpecs: '5/8" y 1/4"', gasPipe: '5/8', liquidPipe: '1/4' },
  { key: '8000', label: '8.000 frig/h', pipeSpecs: '5/8" y 3/8"', gasPipe: '5/8', liquidPipe: '3/8' },
  { key: '12000_18000', label: '12.000 a 18.000 frig/h', pipeSpecs: '3/4" y 3/8"', gasPipe: '3/4', liquidPipe: '3/8' },
];

export const TECHNICAL_COMBOS_BY_CAPACITY = {
  '3000': {
    label: '3.000 frig/h',
    pipeSpecs: '1/2" y 1/4"',
    gasPipe: '1/2',
    liquidPipe: '1/4',
    bracketLabel: 'Ménsula 42cm',
    floorLegsLabel: 'Patas Piso',
  },
  '4500': {
    label: '4.500 frig/h',
    pipeSpecs: '1/2" y 3/8"',
    gasPipe: '1/2',
    liquidPipe: '3/8',
    bracketLabel: 'Ménsula 52cm',
    floorLegsLabel: 'Patas Piso',
  },
  '5500': {
    label: '5.500 frig/h',
    pipeSpecs: '3/4" y 1/4"',
    gasPipe: '3/4',
    liquidPipe: '1/4',
    bracketLabel: 'Ménsula 62cm',
    floorLegsLabel: 'Patas Piso',
  },
  '6000': {
    label: '6.000 frig/h',
    pipeSpecs: '5/8" y 1/4"',
    gasPipe: '5/8',
    liquidPipe: '1/4',
    bracketLabel: 'Ménsula 82cm',
    floorLegsLabel: 'Patas Piso',
  },
  '8000': {
    label: '8.000 frig/h',
    pipeSpecs: '5/8" y 3/8"',
    gasPipe: '5/8',
    liquidPipe: '3/8',
    bracketLabel: 'Ménsula 82cm',
    floorLegsLabel: 'Patas Piso',
  },
  '12000_18000': {
    label: '12.000 a 18.000 frig/h',
    pipeSpecs: '3/4" y 3/8"',
    gasPipe: '3/4',
    liquidPipe: '3/8',
    bracketLabel: 'Ménsula 82cm',
    floorLegsLabel: 'Patas Piso 5TR Reforzadas',
  },
};

/**
 * Devuelve la lista de chips de materiales sugeridos para una capacidad dada (sin precios).
 * Incluye tanto el Kit de Cañería Armada completa como cada caño por separado según medida.
 */
export function getTechnicalMaterialChips(capacityKey = '3000') {
  const combo = TECHNICAL_COMBOS_BY_CAPACITY[capacityKey] || TECHNICAL_COMBOS_BY_CAPACITY['3000'];

  return [
    {
      label: `Kit Cañería (${combo.pipeSpecs})`,
      desc: `Kit Cañería Armada (${combo.pipeSpecs} - ${combo.label})`,
      unit: 'metro',
    },
    {
      label: `Caño ${combo.gasPipe}" solo`,
      desc: `Caño de Cobre ${combo.gasPipe}"`,
      unit: 'metro',
    },
    {
      label: `Caño ${combo.liquidPipe}" solo`,
      desc: `Caño de Cobre ${combo.liquidPipe}"`,
      unit: 'metro',
    },
    {
      label: combo.bracketLabel,
      desc: combo.bracketLabel,
      unit: 'unidad',
    },
    {
      label: 'Patas Ménsula',
      desc: 'Patas Ménsula',
      unit: 'unidad',
    },
    {
      label: combo.floorLegsLabel,
      desc: combo.floorLegsLabel,
      unit: 'unidad',
    },
    {
      label: 'Kit Fijación',
      desc: 'Kit Fijación (Tarugos y Bulones)',
      unit: 'unidad',
    },
    {
      label: 'M.O. Instalación',
      desc: `Mano de Obra Instalación ${combo.label}`,
      unit: 'unidad',
    },
    {
      label: 'Desinstalación',
      desc: `Desinstalación ${combo.label} (50% M.O.)`,
      unit: 'unidad',
      baseItemId: `mo-des-${capacityKey === '12000_18000' ? '12000' : capacityKey}`,
    },
  ];
}

function sizeToSlug(size = '') {
  return String(size).trim().replace(/"/g, '').replace(/\s+/g, '-').replace(/\//g, '-');
}

/**
 * Devuelve chips de instalación por capacidad aplicando personalizaciones/ocultamientos del catálogo (sin precios).
 */
export function getFilteredTechnicalMaterialChips(capacityKey = '3000', remoteCatalogRows = []) {
  const combo = TECHNICAL_COMBOS_BY_CAPACITY[capacityKey] || TECHNICAL_COMBOS_BY_CAPACITY['3000'];
  const capSlug = capacityKey === '12000_18000' ? '12000' : capacityKey;
  const bracketIdMap = {
    'Ménsula 42cm': 'men-42',
    'Ménsula 52cm': 'men-52',
    'Ménsula 62cm': 'men-62',
    'Ménsula 82cm': 'men-82',
  };
  const baseChips = [
    {
      label: `Kit Cañería (${combo.pipeSpecs})`,
      desc: `Kit Cañería Armada (${combo.pipeSpecs} - ${combo.label})`,
      unit: 'metro',
      baseItemId: `mat-combo-${capSlug}`,
    },
    {
      label: `Caño ${combo.gasPipe}" solo`,
      desc: `Caño de Cobre ${combo.gasPipe}"`,
      unit: 'metro',
      baseItemId: `cop-${sizeToSlug(combo.gasPipe)}`,
    },
    {
      label: `Caño ${combo.liquidPipe}" solo`,
      desc: `Caño de Cobre ${combo.liquidPipe}"`,
      unit: 'metro',
      baseItemId: `cop-${sizeToSlug(combo.liquidPipe)}`,
    },
    {
      label: combo.bracketLabel,
      desc: combo.bracketLabel,
      unit: 'unidad',
      baseItemId: bracketIdMap[combo.bracketLabel] || 'men-42',
    },
    {
      label: 'Patas Ménsula',
      desc: 'Patas Ménsula',
      unit: 'unidad',
      baseItemId: 'pat-men',
    },
    {
      label: combo.floorLegsLabel,
      desc: combo.floorLegsLabel,
      unit: 'unidad',
      baseItemId: capacityKey === '12000_18000' ? 'pat-pis-5tr' : 'pat-pis',
    },
    {
      label: 'Kit Fijación',
      desc: 'Kit Fijación (Tarugos y Bulones)',
      unit: 'unidad',
      baseItemId: 'kit-fij',
    },
    {
      label: 'M.O. Instalación',
      desc: `Mano de Obra Instalación ${combo.label}`,
      unit: 'unidad',
      baseItemId: `mo-ins-${capSlug}`,
    },
    {
      label: 'Desinstalación',
      desc: `Desinstalación ${combo.label} (50% M.O.)`,
      unit: 'unidad',
      baseItemId: `mo-des-${capSlug}`,
    },
  ];

  const ovMap = new Map();
  (remoteCatalogRows || []).forEach((row) => {
    if (row?.base_item_id) ovMap.set(row.base_item_id, row);
  });

  return baseChips.reduce((acc, chip) => {
    const ov = ovMap.get(chip.baseItemId);
    if (ov && (ov.active === false || ov.show_to_technicians === false)) {
      return acc;
    }
    if (ov) {
      acc.push({
        label: ov.name || chip.label,
        desc: ov.name || chip.desc,
        unit: ov.unit || chip.unit,
      });
    } else {
      acc.push({ label: chip.label, desc: chip.desc, unit: chip.unit });
    }
    return acc;
  }, []);
}

/**
 * Devuelve los materiales especiales o editados visibles para el técnico (sin precios ni costos).
 */
export function getTechnicianSpecialCatalogItems(remoteCatalogRows = []) {
  if (!Array.isArray(remoteCatalogRows)) return [];
  return remoteCatalogRows
    .filter((row) => row && row.active !== false && row.show_to_technicians !== false && !row.base_item_id)
    .map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category || 'Materiales Especiales / Otros',
      unit: row.unit || 'unidad',
      keywords: Array.isArray(row.keywords) ? row.keywords : [],
    }));
}
