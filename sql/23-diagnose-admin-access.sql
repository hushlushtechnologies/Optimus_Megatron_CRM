/*
|--------------------------------------------------------------------------
| DIAGNOSING "This account isn't set up for the admin area"
|--------------------------------------------------------------------------
|
| Run this in the Supabase SQL editor, against the SAME project your
| .env.local points at. Everything in sections 1 to 6 is READ-ONLY. The fixes
| in section 7 are commented out; read the diagnosis first, then uncomment the
| one that matches.
|
| WHAT THE MESSAGE MEANS
|
| The admin gate refuses access in one of several states, and that message is
| the `no-profile` one. Before 30 November it had two very different causes
| wearing the same words:
|
|   (a) there is genuinely no `profiles` row for the signed-in auth user, or
|   (b) the `profiles` read FAILED, and a failed read arrived at the gate as
|       "no row" — indistinguishable from (a)
|
| Case (b) is why a Super Admin with a perfectly good staff record was told to
| go and get themselves invited. The gate now reports those separately, so
| after this build you will see "We couldn't check your access just now" for
| (b) and the original message only for (a).
|
| THE FASTEST DISCRIMINATOR IS YOUR DEV TERMINAL
|
| Look at the terminal running `npm run dev`, reload /admin, and search for:
|
|     currentStaffGate failed: <reason>
|
|   present  -> case (b). The <reason> names the real problem. Section 5.
|   absent   -> case (a). There is no matching row. Sections 2 to 4.
*/

-- =========================================================
-- 0. FIRST, THE CHEAPEST EXPLANATION — CHECK THIS BEFORE ANY SQL
-- =========================================================
--
-- Open .env.local and compare NEXT_PUBLIC_SUPABASE_URL against the project
-- you are running this query in. If localhost points at a different Supabase
-- project from the one where you are a Super Admin, everything below will
-- look correct and the application will still refuse you, because it is
-- asking a different database.
--
-- This is the single most common cause of exactly this symptom on localhost,
-- and it costs nothing to rule out.

select current_database() as database,
       current_setting('request.jwt.claims', true) as jwt_claims_if_any;

-- =========================================================
-- 1. DOES THE AUTH USER EXIST, AND WHAT IS ITS ID?
-- =========================================================

select id          as auth_user_id,
       email,
       created_at,
       last_sign_in_at,
       email_confirmed_at,
       banned_until
from auth.users
where lower(email) = lower('hushlushonline@gmail.com');

-- Note the auth_user_id. Every check below turns on whether `profiles.id`
-- equals it. They are the same column by design: a staff record IS the auth
-- user, keyed on the same uuid.

-- =========================================================
-- 2. IS THERE A PROFILES ROW WITH THAT EXACT ID?
-- =========================================================

select p.id,
       p.full_name,
       p.role_id,
       r.name                     as role_name,
       r.rank                     as role_rank,
       r.protected                as role_protected,
       to_jsonb(p) ->> 'status'   as staff_status   -- jsonb so this works whether or not sql/16 ran
from public.profiles p
left join public.roles r on r.id = p.role_id
where p.id = (select id from auth.users where lower(email) = lower('hushlushonline@gmail.com'));

-- NO ROWS HERE is case (a): the gate is telling the truth. Fix 7a.
--
-- A ROW with role_name null means the role is missing or deleted — that shows
-- as "Your account doesn't have a role yet", not the message you saw.
--
-- A ROW with staff_status 'invited', 'suspended' or 'deactivated' has its own
-- message too. If you saw the no-profile wording, the row is absent or the
-- read failed.

-- =========================================================
-- 3. IS THERE A PROFILES ROW UNDER A DIFFERENT ID? (the mismatch case)
-- =========================================================
--
-- This is the second most common cause: the staff record was created with a
-- freshly generated uuid instead of the auth user's id, so both records exist
-- and nothing joins them.

select p.id            as profiles_id,
       p.full_name,
       r.name          as role_name,
       u.id            as auth_user_id,
       (p.id = u.id)   as ids_match
from public.profiles p
left join public.roles r on r.id = p.role_id
left join auth.users u on lower(u.email) = lower('hushlushonline@gmail.com')
where p.full_name ilike '%hushlush%'
   or lower(coalesce(to_jsonb(p) ->> 'email', '')) = lower('hushlushonline@gmail.com');

-- If a row comes back with ids_match = false, that is the problem. Fix 7b.

-- =========================================================
-- 4. HOW MANY SUPER ADMINS ARE THERE, AND WHO?
-- =========================================================

select r.name                    as role_name,
       r.rank,
       r.protected,
       count(p.id)               as staff_holding_it
from public.roles r
left join public.profiles p on p.role_id = r.id
group by r.name, r.rank, r.protected
order by r.rank nulls last;

-- =========================================================
-- 5. IF THE READ FAILED — CASE (b) — IT IS ALMOST CERTAINLY RLS
-- =========================================================
--
-- The gate selects: profiles.id, full_name, role_id, status, roles(name)
-- So a policy on EITHER profiles OR roles can break it.

select c.relname                                        as table_name,
       c.relrowsecurity                                 as rls_enabled,
       c.relforcerowsecurity                            as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('profiles', 'roles', 'role_permission_grants', 'app_permissions');

select schemaname,
       tablename,
       policyname,
       cmd,
       roles,
       qual        as using_expression,
       with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('profiles', 'roles', 'role_permission_grants', 'app_permissions')
