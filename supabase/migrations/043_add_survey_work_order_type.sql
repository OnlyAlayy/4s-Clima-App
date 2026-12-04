-- Migración 043: Agregar 'survey' (Relevamiento / Visita Técnica) al ENUM work_order_type
ALTER TYPE public.work_order_type ADD VALUE IF NOT EXISTS 'survey';
