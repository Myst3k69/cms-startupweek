-- Documents des opportunités (proposition commerciale, cahier des charges, bon pour accord…).
--
-- • crm.deals.documents : liste jsonb des fichiers joints (DealDocument dans src/lib/domain/types.ts).
-- • Bucket Storage « affaires » PRIVÉ : contrairement au bucket « ressources » (public), un document
--   commercial contient des données client ; il n'est lisible qu'avec un lien signé de courte durée,
--   délivré aux membres ayant accès à la section « pipeline ».
-- • Policies storage.objects calquées sur la section « pipeline » (lecture / écriture).

-- 1. Colonne
alter table crm.deals add column if not exists documents jsonb not null default '[]'::jsonb;

-- 2. Bucket privé
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'affaires', 'affaires', false, 20971520,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/png',
    'image/jpeg',
    'text/plain',
    'application/zip'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 3. Policies (bucket « affaires » uniquement)
drop policy if exists crm_affaires_select on storage.objects;
create policy crm_affaires_select on storage.objects for select to authenticated
  using (bucket_id = 'affaires' and (select crm.has_access('pipeline', 'read')));

drop policy if exists crm_affaires_insert on storage.objects;
create policy crm_affaires_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'affaires' and (select crm.has_access('pipeline', 'write')));

drop policy if exists crm_affaires_delete on storage.objects;
create policy crm_affaires_delete on storage.objects for delete to authenticated
  using (bucket_id = 'affaires' and (select crm.has_access('pipeline', 'write')));
