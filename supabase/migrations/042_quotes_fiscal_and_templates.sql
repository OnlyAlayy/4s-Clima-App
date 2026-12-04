-- ==============================================================================
-- 4S Clima - Migración 042: Datos Fiscales, Plantillas Oficiales y Dólar BNA en Quotes
-- ==============================================================================
-- Extiende public.quotes para reflejar fielmente los 3 modelos oficiales de 4S Clima:
--   - 'standard': Presupuesto Puntual / Correctivo (tipo 315)
--   - 'obra': Presupuesto de Obra / Certificación con acopio e IPC/Dólar (tipo 314)
--   - 'maintenance_annual': Propuesta de Mantenimiento Preventivo Anual (tipo 10-012-26)
-- ==============================================================================

ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS client_cuit TEXT NULL,
  ADD COLUMN IF NOT EXISTS client_address TEXT NULL,
  ADD COLUMN IF NOT EXISTS client_iva_condition TEXT NULL DEFAULT 'Responsable Inscripto',
  ADD COLUMN IF NOT EXISTS template_type TEXT NOT NULL DEFAULT 'standard',
  ADD COLUMN IF NOT EXISTS dollar_reference NUMERIC NULL CHECK (dollar_reference IS NULL OR dollar_reference >= 0);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'check_quotes_template_type'
  ) THEN
    ALTER TABLE public.quotes
      ADD CONSTRAINT check_quotes_template_type
      CHECK (template_type IN ('standard', 'obra', 'maintenance_annual'));
  END IF;
END $$;

COMMENT ON COLUMN public.quotes.items IS
  'Arreglo JSONB de ítems presupuestados [{ description, unit, quantity, discount_pct, cost_price, unit_price, subtotal }].';
COMMENT ON COLUMN public.quotes.client_cuit IS
  'CUIT del cliente receptor del presupuesto.';
COMMENT ON COLUMN public.quotes.client_address IS
  'Domicilio fiscal o de obra del cliente receptor.';
COMMENT ON COLUMN public.quotes.client_iva_condition IS
  'Condición frente al IVA del cliente (Responsable Inscripto, Exento, Monotributo, Consumidor Final).';
COMMENT ON COLUMN public.quotes.template_type IS
  'Plantilla oficial del presupuesto: standard (315), obra (314), maintenance_annual (10-012-26).';
COMMENT ON COLUMN public.quotes.dollar_reference IS
  'Cotización dólar Banco Nación tipo vendedor de referencia al momento de emitir el presupuesto.';
