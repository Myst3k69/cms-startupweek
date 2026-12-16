-- Statut de candidature « no_show » : le candidat ne s'est pas présenté à l'entretien (visio).
-- Aucun email automatique ; la candidature sort du pipeline sans décision et le contact reste joignable
-- (relance, nouveau créneau). Une nouvelle réservation d'agenda la repasse en « entretien ».
-- Migration additive : l'ancien code reste compatible (il n'écrit simplement jamais ce statut).

-- 1) Contrainte de statut élargie.
alter table crm.applications drop constraint applications_status_check;
alter table crm.applications add constraint applications_status_check
  check (status in ('nouvelle', 'qualifiee', 'entretien', 'acceptee', 'inscrite', 'liste_attente', 'en_veille', 'no_show', 'refusee', 'hors_cible', 'desistee'));

-- 2) Vue de remplissage : une candidature « no-show » n'est plus comptée comme candidature active.
--    Définition reprise à l'identique de 20261215105414 ; seule la liste des sorties change.
create or replace view crm.v_session_fill
with (security_invoker = true)
as
select
  s.id,
  s.code,
  s.name,
  s.kind,
  s.status,
  s.start_at,
  s.end_at,
  s.capacity,
  s.min_capacity,
  s.price_cents,
  coalesce(a.applications, 0)                                   as applications,
  coalesce(a.accepted, 0)                                       as accepted,
  coalesce(a.registered, 0)                                     as registered,
  coalesce(a.waitlist, 0)                                       as waitlist,
  greatest(s.capacity - coalesce(a.registered, 0), 0)           as places_remaining,
  case when s.capacity > 0
       then round(100.0 * coalesce(a.registered, 0) / s.capacity, 1)
       else 0 end                                               as fill_rate,
  coalesce(a.registered, 0) >= s.min_capacity                   as min_reached,
  coalesce(a.expected_cents, 0)                                 as expected_cents,
  coalesce(i.invoiced_cents, 0)                                 as revenue_cents,
  coalesce(i.paid_cents, 0)                                     as paid_cents,
  s.budget_cents
from crm.sessions s
left join lateral (
  select
    count(*) filter (where ap.status not in ('refusee', 'hors_cible', 'desistee', 'en_veille', 'no_show')) as applications,
    count(*) filter (where ap.status in ('acceptee', 'inscrite'))                 as accepted,
    count(*) filter (where ap.status = 'inscrite')                                as registered,
    count(*) filter (where ap.status = 'liste_attente')                           as waitlist,
    sum(ap.amount_due_cents) filter (where ap.status in ('acceptee', 'inscrite')) as expected_cents
  from crm.applications ap
  where ap.event_id = s.id
) as a on true
left join lateral (
  select
    sum(case when inv.kind = 'avoir' then -abs(crm.lines_total_cents(inv.lines)) else crm.lines_total_cents(inv.lines) end) as invoiced_cents,
    sum(inv.paid_cents) as paid_cents
  from crm.invoices inv
  left join crm.applications ap on ap.id = inv.application_id
  where coalesce(inv.event_id, ap.event_id) = s.id
    and inv.status not in ('brouillon', 'annulee')
) as i on true;