order by tablename, policyname;

/*
| READ THE using_expression COLUMN CAREFULLY.
|
| If any policy on `profiles` or `roles` depends on a permission key — for
| example `has_permission(auth.uid(), 'users.view')` — then it will refuse
| EVERYONE, including you, as long as nobody holds that key.
|
| That is a live possibility created by my own work, and I want to be straight
| about it: sql/18-sprint-11-staff-permission-keys.sql creates
| users.view / users.invite / users.manage / roles.manage, and I left the GRANT
| block COMMENTED OUT on purpose, waiting for your decision on who gets them.
| If sql/18 has been run and an RLS policy out in the database reads one of
| those keys, nobody holds it and the policy denies all. Section 6 tells you
| whether that is what happened. Fix 7c.
|
| The grants in sql/17 (inventory/customers/leads) were left ACTIVE precisely
| because they transcribed access people already had. sql/18's were not.
*/

-- =========================================================
-- 6. ARE THE SPRINT 11 PERMISSION KEYS PRESENT, AND DOES ANYBODY HOLD THEM?
-- =========================================================

select ap.key,
       ap.module,
       ap.is_critical,
       count(g.role_id) as roles_holding_it
from public.app_permissions ap
left join public.role_permission_grants g on g.permission = ap.key
where ap.key in ('users.view', 'users.invite', 'users.manage', 'roles.manage')
group by ap.key, ap.module, ap.is_critical
order by ap.key;

-- roles_holding_it = 0 across the board means sql/18 ran and its grant block
-- is still commented out. Harmless on its own — the application falls back to
-- the protected role — but NOT harmless if a database policy reads those keys.

-- Did sql/16 run at all?
select exists (
  select 1 from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name = 'status'
) as profiles_status_exists;

-- =========================================================
-- 7. FIXES — read the diagnosis above, then uncomment ONE
-- =========================================================

/*
| 7a. NO PROFILES ROW AT ALL (section 2 returned nothing)
|
| Creates the staff record against the auth user's own id, with the highest
| protected role. staff_code fills itself from sql/16's trigger and default.
*/

-- insert into public.profiles (id, full_name, role_id)
-- select u.id,
--        'Shahida K T',
--        (select id from public.roles
--          where protected = true
--          order by rank nulls last
--          limit 1)
-- from auth.users u
-- where lower(u.email) = lower('hushlushonline@gmail.com')
-- on conflict (id) do nothing;


/*
| 7b. THE ROW EXISTS UNDER THE WRONG ID (section 3 showed ids_match = false)
|
| Do NOT insert a second row. Point the existing record at the auth user, so
| its history, assignments and audit trail stay attached to it.
|
| Replace <PROFILES_ID> with the profiles_id section 3 printed. Run the select
| first and read it before running the update.
*/

-- select p.id as current_id, u.id as should_be
-- from public.profiles p
-- cross join auth.users u
-- where p.id = '<PROFILES_ID>'
--   and lower(u.email) = lower('hushlushonline@gmail.com');

-- update public.profiles p
-- set id = (select u.id from auth.users u where lower(u.email) = lower('hushlushonline@gmail.com'))
-- where p.id = '<PROFILES_ID>';
--
-- Careful: if other tables reference profiles.id without ON UPDATE CASCADE,
-- this update will be refused by a foreign key. If that happens, tell me the
-- constraint name from the error and I will write the migration properly
-- rather than guess at your schema — which, per the Phase 1 audit, I cannot
-- see.


/*
| 7c. AN RLS POLICY IS DENYING EVERYONE (section 5 showed a policy reading a
|     permission key, and section 6 showed nobody holds it)
|
| Grant the Sprint 11 staff keys to the protected role. This is the decision
| sql/18 has been waiting on since 27 November, and it is the safe answer:
| the protected role is the one that already governs the staff screens.
*/

-- insert into public.role_permission_grants (role_id, permission)
-- select r.id, k.key
-- from public.roles r
-- cross join (values ('users.view'), ('users.invite'), ('users.manage'), ('roles.manage')) as k(key)
-- where r.protected = true
-- on conflict do nothing;

-- Then re-run section 6 and confirm roles_holding_it is no longer 0.


/*
| WHAT I WILL NOT DO
|
| I have not added a development bypass to the gate, and I would rather not.
| The Sprint 11 brief says "Suspending a staff member must block actual
| application access. Do not implement suspension as a decorative status
| badge." A switch that lets the gate through on localhost is the beginning of
| that badge, and it is the kind of thing that survives into production in a
| config file nobody re-reads.
|
| The fix for being locked out is a correct staff record, which is one of the
| three statements above.
*/

-- =========================================================
-- 8. AFTER THE FIX
-- =========================================================

select u.email,
       p.id is not null                        as has_staff_record,
       p.id = u.id                             as ids_match,
       r.name                                  as role_name,
       r.protected                             as role_protected,
       to_jsonb(p) ->> 'status'                as staff_status,
       case
         when p.id is null                          then 'FAIL: no staff record -> fix 7a'
         when r.id is null                          then 'FAIL: no role -> assign one'
         when coalesce(to_jsonb(p) ->> 'status', 'active') <> 'active'
                                                    then 'FAIL: status is not active'
         else 'OK: this account should reach /admin'
       end                                     as verdict
from auth.users u
left join public.profiles p on p.id = u.id
left join public.roles r on r.id = p.role_id
where lower(u.email) = lower('hushlushonline@gmail.com');
