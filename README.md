<img src="assets/icon.svg" width="64" height="64" alt="Suivi Perte de Poids">

# Suivi Perte de Poids

Application web autonome (HTML / CSS / JS, sans serveur) accessible sur téléphone et ordinateur, conçue pour être hébergée sur **GitHub Pages**.

## Fonctionnalités

- **Dashboard dynamique** : calories et macros cibles selon le type de journée (Jour moyen, Training, Off) et suivi de l'avancement quotidien.
- **Calculateur de macros & Plan métabolique** : calcul du BMR (Mifflin-St Jeor ou Katch-McArdle via masse maigre kg ou MG %), du TDEE (automatique ou manuel), du déficit, de la répartition Protéines / Lipides / Glucides, de la modulation cyclique Training / Off et du plan de progression sur 12–16 semaines.
- **Journal calorique** : ajout et suppression de repas avec jauge par rapport à la cible du jour.
- **Menu & Courses (Batch Cooking)** : rotation hebdomadaire (lots A/B), checklist de préparation du dimanche et export JSON de la liste de courses prêt à copier pour **Google Keep Notes**.
- **Mesures & Courbes** : historique des pesées (poids, masse grasse, masse musculaire, masse maigre saisie ou calculée, eau) et courbes SVG dynamiques avec lignes d'objectif/référence.
- **Sauvegarde & Restauration (.json)** : export/import complet des données (profil, type de journée, rotation, repas, mesures, coches) avec validation stricte du schéma et compatibilité v1/v2.

## Déployer sur GitHub Pages

1. Poussez ce dépôt sur GitHub (branche `main`).
2. Allez dans **Settings → Pages**.
3. Dans **Build and deployment**, choisissez **Deploy from a branch**, branche **`main`**, dossier **`/ (root)`**, puis cliquez sur **Save**.
4. Après quelques instants, la page est accessible à l'adresse `https://<utilisateur>.github.io/<nom-du-depot>/`.

## Installer sur téléphone

Ouvrez l'URL GitHub Pages dans le navigateur de votre téléphone puis utilisez **Ajouter à l'écran d'accueil** pour l'utiliser comme une application.

## Confidentialité

- Aucune donnée personnelle ni biométrique n'est enregistrée dans le dépôt.
- Toutes vos données restent stockées localement dans le navigateur de votre appareil (`localStorage`).
- Le transfert entre téléphone et ordinateur se fait via les boutons **Sauvegarder (.json)** et **Restaurer (.json)** dans l'onglet **Sauvegarde**.
