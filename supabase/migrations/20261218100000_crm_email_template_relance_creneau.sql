-- Relance des candidats qui n'ont pas réservé leur échange en visio (créneau Fillout) : lien de réservation,
-- page /decouvrir et Digital Starter Kit. Catégorie « candidature » (message lié à la candidature, hors emails
-- marketing : pas de contrôle de consentement marketing). Mise en page à la charte :
-- src/lib/server/email-relance-layout.ts (structure : 7 paragraphes, 3 liens, à conserver si le texte est modifié).
insert into crm.email_templates (id, name, category, subject, body, variables, replaces_n8n) values
  ('tpl_relance_creneau', 'Relance — créneau visio non réservé', 'candidature',
   'Votre candidature StartupWeek : réservez votre échange en visio',
   E'Bonjour {{prenom}},\n\nVous avez candidaté à StartupWeek, mais je n''ai pas encore reçu votre réservation d''échange en visio. C''est l''étape qui me permet de comprendre votre projet et de vous dire franchement si le format est adapté.\n\nChoisissez un créneau qui vous convient :\nhttps://startupweek.fillout.com/t/i2N6oz67Kvus\n\nAvant l''échange, lisez ce court document sur ce que la semaine apporte, son coût et ses limites :\nhttps://www.startupweek.tech/decouvrir\n\nSi vous voulez d''abord comprendre les bases, le Digital Starter Kit est gratuit :\nhttps://www.startupweek.tech/digital-starter-kit\n\nSi StartupWeek ne vous convient plus, répondez simplement à cet email et je clôture votre dossier.\n\nCordialement,\nAurélien Chiren\nFondateur de StartupWeek',
   array['prenom']::text[], null)
on conflict (id) do nothing;
