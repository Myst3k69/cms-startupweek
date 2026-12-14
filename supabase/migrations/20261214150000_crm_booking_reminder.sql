-- Rappel de visio : un second email court, envoyé 2 h avant l'échange réservé via l'agenda.
--
-- La route POST /api/bookings/calendar met le rappel en file à la réservation, avec `scheduled_at`
-- = début du rendez-vous − 2 h (le planificateur crm.run_scheduler() l'envoie à l'échéance).
-- Un déplacement le reprogramme, une annulation le repasse en « brouillon ».
-- `reminder_email_id` garde le lien entre la réservation et ce rappel.

alter table crm.calendar_bookings
  add column if not exists reminder_email_id text references crm.email_messages (id) on delete set null;

-- Modèle du rappel (modifiable ensuite dans Emails → Modèles). Champs remplis par la route.
insert into crm.email_templates (id, name, category, subject, body, variables, replaces_n8n) values
  ('tpl_booking_reminder', 'Entretien — rappel avant la visio', 'candidature',
   'Rappel : votre échange StartupWeek à {{heure_rdv}}',
   'Bonjour {{prenom}},

Petit rappel : votre échange de 30 minutes avec Aurélien a lieu aujourd''hui à {{heure_rdv}} (heure de Paris).

Rejoindre la visio : {{lien_visio}}

Si vous ne pouvez plus venir, répondez simplement à cet email.

À tout à l''heure,
L''équipe StartupWeek',
   array['prenom', 'heure_rdv', 'lien_visio']::text[], null)
on conflict (id) do nothing;
