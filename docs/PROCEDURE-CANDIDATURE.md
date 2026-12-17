# Procédure : de la candidature à l'inscription (StartupWeek)

Parcours d'une candidature dans le CRM (`/candidatures`), à jour au 17/12/2026. Il s'applique à un stagiaire qui finance lui-même sa formation (contrat de formation « particulier »). Les points juridiques sont indiqués à titre d'information et sont à faire valider par un conseil.

## Vue d'ensemble

| # | Étape | Où cliquer | Ce qui se passe |
|---|-------|------------|-----------------|
| 1 | Qualifier | Bouton « Qualifier » | Statut « Qualifiée » |
| 2 | Entretien | « Planifier l'entretien » (ou réservation Fillout) | Statut « Entretien » + tâche « Préparer l'entretien » |
| 3 | Accepter | Bouton « Accepter » (en haut de la fiche) | Statut « Acceptée » + **email d'acceptation sans paiement** |
| 4 | Envoyer le contrat | Checklist Qualiopi → « Convention / contrat envoyé » | Email avec le lien personnel vers le contrat |
| 5 | Signature | Retour du contrat signé par email → « Convention / contrat signé » | Contrat marqué signé |
| 6 | Facture d'acompte | Tâche J+11, puis carte « Paiement » → « Facture et demande d'acompte » | Facture + email de demande de règlement (virement ou Stripe) |
| 7 | Inscrite | Automatique à l'acompte payé, ou « Marquer inscrite (payée) » | Statut « Inscrite », facture de solde, accès Academy, tâche « Envoyer la convocation » |
| 8 | Convocation | Checklist → « Convocation envoyée » | Email de convocation, au plus tard à J-7 |
| 9 | Après la session | Checklist → « Certificat de réalisation » | Certificat délivré |

## Détail

### 3. Accepter
- Aucun paiement n'est demandé et **aucune facture n'est créée** à ce stade.
- L'email envoyé (modèles « Acceptation — présentiel / distanciel », modifiables dans *Emails → Modèles*) annonce la prochaine étape : la réception du contrat à lire et à signer.
- Le bouton n'a pas de fenêtre de confirmation : le mail part tout de suite. Vérifier l'adresse du contact avant de cliquer.

### 4. Envoyer le contrat
- L'interrupteur « Convention / contrat envoyé » n'est actif qu'aux statuts « Acceptée » et « Inscrite ». Il demande une confirmation, affiche l'adresse du destinataire, puis envoie l'email.
- **Relance automatique à J+3** : si le contrat n'est pas signé 3 jours après l'envoi, un email de relance part tout seul (modèle « Relance — contrat non signé (J+3) »). Il n'est pas envoyé si le contrat est marqué signé entre-temps. Un renvoi du contrat remplace la relance programmée.
- L'email, à la charte StartupWeek, contient un bouton « Consulter mon contrat » vers un **lien court personnel** `https://cms-startupweek.vercel.app/c/<16 caractères>` (l'ancien lien long `/documents/<jeton>` fonctionne aussi). La page est publique mais non listée et n'existe qu'une fois le contrat envoyé.
- Le stagiaire imprime ou enregistre en PDF (bouton « Imprimer / PDF »), indique son adresse, date, signe avec « Lu et approuvé » et renvoie le document en répondant à l'email (scan ou photo).
- « Renvoyer par email » renvoie le même lien. Décocher l'interrupteur marque la convention comme non envoyée (aucun email).
- « Aperçu » ouvre le contrat tel qu'il sera vu, avec les informations de la candidature.

### 5. Signature
- À réception du contrat signé : cocher « Convention / contrat signé », ou utiliser « Marquer comme signée » sur la page de la convention. **Pour un stagiaire qui finance lui-même, une tâche « Demande d'acompte » est créée automatiquement à J+11** (fin du délai de rétractation de 10 jours + 1 jour de marge). Décocher la signature retire la tâche. La date « Fait à Paris, le … » du contrat est la date de signature, renseignée à ce moment-là.
- Ordre recommandé : le stagiaire signe d'abord, puis Aurélien signe et date son exemplaire.

### 6. Facture d'acompte
- Elle n'est plus créée automatiquement au passage en « Acceptée ». À J+11, la tâche « Demande d'acompte » le rappelle. Depuis la carte « Paiement » (statut « Acceptée » ou « Inscrite »), le bouton **« Facture et demande d'acompte »** crée la facture et envoie l'email en une action (« Facture seule » la crée sans envoi). Une fenêtre avertit si le délai de rétractation n'est pas écoulé ou si le contrat n'est pas marqué signé.
- À créer une fois le contrat signé et le délai de rétractation écoulé. Pour un particulier, le Code du travail (art. L.6353-5 et L.6353-6) prévoit un délai de rétractation de 10 jours, aucun paiement avant son expiration, puis un premier règlement limité à 30 %. À faire valider par un conseil.
- Le renoncement au délai de rétractation n'est pas géré dans le CRM (à décider séparément).

### 7. Inscrite
- Passe automatiquement quand la facture d'acompte est payée (statut « Acceptée »), ou à la main avec « Marquer inscrite (payée) ».
- Crée la facture de solde, donne l'accès aux formations Academy de la session et crée la tâche « Envoyer la convocation » (échéance J-7).

### 8. Convocation
- L'interrupteur « Convocation envoyée » n'est actif **qu'au statut « Inscrite »**, avec une confirmation avant envoi, car il envoie le mail dès qu'on l'active.
- Il sert aussi de preuve Qualiopi (indicateur 9).

## Points d'attention
- Les emails partent depuis le CRM en production uniquement (les variables SMTP et Supabase n'existent pas sur les déploiements de prévisualisation).
- Pour tester un envoi sans écrire au stagiaire : remplacer temporairement l'adresse du contact, envoyer, puis la remettre. Le test se retrouve dans le libellé Gmail de l'expéditeur, pas forcément dans la boîte de réception.
- Une interface « Envoyer… » ne se rattrape pas : un email parti ne se rappelle pas. Relire l'adresse dans la fenêtre de confirmation.
- Pour toute modification des données (`src/lib/domain/types.ts`), ajouter une nouvelle migration dans `supabase/migrations/` (jamais d'édition d'une migration appliquée).
