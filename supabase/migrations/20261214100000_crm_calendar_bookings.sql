-- Réservations d'entretien venues de l'agenda Google « Startup Week » (créneaux pris via Fillout).
--
-- Un workflow n8n surveille l'agenda et appelle POST /api/bookings/calendar : la route passe la
-- candidature en « entretien » et met en file l'email de préparation (Digital Starter Kit + lien visio).
-- Cette table sert d'idempotence : un événement d'agenda n'est traité qu'une fois, un déplacement
-- ou une annulation met à jour la ligne existante sans renvoyer d'email.

create table if not exists crm.calendar_bookings (
  event_id       text primary key,                                   -- identifiant de l'événement Google Agenda
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  email          text not null,                                      -- email de l'invité (normalisé en minuscules)
  starts_at      timestamptz not null,
  ends_at        timestamptz,
  status         text not null default 'confirme' check (status in ('confirme', 'annule')),
  meet_url       text,
  contact_id     text references crm.contacts (id) on delete set null,
  application_id text references crm.applications (id) on delete set null,
  email_id       text references crm.email_messages (id) on delete set null,
  matched        boolean not null default false                      -- candidature retrouvée pour cet email
);
create index if not exists calendar_bookings_email_idx on crm.calendar_bookings (email);
create index if not exists calendar_bookings_contact_idx on crm.calendar_bookings (contact_id);

-- Table interne : accessible uniquement par la route serveur (service_role, qui contourne la RLS).
alter table crm.calendar_bookings enable row level security;

-- Modèle de l'email de préparation (modifiable ensuite dans Emails → Modèles).
-- Tous les champs entre accolades sont remplis par la route avant la mise en file.
insert into crm.email_templates (id, name, category, subject, body, variables, replaces_n8n) values
  ('tpl_booking_preparation', 'Entretien réservé — préparation', 'candidature',
   'Votre échange StartupWeek du {{date_rdv}} à {{heure_rdv}}',
   'Bonjour {{prenom}},

Votre échange de 30 minutes avec Aurélien est bien réservé : {{date_rdv}} à {{heure_rdv}} (heure de Paris).

Lien de la visio : {{lien_visio}}

Pour que ce temps nous serve au maximum, parcourez avant l''échange notre Digital Starter Kit : les bases du MVP, du produit digital et de l''IA, pour arriver avec les bonnes questions.

Accéder au kit : {{lien_kit}}

Si le créneau ne vous convient plus, répondez simplement à cet email.

À très bientôt,
L''équipe StartupWeek',
   array['prenom', 'date_rdv', 'heure_rdv', 'lien_visio', 'lien_kit']::text[], null)
on conflict (id) do nothing;
