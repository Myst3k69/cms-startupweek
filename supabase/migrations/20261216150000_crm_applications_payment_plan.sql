-- Échéancier négocié par candidature (dérogation aux CGV : 30 % à l'inscription, solde à J-30).
-- deposit_percent : part du 1er règlement (10-100 %), le solde est le reste ; deposit_due_at / balance_due_at :
-- échéances des deux factures. NULL = règles par défaut des CGV (réglages de facturation).
-- Migration additive : l'ancien code ignore simplement ces colonnes.

alter table crm.applications
  add column if not exists deposit_percent smallint check (deposit_percent between 10 and 100),
  add column if not exists deposit_due_at  timestamptz,
  add column if not exists balance_due_at  timestamptz;

comment on column crm.applications.deposit_percent is 'Part du 1er règlement en % (10-100) ; NULL = acompte des CGV.';
comment on column crm.applications.deposit_due_at is 'Échéance du 1er règlement ; NULL = 7 jours après l''acceptation.';
comment on column crm.applications.balance_due_at is 'Échéance du solde ; NULL = J-30 avant le début de la session.';
