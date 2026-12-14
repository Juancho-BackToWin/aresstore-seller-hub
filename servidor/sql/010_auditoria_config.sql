-- 010 · Registro automático de los cambios de configuración de los agentes (14-dic-2026)
--
-- Por qué: entre el 9 y el 14-dic alguien subió el ACOS objetivo de la «venta
-- normal» en amz_config.ppc_productos (cuero 10 → 14 %, FBA0101-0102 10 → 16 %)
-- sin dejar fila en amz_recomendaciones. Fue una sesión de chat del 13-dic que
-- fijó dos objetivos «porque no estaban decididos» y no lo registró. Con el 14 %
-- el agente 5 propuso la fila 172. Una regla escrita no basta: el registro lo
-- hace la base de datos, lo cambie quien lo cambie.
--
-- Qué hace: cada INSERT o UPDATE que cambie el valor de una clave de la lista
-- deja una fila en amz_recomendaciones (modulo 'config_auditoria', estado
-- 'ejecutada') con el valor anterior y el nuevo. Solo claves sin secretos:
-- nunca se audita recolector_key ni nada que contenga llaves.
--
-- Qué NO hace: no impide el cambio ni dice si es correcto. Quien cambie la
-- configuración sigue teniendo que dejar su propia fila con el motivo (N4).

create or replace function public.amz_config_auditar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  claves_auditadas constant text[] := array['ppc_productos','ppc_cambios_manuales'];
  v_antes text;
begin
  if not (new.clave = any(claves_auditadas)) then
    return new;
  end if;
  v_antes := case when tg_op = 'UPDATE' then old.valor else null end;
  if v_antes is not distinct from new.valor then
    return new;
  end if;
  insert into public.amz_recomendaciones (modulo, accion, motivo, confianza, estado, decidido_en, datos)
  values (
    'config_auditoria',
    'Cambio en amz_config.' || new.clave || ' (registro automático)',
    'Registro automático de la base de datos. Si no hay una fila propia con el motivo en los minutos anteriores, el cambio no está justificado: revisar contra N4.',
    'alta', 'ejecutada', now(),
    jsonb_build_object(
      'clave', new.clave,
      'usuario_bd', current_user,
      'antes', v_antes,
      'despues', new.valor
    )
  );
  return new;
end;
$$;

revoke all on function public.amz_config_auditar() from public, anon, authenticated;

drop trigger if exists amz_config_auditoria on public.amz_config;
create trigger amz_config_auditoria
  after insert or update on public.amz_config
  for each row execute function public.amz_config_auditar();
