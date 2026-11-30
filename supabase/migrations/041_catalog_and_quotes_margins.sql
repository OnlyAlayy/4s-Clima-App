-- ==============================================================================
-- 4S Clima - Migración 041: Costos Internos y Rentabilidad Estimada en Quotes
-- ==============================================================================
-- Nota de Inspección de Esquema:
-- 1. El Catálogo de Extras/Materiales se gestiona paramétricamente en
--    public.pricing_parameters (id = 'default', columna parameters JSONB)
--    junto a buildMaterialsCatalog en @4s-clima/shared (no existe tabla
--    relacional separada catalog_items / extra_catalog).
-- 2. public.extras.cost_price ya fue incorporada en la migración 037.
-- 3. Esta migración extiende public.quotes para persistir la foto interna
--    de costos y ganancia estimada (solo visible para administración).
-- ==============================================================================

ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS cost_total NUMERIC NULL DEFAULT 0 CHECK (cost_total IS NULL OR cost_total >= 0),
  ADD COLUMN IF NOT EXISTS estimated_profit NUMERIC NULL DEFAULT 0;

COMMENT ON COLUMN public.quotes.items IS
  'Arreglo JSONB de ítems presupuestados [{ description, unit, quantity, cost_price, unit_price, subtotal }].';

COMMENT ON COLUMN public.quotes.cost_total IS
  'Costo interno estimado total de materiales/insumos del presupuesto (sin IVA, uso exclusivo interno).';

COMMENT ON COLUMN public.quotes.estimated_profit IS
  'Ganancia neta estimada del presupuesto (subtotal neto - cost_total, sin IVA, uso exclusivo interno).';
