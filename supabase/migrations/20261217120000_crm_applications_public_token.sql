-- Lien personnel vers la convention / le contrat de formation (/documents/<jeton>), envoyé par email
-- avec {{lien_document}} : même mécanisme que les factures et devis (crm.random_token()).
alter table crm.applications add column if not exists public_token text;
update crm.applications set public_token = crm.random_token() where public_token is null;
alter table crm.applications alter column public_token set default crm.random_token(), alter column public_token set not null;
create unique index if not exists applications_public_token_key on crm.applications (public_token);

-- Dernier envoi de la convention par email (envoi manuel depuis la candidature).
alter table crm.applications add column if not exists agreement_sent_at timestamptz;
