-- Demandes converties : une demande qui a créé sa candidature, son affaire ou sa réclamation
-- n'attend plus d'action dans la boîte « Demandes » ; le suivi se fait sur l'objet créé.
-- L'intake (src/lib/server/intake.ts) applique désormais cette règle à l'arrivée ; cette
-- migration rattrape les demandes déjà reçues. Données seulement, aucun changement de schéma.

-- 1. Tâches automatiques encore ouvertes : rattachées à la candidature / l'affaire / la réclamation.
update crm.tasks t
set related = jsonb_build_object(
      'entity', case when s.application_id is not null then 'applications'
                     when s.deal_id is not null then 'deals'
                     else 'complaints' end,
      'id', coalesce(s.application_id, s.deal_id, s.complaint_id))
from crm.submissions s
where t.related->>'entity' = 'submissions'
  and t.related->>'id' = s.id
  and t.automated
  and t.done_at is null
  and s.status in ('nouvelle', 'en_cours', 'qualifiee')
  and coalesce(s.application_id, s.deal_id, s.complaint_id) is not null;

-- 2. Demandes ouvertes déjà rattachées à un objet métier : « Convertie ».
update crm.submissions
set status = 'convertie'
where status in ('nouvelle', 'en_cours', 'qualifiee')
  and coalesce(application_id, deal_id, complaint_id) is not null;
