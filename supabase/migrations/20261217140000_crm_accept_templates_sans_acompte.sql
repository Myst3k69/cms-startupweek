-- Les emails d'acceptation ne demandent plus d'acompte : le règlement n'est exigible qu'après la signature du
-- contrat et l'expiration du délai de rétractation (la facture d'acompte se crée désormais à la main).
update crm.email_templates set
  body = E'Bonjour {{prenom}},\n\nExcellente nouvelle : votre candidature pour la session {{session}} ({{code_session}}) est acceptée. Félicitations !\n\nDates : du {{date_debut}} au {{date_fin}}\nLieu : {{lieu}}\n\nProchaine étape : vous allez recevoir votre contrat de formation, à lire et à signer pour confirmer votre inscription. Aucun paiement n''est demandé à ce stade.\n\nLe règlement se fera selon les modalités prévues au contrat. Les informations pratiques (adresse exacte, horaires, matériel) vous seront envoyées avec votre convocation.\n\nBienvenue dans l''aventure,\nL''équipe StartupWeek',
  variables = array['session', 'prenom', 'code_session', 'date_debut', 'date_fin', 'lieu']::text[],
  updated_at = now()
where id = 'tpl_accept_presentiel';

update crm.email_templates set
  body = E'Bonjour {{prenom}},\n\nExcellente nouvelle : votre candidature pour la session en ligne {{session}} ({{code_session}}) est acceptée. Félicitations !\n\nDates : du {{date_debut}} au {{date_fin}}\nFormat : en ligne (distanciel)\n\nProchaine étape : vous allez recevoir votre contrat de formation, à lire et à signer pour confirmer votre inscription. Aucun paiement n''est demandé à ce stade.\n\nLe règlement se fera selon les modalités prévues au contrat. Toutes les informations pour préparer votre session vous seront envoyées avec votre convocation.\n\nBienvenue dans l''aventure,\nL''équipe StartupWeek',
  variables = array['session', 'prenom', 'code_session', 'date_debut', 'date_fin']::text[],
  updated_at = now()
where id = 'tpl_accept_distanciel';
