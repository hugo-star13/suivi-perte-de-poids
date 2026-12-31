<img src="assets/icon.svg" width="64" height="64" alt="Suivi Perte de Poids">

# Suivi Perte de Poids

Application web autonome (HTML / CSS / JS, sans serveur) accessible sur téléphone et ordinateur, conçue pour être hébergée sur **GitHub Pages**.

## Fonctionnalités

- **Dashboard dynamique** : calories et macros cibles selon le type de journée (Jour moyen, Training, Off) et la phase métabolique active, avec suivi de l'avancement quotidien.
- **Calculateur de macros & Plan métabolique** : calcul du BMR (Mifflin-St Jeor ou Katch-McArdle via masse maigre kg ou MG %), du TDEE (automatique ou manuel), des déficits **Training / Off distincts**, de la répartition Protéines / Lipides / Glucides et de la sélection de phase (`S1–S3`, `Plateau 1`, `Plateau 2`, `Diet Break`, `Reverse Exit`) qui adapte automatiquement les cibles, la liste de courses et les quantités du batch cooking (protéines et légumes maintenus à 100 %).
- **Journal calorique & Rapport graphique** : ajout rapide en 1 clic de n'importe quel repas de la semaine (adapté à la phase active), historique filtrable par date et rapport graphique évolutif avec filtres de temps (**7 j / 14 j / 30 j / Tout**), moyenne mobile 7 j, statistiques de période (moyenne kcal, jours suivis, part Plan vs Hors repas, protéines moy.) et macros P/L/G du jour face à la cible.
- **Aliments hors repas / Écarts (Open Food Facts & Scanner)** : recherche d'aliments en français ou **scanner de code-barres par caméra** réservés aux extras hors repas prévus, avec choix de la quantité et menu déroulant d'unités selon les données de l'API (`g`, `ml`, `cl`, `portion`, `emballage`), plus saisie manuelle complète (`kcal` et `P / L / G`) hors ligne.
- **Menu & Courses (Batch Cooking)** : 4 lots sans poisson hors thon au naturel en conserve, 4 petits-déjeuners et 4 collations en rotation (avec graines de chia ajoutées dans les recettes sucrées/froides au Skyr pour les fibres), **checklist du dimanche autonome** (quantités pesées à cru / à sec hors conserves égouttées, méthode de cuisson, durée et température four par ingrédient, quantités scalées ×3/×4/×7 selon la phase, fiches recettes complètes et **cases à cocher par étape de préparation** dans chaque lot) et export JSON agrégé sans doublons pour **Google Keep Notes**.
- **Mesures & Courbes** : historique des pesées (poids, masse grasse, masse musculaire, masse maigre saisie ou calculée, eau) et graphique SVG multi-courbes à double axe (`kg` / `%`) avec lignes d'objectif et de référence.
- **Sauvegarde & Restauration (.json)** : export/import complet des données (profil, type de journée, phase métabolique, rotation, repas horodatés, mesures, coches) avec validation stricte du schéma et compatibilité v1/v2.

## Installer sur téléphone

Ouvrez l'URL GitHub Pages dans le navigateur de votre téléphone puis utilisez **Ajouter à l'écran d'accueil** pour l'utiliser comme une application.

## Confidentialité

- Aucune donnée personnelle ni biométrique n'est enregistrée dans le dépôt : aucune valeur par défaut n'est préremplie, et une alerte à l'ouverture invite à restaurer une sauvegarde `.json` ou à configurer le profil.
- Toutes vos données restent stockées localement dans le navigateur de votre appareil (`localStorage`).
- Le transfert entre téléphone et ordinateur se fait via les boutons **Sauvegarder (.json)** et **Restaurer (.json)** dans l'onglet **Sauvegarde**.
