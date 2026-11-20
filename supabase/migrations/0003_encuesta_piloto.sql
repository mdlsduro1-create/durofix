-- =====================================================================
-- PULSO 0003: encuesta piloto sin cuentas.
-- El estudiante entra con un enlace o QR, elige su curso y responde de
-- forma anónima. No se guarda nombre, correo, IP ni hora exacta.
-- El panel de resultados se abre con una clave larga que solo tiene el
-- equipo; en la base se guarda solo su huella SHA-256.
-- =====================================================================

create table if not exists public.surveys (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z0-9]{4,12}$'),
  title       text not null check (char_length(title) between 3 and 120),
  institution text not null check (char_length(institution) between 3 and 160),
  courses     text[] not null default '{}',
  is_open     boolean not null default true,
  key_hash    text not null,
  max_answers integer not null default 3000,
  created_at  timestamptz not null default now()
);
alter table public.surveys enable row level security;

create table if not exists public.survey_answers (
  id         bigint generated always as identity primary key,
  survey_id  uuid not null references public.surveys(id) on delete cascade,
  course     text not null,
  sex        text not null check (sex in ('mujer', 'hombre', 'otro', 'nd')),
  age        smallint check (age is null or age between 10 and 20),
  mood       smallint not null check (mood between 1 and 5),
  gad        smallint[] not null check (cardinality(gad) = 7 and gad <@ '{0,1,2,3}'::smallint[]),
  gad_score  smallint not null check (gad_score between 0 and 21),
  weekly     text not null check (weekly in ('si', 'talvez', 'no')),
  chat       text not null check (chat in ('si', 'talvez', 'no')),
  worries    text[] not null default '{}' check (worries <@ '{examenes,tareas,companeros,casa,futuro,otro}'::text[]),
  day        date not null default (now() at time zone 'America/La_Paz')::date
);
create index if not exists survey_answers_survey_idx on public.survey_answers (survey_id);
alter table public.survey_answers enable row level security;

-- ---------------------------------------------------------------- público (sin cuenta)
create or replace function public.survey_info(p_code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', s.title, 'institution', s.institution, 'courses', to_jsonb(s.courses), 'open', s.is_open)
  from public.surveys s where s.code = upper(trim(p_code))
$$;

create or replace function public.survey_submit(
  p_code text, p_course text, p_sex text, p_age integer, p_mood integer,
  p_gad integer[], p_weekly text, p_chat text, p_worries text[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.surveys; v_gad smallint[]; v_score integer := 0; x integer;
begin
  select * into s from public.surveys where code = upper(trim(p_code));
  if s.id is null then raise exception 'encuesta_no_encontrada'; end if;
  if not s.is_open then raise exception 'encuesta_cerrada'; end if;
  if not (p_course = any (s.courses)) then raise exception 'datos_invalidos'; end if;
  if p_gad is null or cardinality(p_gad) <> 7 then raise exception 'datos_invalidos'; end if;
  foreach x in array p_gad loop
    if x is null or x not between 0 and 3 then raise exception 'datos_invalidos'; end if;
    v_score := v_score + x;
  end loop;
  if (select count(*) from public.survey_answers where survey_id = s.id) >= s.max_answers then
    raise exception 'limite_respuestas';
  end if;
  v_gad := p_gad::smallint[];
  insert into public.survey_answers (survey_id, course, sex, age, mood, gad, gad_score, weekly, chat, worries)
  values (s.id, p_course, p_sex, p_age, p_mood, v_gad, v_score, p_weekly, p_chat,
          coalesce((select array_agg(distinct w) from unnest(coalesce(p_worries, '{}')) w), '{}'));
  return jsonb_build_object('ok', true, 'suggest_talk', v_score >= 10 or p_mood <= 2);
exception when check_violation then raise exception 'datos_invalidos';
end $$;

-- ---------------------------------------------------------------- panel (con clave)
create or replace function private.survey_by_key(p_code text, p_key text) returns public.surveys
language plpgsql stable security definer set search_path = '' as $$
declare s public.surveys;
begin
  select * into s from public.surveys
   where code = upper(trim(p_code))
     and key_hash = encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex');
  if s.id is null then raise exception 'clave_invalida'; end if;
  return s;
end $$;

create or replace function public.survey_results(p_code text, p_key text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.surveys;
begin
  s := private.survey_by_key(p_code, p_key);
  return jsonb_build_object(
    'title', s.title, 'institution', s.institution, 'courses', to_jsonb(s.courses), 'open', s.is_open, 'code', s.code,
    'answers', coalesce((select jsonb_agg(jsonb_build_object(
        'c', a.course, 's', a.sex, 'a', a.age, 'm', a.mood, 'g', a.gad, 'gs', a.gad_score,
        'w', a.weekly, 'ch', a.chat, 'p', a.worries, 'd', a.day) order by a.id)
      from public.survey_answers a where a.survey_id = s.id), '[]'::jsonb));
end $$;

create or replace function public.survey_admin(p_code text, p_key text, p_action text, p_courses text[] default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.surveys; v text[];
begin
  s := private.survey_by_key(p_code, p_key);
  if p_action = 'abrir' then update public.surveys set is_open = true where id = s.id;
  elsif p_action = 'cerrar' then update public.surveys set is_open = false where id = s.id;
  elsif p_action = 'cursos' then
    select array_agg(distinct left(trim(c), 30) order by left(trim(c), 30)) into v
      from unnest(coalesce(p_courses, '{}')) c where char_length(trim(c)) between 1 and 30;
    if v is null or cardinality(v) > 60 then raise exception 'datos_invalidos'; end if;
    update public.surveys set courses = v where id = s.id;
  else raise exception 'accion_invalida';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Creación: solo desde el editor SQL. Devuelve la clave una sola vez.
create or replace function private.create_survey(p_code text, p_title text, p_institution text, p_courses text[])
returns text language plpgsql volatile security definer set search_path = '' as $$
declare k text := encode(extensions.gen_random_bytes(18), 'hex');
begin
  insert into public.surveys (code, title, institution, courses, key_hash)
  values (upper(p_code), p_title, p_institution, p_courses, encode(extensions.digest(k, 'sha256'), 'hex'));
  return k;
end $$;

-- ---------------------------------------------------------------- privilegios
revoke all on public.surveys, public.survey_answers from public;
revoke all on function public.survey_info(text), public.survey_submit(text, text, text, integer, integer, integer[], text, text, text[]),
  public.survey_results(text, text), public.survey_admin(text, text, text, text[]),
  private.survey_by_key(text, text), private.create_survey(text, text, text, text[]) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.surveys, public.survey_answers from %I', r);
      execute format('grant execute on function public.survey_info(text), public.survey_submit(text, text, text, integer, integer, integer[], text, text, text[]), public.survey_results(text, text), public.survey_admin(text, text, text, text[]) to %I', r);
    end if;
  end loop;
end $$;
