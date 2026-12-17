-- Relance automatique (J+3) du contrat de formation non signé. Non envoyée si le contrat est signé entre-temps (côté serveur).
insert into crm.email_templates (id, name, category, subject, body, variables, replaces_n8n) values
  ('tpl_convention_relance', 'Relance — contrat non signé (J+3)', 'candidature',
   'Votre contrat de formation — {{session}}',
   E'Bonjour {{prenom}},\n\nNous vous avons adressé il y a quelques jours votre contrat de formation pour la session {{session}}, et nous n''avons pas encore reçu votre exemplaire signé.\n\nConsulter mon contrat : {{lien_document}}\n\nUne fois enregistré en PDF ou imprimé, daté et signé avec la mention manuscrite « Lu et approuvé », il suffit de nous le renvoyer en répondant à cet email (scan ou photo lisible).\n\nUne question avant de signer ? Répondez simplement à cet email.\n\nBien cordialement,\nL''équipe StartupWeek',
   array['prenom', 'session']::text[], null)
on conflict (id) do nothing;
