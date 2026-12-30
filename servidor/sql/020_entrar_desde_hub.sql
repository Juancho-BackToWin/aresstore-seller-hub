-- 020 · 30-dic-2026 · Entrar en el Seller con la sesión del Arestora Hub.
-- La función Edge seller-panel solo deja pasar a esta cuenta del Hub (proyecto
-- captacion-arestora). No cambia permisos ni políticas: amz_exigir_titular() sigue igual.
insert into public.amz_config (clave, valor)
values ('titular_hub_uid', 'be94e652-7b10-4cdb-b6f4-04eb22bc1880')
on conflict (clave) do update set valor = excluded.valor;
