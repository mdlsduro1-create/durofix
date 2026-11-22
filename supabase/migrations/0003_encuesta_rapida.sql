-- =====================================================================
-- PULSO 0003: encuesta rápida por QR (piloto ligero, sin cuentas).
-- El estudiante escanea un QR, elige su curso y responde de forma anónima:
-- no se guarda nombre, correo, IP ni aparato.
-- La encargada configura todo desde un enlace con clave (sin cuenta).
-- El panel nunca recibe respuestas individuales: solo totales por grupo,
-- y cualquier grupo con menos del mínimo de respuestas queda oculto.
-- =====================================================================

create table if not exists public.quick_surveys (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique check (code ~ '^[A-Z0-9]{4,12}$'),
  admin_hash    text not null,
  title         text not null check (char_length(title) between 3 and 80),
  institution   text not null default '' check (char_length(institution) <= 120),
  intro         text check (intro is null or char_length(intro) <= 300),
  courses       text[] not null default '{}' check (cardinality(courses) <= 60),
  ask_profile   boolean not null default true,
  ask_mood      boolean not null default true,
  mood_prompt   text check (mood_prompt is null or char_length(mood_prompt) <= 120),
  ask_gad       boolean not null default true,
  ask_opinion   boolean not null default true,
  is_open       boolean not null default false,
  min_k         integer not null default 5 check (min_k between 3 and 15),
  max_responses integer not null default 3000 check (max_responses between 10 and 10000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.quick_surveys enable row level security;

create table if not exists public.quick_responses (
  id          bigint generated always as identity primary key,
  survey_id   uuid not null references public.quick_surveys(id) on delete cascade,
  course      text not null,
  sex         text check (sex in ('mujer', 'hombre', 'otro', 'nd')),
  age         smallint check (age between 10 and 20),
  mood        smallint check (mood between 1 and 5),
  gad         smallint[] check (gad is null or (cardinality(gad) = 7 and gad <@ '{0,1,2,3}'::smallint[])),
  gad_score   smallint check (gad_score between 0 and 21),
  weekly      text check (weekly in ('si', 'tal_vez', 'no')),
  chat        text check (chat in ('si', 'tal_vez', 'no')),
  worries     text[] not null default '{}' check (worries <@ '{examenes,tareas,companeros,casa,futuro,otro}'::text[]),
  created_at  timestamptz not null default now()
);
create index if not exists quick_responses_survey_idx on public.quick_responses (survey_id, course);
alter table public.quick_responses enable row level security;

-- ---------------------------------------------------------------------
-- Crear una encuesta: solo desde el editor SQL.
-- Devuelve el código público y la clave del panel, una sola vez.
-- ---------------------------------------------------------------------
create or replace function private.qs_create(p_title text, p_institution text, p_courses text[] default '{}')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_code text; v_token text;
begin
  loop
    v_code := private.rand_code(6);
    exit when not exists (select 1 from public.quick_surveys where code = v_code);
  end loop;
  v_token := encode(extensions.gen_random_bytes(18), 'hex');
  insert into public.quick_surveys (code, admin_hash, title, institution, courses)
  values (v_code, private.sha(v_token), left(trim(p_title), 80), left(trim(coalesce(p_institution, '')), 120),
          coalesce((select array_agg(distinct left(trim(c), 30)) from unnest(p_courses) c where trim(c) <> ''), '{}'));
  return jsonb_build_object('code', v_code, 'token', v_token);
end $$;

create or replace function private.qs_auth(p_code text, p_token text) returns public.quick_surveys
language plpgsql stable security definer set search_path = '' as $$
declare s public.quick_surveys;
begin
  select * into s from public.quick_surveys where code = upper(trim(coalesce(p_code, '')));
  if s.id is null or p_token is null or s.admin_hash <> private.sha(p_token) then
    raise exception 'clave_invalida';
  end if;
  return s;
end $$;

-- Grado a partir del nombre del curso ("5to B" -> "5"); si no empieza con un número, el curso entero.
create or replace function private.qs_grade(c text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(substring(c from '^\s*(\d+)'), c)
$$;

-- ---------------------------------------------------------------- público (sin cuenta)
create or replace function public.qs_public(p_code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'title', s.title, 'institution', s.institution, 'intro', s.intro, 'courses', to_jsonb(s.courses),
    'ask_profile', s.ask_profile, 'ask_mood', s.ask_mood, 'mood_prompt', s.mood_prompt,
    'ask_gad', s.ask_gad, 'ask_opinion', s.ask_opinion, 'is_open', s.is_open)
  from public.quick_surveys s where s.code = upper(trim(coalesce(p_code, '')))
$$;

create or replace function public.qs_submit(
  p_code text, p_course text, p_sex text, p_age integer, p_mood integer,
  p_gad integer[], p_weekly text, p_chat text, p_worries text[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.quick_surveys; v_gad smallint[]; v_score integer;
begin
  select * into s from public.quick_surveys where code = upper(trim(coalesce(p_code, '')));
  if s.id is null then raise exception 'encuesta_no_encontrada'; end if;
  if not s.is_open then raise exception 'encuesta_cerrada'; end if;
  if p_course is null or not (p_course = any (s.courses)) then raise exception 'curso_no_valido'; end if;
  if (select count(*) from public.quick_responses where survey_id = s.id) >= s.max_responses then
    raise exception 'limite_respuestas';
  end if;
  -- Freno contra envíos automáticos: como mucho 120 respuestas por minuto en una encuesta.
  if (select count(*) from public.quick_responses where survey_id = s.id and created_at > now() - interval '1 minute') >= 120 then
    raise exception 'demasiadas_respuestas';
  end if;
  if s.ask_profile and (p_sex is null or p_sex not in ('mujer', 'hombre', 'otro', 'nd')) then raise exception 'respuestas_invalidas'; end if;
  if p_age is not null and p_age not between 10 and 20 then raise exception 'respuestas_invalidas'; end if;
  if s.ask_mood and (p_mood is null or p_mood not between 1 and 5) then raise exception 'respuestas_invalidas'; end if;
  if s.ask_gad then
    if p_gad is null or cardinality(p_gad) <> 7 or exists (select 1 from unnest(p_gad) x where x is null or x not between 0 and 3) then
      raise exception 'respuestas_invalidas';
    end if;
    v_gad := p_gad::smallint[];
    select sum(x) into v_score from unnest(p_gad) x;
  end if;
  if s.ask_opinion and (p_weekly is null or p_weekly not in ('si', 'tal_vez', 'no') or p_chat is null or p_chat not in ('si', 'tal_vez', 'no')) then
    raise exception 'respuestas_invalidas';
  end if;
  insert into public.quick_responses (survey_id, course, sex, age, mood, gad, gad_score, weekly, chat, worries)
  values (s.id, p_course,
          case when s.ask_profile then p_sex end, case when s.ask_profile then p_age end,
          case when s.ask_mood then p_mood end, v_gad, v_score,
          case when s.ask_opinion then p_weekly end, case when s.ask_opinion then p_chat end,
          case when s.ask_opinion then coalesce((
            select array_agg(distinct w) from unnest(coalesce(p_worries, '{}')) w
            where w in ('examenes', 'tareas', 'companeros', 'casa', 'futuro', 'otro')), '{}') else '{}' end);
  return jsonb_build_object('ok', true, 'suggest_talk', coalesce(v_score >= 10, false) or coalesce(p_mood <= 2, false));
end $$;

-- ---------------------------------------------------------------- panel de la encargada
-- Resumen de un grupo de respuestas (solo totales).
create or replace function private.qs_summary(p_survey uuid, p_dim text, p_value text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'n', count(*),
    'mood_avg', round(avg(mood)::numeric, 2),
    'mood_dist', jsonb_build_array(count(*) filter (where mood = 1), count(*) filter (where mood = 2), count(*) filter (where mood = 3),
                                   count(*) filter (where mood = 4), count(*) filter (where mood = 5)),
    'gad_n', count(gad_score),
    'gad_high', count(*) filter (where gad_score >= 10),
    'gad_bands', jsonb_build_array(count(*) filter (where gad_score between 0 and 4), count(*) filter (where gad_score between 5 and 9),
                                   count(*) filter (where gad_score between 10 and 14), count(*) filter (where gad_score >= 15)),
    'symptoms', (select jsonb_agg(c order by q) from (
                   select q, count(*) filter (where r2.gad[q] >= 2) as c
                   from generate_series(1, 7) q
                   cross join public.quick_responses r2
                   where r2.survey_id = p_survey and r2.gad is not null
                     and (p_dim is null or (case p_dim when 'curso' then r2.course when 'grado' then private.qs_grade(r2.course)
                                                       when 'sexo' then r2.sex when 'edad' then r2.age::text end) is not distinct from p_value)
                   group by q) t),
    'opinion_n', count(weekly),
    'weekly', jsonb_build_object('si', count(*) filter (where weekly = 'si'), 'tal_vez', count(*) filter (where weekly = 'tal_vez'), 'no', count(*) filter (where weekly = 'no')),
    'chat', jsonb_build_object('si', count(*) filter (where chat = 'si'), 'tal_vez', count(*) filter (where chat = 'tal_vez'), 'no', count(*) filter (where chat = 'no')),
    'worries', jsonb_build_object(
      'examenes', count(*) filter (where 'examenes' = any (worries)), 'tareas', count(*) filter (where 'tareas' = any (worries)),
      'companeros', count(*) filter (where 'companeros' = any (worries)), 'casa', count(*) filter (where 'casa' = any (worries)),
      'futuro', count(*) filter (where 'futuro' = any (worries)), 'otro', count(*) filter (where 'otro' = any (worries))))
  from public.quick_responses r
  where r.survey_id = p_survey
    and (p_dim is null or (case p_dim when 'curso' then r.course when 'grado' then private.qs_grade(r.course)
                                      when 'sexo' then r.sex when 'edad' then r.age::text end) is not distinct from p_value)
$$;

-- Mientras la encuesta está abierta solo se ven conteos por curso.
-- Los resultados aparecen al cerrarla, y cada grupo solo si llega al mínimo,
-- para que nadie pueda deducir una respuesta comparando antes y después.
create or replace function public.qs_admin(p_code text, p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s public.quick_surveys; k integer; total integer; segs jsonb := '{}'::jsonb; dim text;
  vs text[]; ns integer[]; hide text[]; hidden_sum integer; i integer; arr jsonb;
begin
  s := private.qs_auth(p_code, p_token);
  k := s.min_k;
  select count(*) into total from public.quick_responses where survey_id = s.id;
  if not s.is_open and total >= k then
    foreach dim in array array['curso', 'grado', 'sexo', 'edad'] loop
      -- Grupos de la dimensión, de menor a mayor ('~' marca "sin dato").
      select array_agg(v order by n, v), array_agg(n order by n, v) into vs, ns
      from (select coalesce(case dim when 'curso' then course when 'grado' then private.qs_grade(course)
                                     when 'sexo' then sex when 'edad' then age::text end, '~') as v, count(*)::integer as n
            from public.quick_responses where survey_id = s.id group by 1) g;
      -- Supresión primaria: grupos bajo el mínimo.
      hide := '{}'; hidden_sum := 0; i := 1;
      while i <= coalesce(array_length(vs, 1), 0) and ns[i] < k loop
        hide := hide || vs[i]; hidden_sum := hidden_sum + ns[i]; i := i + 1;
      end loop;
      -- Supresión secundaria: si lo oculto suma menos del mínimo, se oculta también el grupo
      -- visible más pequeño, para que nada se pueda calcular restando del total.
      while hidden_sum > 0 and hidden_sum < k and i <= array_length(vs, 1) loop
        hide := hide || vs[i]; hidden_sum := hidden_sum + ns[i]; i := i + 1;
      end loop;
      arr := '[]'::jsonb;
      for i in 1 .. coalesce(array_length(vs, 1), 0) loop
        arr := arr || jsonb_build_array(case
          when vs[i] = any (hide) then jsonb_build_object('label', nullif(vs[i], '~'), 'n', ns[i], 'shown', false)
          else private.qs_summary(s.id, dim, nullif(vs[i], '~')) || jsonb_build_object('label', nullif(vs[i], '~'), 'shown', true) end);
      end loop;
      segs := segs || jsonb_build_object(dim, arr);
    end loop;
  end if;
  return jsonb_build_object(
    'code', s.code, 'title', s.title, 'institution', s.institution, 'intro', s.intro, 'courses', to_jsonb(s.courses),
    'ask_profile', s.ask_profile, 'ask_mood', s.ask_mood, 'mood_prompt', s.mood_prompt, 'ask_gad', s.ask_gad, 'ask_opinion', s.ask_opinion,
    'is_open', s.is_open, 'min_k', s.min_k, 'max_responses', s.max_responses,
    'total', total,
    'live', coalesce((
      select jsonb_agg(jsonb_build_object('course', c.course, 'n', c.n, 'last_at', c.last_at) order by c.last_at desc)
      from (select course, count(*) as n, max(created_at) as last_at from public.quick_responses where survey_id = s.id group by course) c), '[]'::jsonb),
    'overall', case when not s.is_open and total >= k then private.qs_summary(s.id, null, null) end,
    'segments', case when not s.is_open and total >= k then segs end
  );
end $$;

create or replace function public.qs_admin_save(p_code text, p_token text, p_cfg jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.quick_surveys; v_courses text[];
begin
  s := private.qs_auth(p_code, p_token);
  if p_cfg is null or jsonb_typeof(p_cfg) <> 'object' then raise exception 'datos_invalidos'; end if;
  if p_cfg ? 'courses' then
    if jsonb_typeof(p_cfg -> 'courses') <> 'array' or jsonb_array_length(p_cfg -> 'courses') > 60 then raise exception 'datos_invalidos'; end if;
    select coalesce(array_agg(distinct left(trim(c), 30)), '{}') into v_courses
    from jsonb_array_elements_text(p_cfg -> 'courses') c where trim(c) <> '';
  end if;
  update public.quick_surveys set
    title       = coalesce(nullif(left(trim(p_cfg ->> 'title'), 80), ''), title),
    institution = case when p_cfg ? 'institution' then left(trim(coalesce(p_cfg ->> 'institution', '')), 120) else institution end,
    intro       = case when p_cfg ? 'intro' then nullif(left(trim(p_cfg ->> 'intro'), 300), '') else intro end,
    courses     = coalesce(v_courses, courses),
    ask_profile = coalesce((p_cfg ->> 'ask_profile')::boolean, ask_profile),
    ask_mood    = coalesce((p_cfg ->> 'ask_mood')::boolean, ask_mood),
    mood_prompt = case when p_cfg ? 'mood_prompt' then nullif(left(trim(p_cfg ->> 'mood_prompt'), 120), '') else mood_prompt end,
    ask_gad     = coalesce((p_cfg ->> 'ask_gad')::boolean, ask_gad),
    ask_opinion = coalesce((p_cfg ->> 'ask_opinion')::boolean, ask_opinion),
    is_open     = coalesce((p_cfg ->> 'is_open')::boolean, is_open),
    min_k       = case when p_cfg ? 'min_k' then least(greatest((p_cfg ->> 'min_k')::integer, 3), 15) else min_k end,
    updated_at  = now()
  where id = s.id;
  if not (select ask_mood or ask_gad or ask_opinion from public.quick_surveys where id = s.id) then
    raise exception 'sin_preguntas';
  end if;
  if (select is_open and cardinality(courses) = 0 from public.quick_surveys where id = s.id) then
    raise exception 'sin_cursos';
  end if;
  return jsonb_build_object('ok', true);
exception when invalid_text_representation then raise exception 'datos_invalidos';
end $$;

create or replace function public.qs_admin_clear(p_code text, p_token text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.quick_surveys; n integer;
begin
  s := private.qs_auth(p_code, p_token);
  delete from public.quick_responses where survey_id = s.id;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;

-- ---------------------------------------------------------------- privilegios
revoke all on public.quick_surveys, public.quick_responses from public;
revoke all on function private.qs_create(text, text, text[]), private.qs_auth(text, text), private.qs_grade(text),
  private.qs_summary(uuid, text, text) from public;
revoke all on function public.qs_public(text), public.qs_submit(text, text, text, integer, integer, integer[], text, text, text[]),
  public.qs_admin(text, text), public.qs_admin_save(text, text, jsonb), public.qs_admin_clear(text, text) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.quick_surveys, public.quick_responses from %I', r);
      execute format('revoke all on function private.qs_create(text, text, text[]), private.qs_auth(text, text), private.qs_grade(text), '
                     'private.qs_summary(uuid, text, text) from %I', r);
      execute format('grant execute on function public.qs_public(text), public.qs_submit(text, text, text, integer, integer, integer[], text, text, text[]), '
                     'public.qs_admin(text, text), public.qs_admin_save(text, text, jsonb), public.qs_admin_clear(text, text) to %I', r);
    end if;
  end loop;
end $$;
