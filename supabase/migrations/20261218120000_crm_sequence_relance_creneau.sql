-- Relance automatique des candidats qui n'ont pas réservé leur échange en visio (créneau Fillout) :
-- une relance à J+2 (48 h après la candidature, modèle `tpl_relance_creneau`) puis une seconde à J+7
-- (modèle `tpl_relance_creneau_j7`, plus courte et plus directe).
--
-- La séquence est inscrite à la création d'une candidature (src/lib/server/intake.ts, enrollSequence).
-- Avant chaque envoi, la file des emails vérifie que la candidature attend toujours un créneau
-- (statut « nouvelle » ou « qualifiée », aucune réservation confirmée dans l'agenda) : sinon l'email
-- n'est pas envoyé (src/lib/server/email-dispatch.ts).
--
-- Déclencheur : `candidature_incomplete` (candidature sans créneau réservé), déjà autorisé par la
-- contrainte de crm.sequences. Mise en page des deux modèles : src/lib/server/email-relance-layout.ts
-- (structure : 7 paragraphes, 3 liens, à conserver si le texte est modifié).

insert into crm.email_templates (id, name, category, subject, body, variables, replaces_n8n) values
  ('tpl_relance_creneau_j7', 'Relance J+7 — créneau visio non réservé', 'candidature',
   'Dernier rappel : réservez votre échange de 30 minutes en visio',
   E'Bonjour {{prenom}},\n\nJe reviens vers vous une dernière fois : votre candidature à StartupWeek est toujours en attente, faute d''échange en visio. Il dure 30 minutes et sert à voir ensemble si le format est adapté à votre projet, sans engagement.\n\nChoisissez le créneau qui vous arrange :\nhttps://startupweek.fillout.com/t/i2N6oz67Kvus\n\nAvant l''échange, ce court document dit ce que la semaine apporte, son coût et ses limites :\nhttps://www.startupweek.tech/decouvrir\n\nPas encore prêt ? Le Digital Starter Kit est gratuit et pose les bases :\nhttps://www.startupweek.tech/digital-starter-kit\n\nSi StartupWeek ne vous convient plus, répondez simplement « non merci » et je clôture votre dossier.\n\nCordialement,\nAurélien Chiren\nFondateur de StartupWeek',
   array['prenom']::text[], null)
on conflict (id) do nothing;

insert into crm.sequences (id, name, description, trigger, active, steps) values
  ('seq_relance_creneau', 'Relance créneau visio non réservé',
   'Relance à J+2 puis J+7 après la candidature tant qu''aucun créneau d''échange n''est réservé. Arrêt automatique dès qu''un créneau est pris ou que la candidature change de statut.',
   'candidature_incomplete', true,
   '[
     {"id": "seq_relance_creneau_s1", "label": "Relance créneau à J+2", "channel": "email", "delayDays": 2, "templateId": "tpl_relance_creneau"},
     {"id": "seq_relance_creneau_s2", "label": "Relance créneau à J+7", "channel": "email", "delayDays": 7, "templateId": "tpl_relance_creneau_j7"}
   ]'::jsonb)
on conflict (id) do nothing;
