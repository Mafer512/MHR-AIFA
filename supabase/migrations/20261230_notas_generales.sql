-- ============================================================================
-- Notas generales del reporte de revisión
--
-- La app envía notas_generales al guardar, pero la columna no existía: la base
-- rechazaba el registro y la app lo reintentaba sin las notas NI el
-- representante de área. Ambos datos salían en el PDF y no quedaban guardados.
--
-- Los reportes anteriores se quedan con el dato vacío; sólo está en su PDF.
--
-- No hacen falta permisos nuevos: los de public.reports son de toda la tabla.
-- Ejecutar en el SQL Editor de Supabase. Puede correrse varias veces.
-- ============================================================================

alter table public.reports add column if not exists notas_generales text;

comment on column public.reports.notas_generales is
    'Observaciones generales escritas al pie del formato de revisión.';

-- Que la API reconozca la columna de inmediato
notify pgrst, 'reload schema';

-- Comprobación: debe devolver las tres columnas
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'reports'
  and column_name in ('notas_generales', 'Area_Representante', 'Area_Representante_Nombre');
