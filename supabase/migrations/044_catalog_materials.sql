-- ==============================================================================
-- 4S Clima - Migración 044: Catálogo Editable de Materiales y Especiales
-- ==============================================================================
-- Permite a Administración y Dirección (public.is_admin()):
--   1. Agregar materiales especiales / personalizados (base_item_id NULL).
--   2. Editar nombre, categoría, unidad, costo de compra y precio de venta de
--      cualquier ítem del Catálogo Completo (incluidos los paramétricos base).
--   3. Ocultar/eliminar ítems del catálogo (active = false para ítems base o DELETE
--      para ítems personalizados).
--
-- Seguridad FSM:
--   - Los técnicos NO tienen acceso directo a public.catalog_materials (protege
--     cost_price y net_price).
--   - Se expone la función SECURITY DEFINER get_technician_catalog_materials()
--     que devuelve únicamente nombre, categoría, unidad y estado sin precios.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.catalog_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  base_item_id TEXT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Materiales Especiales / Otros',
  unit TEXT NOT NULL DEFAULT 'unidad',
  cost_price NUMERIC NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  net_price NUMERIC NOT NULL DEFAULT 0 CHECK (net_price >= 0),
  keywords TEXT[] NOT NULL DEFAULT '{}'::text[],
  show_to_technicians BOOLEAN NOT NULL DEFAULT true,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

COMMENT ON TABLE public.catalog_materials IS
  'Materiales especiales agregados y personalizaciones del Catálogo Completo de Extras.';

CREATE INDEX IF NOT EXISTS idx_catalog_materials_base_item_id ON public.catalog_materials(base_item_id);
CREATE INDEX IF NOT EXISTS idx_catalog_materials_active ON public.catalog_materials(active);

CREATE OR REPLACE FUNCTION public.set_catalog_materials_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_catalog_materials_updated_at ON public.catalog_materials;
CREATE TRIGGER trg_catalog_materials_updated_at
  BEFORE UPDATE ON public.catalog_materials
  FOR EACH ROW
  EXECUTE FUNCTION public.set_catalog_materials_updated_at();

ALTER TABLE public.catalog_materials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Catalog Materials: Admin All" ON public.catalog_materials;
CREATE POLICY "Catalog Materials: Admin All"
  ON public.catalog_materials
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE OR REPLACE FUNCTION public.get_technician_catalog_materials()
RETURNS TABLE (
  id UUID,
  base_item_id TEXT,
  name TEXT,
  category TEXT,
  unit TEXT,
  keywords TEXT[],
  show_to_technicians BOOLEAN,
  active BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    m.id,
    m.base_item_id,
    m.name,
    m.category,
    m.unit,
    m.keywords,
    m.show_to_technicians,
    m.active
  FROM public.catalog_materials m
  WHERE auth.uid() IS NOT NULL
  ORDER BY m.name ASC;
$$;

REVOKE ALL ON FUNCTION public.get_technician_catalog_materials() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_technician_catalog_materials() TO authenticated;
