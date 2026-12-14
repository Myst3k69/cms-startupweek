-- Accusé de candidature : on ne promet plus d'« examen de dossier » ni d'étapes détaillées.
-- Les candidats ne remplissent aucun dossier avant la visio : le message se limite à l'accusé
-- de réception et au rappel de la session demandée.
--
-- La mise à jour ne touche que le texte d'origine : un modèle déjà modifié dans Emails → Modèles
-- est laissé tel quel.
update crm.email_templates
   set body = 'Bonjour {{prenom}},

Merci pour votre candidature ! Nous l''avons bien reçue.

Session demandée : {{session}}
Dates : {{dates_session}}
Lieu : {{lieu}}

En attendant, découvrez notre programme et les témoignages de nos anciens participants : https://www.startupweek.tech

Une question ? Répondez simplement à cet email.

Bien cordialement,
L''équipe StartupWeek',
       updated_at = now()
 where id = 'tpl_ack_candidature'
   and body like '%Examen de votre dossier (2 à 3 jours ouvrés)%';
