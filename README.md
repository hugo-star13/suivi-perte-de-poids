<img src="assets/icon.svg" width="64" height="64" alt="Suivi Perte de Poids">

# Suivi Perte de Poids

Application web autonome (HTML / CSS / ES Modules natifs, sans bundler ni serveur) accessible sur téléphone et ordinateur, conçue pour être hébergée sur **GitHub Pages** et fonctionner **hors ligne** (PWA + Service Worker ; réseau requis uniquement pour Open Food Facts, le fallback scanner ou la sync Gist optionnelle).

## Fonctionnalités

- **Dashboard dynamique & thème système** : thème clair/sombre automatique (`prefers-color-scheme`) avec bascule manuelle persistante, calories et macros cibles selon le type de journée (`Jour moyen`, `Training`, `Off`) et la phase métabolique active, bandeau de rappel de sauvegarde `.json` (après 10 jours) et **mode démonstration fictif** en 1 clic.
- **Calculateur de macros & Plan métabolique** : calcul du BMR (Mifflin-St Jeor ou Katch-McArdle via masse maigre kg ou MG %), du TDEE (automatique ou manuel), des déficits **Training / Off distincts**, de la répartition Protéines / Lipides / Glucides et de la sélection de phase (`S1–S3`, `Plateau 1`, `Plateau 2`, `Diet Break`, `Reverse Exit`) qui adapte automatiquement les cibles, la liste de courses et les quantités du batch cooking (protéines, légumes et chia maintenus à 100 %).
- **Journal calorique & Rapport graphique évolutif** : ajout rapide en 1 clic de n'importe quel repas de la semaine (adapté à la phase active), historique filtrable par date et rapport graphique avec filtres de temps (**7 j / 14 j / 30 j / Tout**), moyenne mobile 7 j, statistiques de période (moyenne kcal, jours suivis, part Plan vs Hors repas, protéines moy.) et macros P/L/G du jour face à la cible.
- **Aliments hors repas / Écarts (Open Food Facts, Scanner & Favoris hors ligne)** : recherche d'aliments en français ou **scanner de code-barres par caméra** réservés aux extras hors repas prévus, choix de la quantité et menu déroulant d'unités selon l'API (`g`, `ml`, `cl`, `portion`, `emballage`), **favoris ★ & récents accessibles hors ligne**, et saisie manuelle complète (`kcal` auto si vide + `P / L / G`).
- **Menu & Courses (Batch Cooking)** : 4 lots sans poisson hors thon au naturel en conserve, 4 petits-déjeuners et 4 collations en rotation (graines de chia ajoutées dans les 3 recettes sucrées/froides au Skyr), **checklist du dimanche autonome** (poids crus / secs hors conserves égouttées, méthode de cuisson, durée et température four par ingrédient, quantités scalées ×3/×4/×7 selon la phase, fiches recettes complètes et **cases à cocher par étape** dans chaque lot) et export JSON agrégé sans doublons pour **Google Keep Notes**.
- **Mesures & Courbes** : historique des pesées (poids, MG %, muscle %, masse maigre saisie ou calculée, eau %) et graphique SVG multi-courbes à double axe (`kg` / `%`).
- **Stockage durable, Sauvegarde `.json` & Sync chiffrée optionnelle** : double stockage local (`localStorage` + miroir `IndexedDB` + `navigator.storage.persist()`), export/import `.json` validé v1/v2, et option **GitHub Gist privé chiffré côté client** (PBKDF2-SHA256 + AES-GCM-256 ; le token et le mot de passe ne sont jamais exportés dans les sauvegardes `.json`).

## Architecture modulaire

- [index.html](index.html) : structure sémantique et modales.
- [styles.css](styles.css) : design system clair/sombre (`prefers-color-scheme`), WCAG AA et layout mobile 360 px.
- [sw.js](sw.js) : Service Worker (`suivi-poids-v1`) mettant l'app en cache pour un usage hors ligne.
- `js/` : `utils.js`, `calculator.js`, `recipes.js`, `off.js`, `storage.js`, `charts.js`, `scanner.js`, `sync.js`, `demo.js`, `app.js`.
- `assets/` : logo vectoriel `icon.svg` + icônes PNG `180`, `192`, `512` et `maskable-512`.
- `tests/` & `.github/workflows/ci.yml` : vérifications statiques/confidentialité (`tests/verify.py`), tests unitaires Node (`tests/logic.test.mjs`, `tests/sw.test.mjs`) et tests E2E Playwright Chromium Desktop & Mobile (`tests/e2e.spec.mjs`).

## Aperçu local & Tests

Les modules ES natifs nécessitent un serveur HTTP local (pas `file://`) :

```bash
python -m http.server 8000
```

Puis ouvrez `http://localhost:8000/`.

Pour exécuter localement la même suite de vérifications que la CI (Python 3.12+ et Node.js 22+) :

```bash
pip install -r requirements-dev.txt
npm ci
npx playwright install --with-deps chromium
```

Scripts disponibles :

- `npm run test:verify` : vérifications statiques, recettes et confidentialité (`tests/verify.py`).
- `npm test` : tests unitaires ES modules (`tests/logic.test.mjs`, `tests/sw.test.mjs`).
- `npm run test:e2e` : tests E2E Playwright Chromium Desktop & Mobile (`tests/e2e.spec.mjs`).
- `npm run test:all` : exécute les trois suites à la suite.

## Installer sur téléphone

Ouvrez l'URL GitHub Pages dans le navigateur de votre téléphone (Chrome Android ou Safari iOS) puis utilisez **Ajouter à l'écran d'accueil** pour l'utiliser comme une application hors ligne.

## Confidentialité

- Aucune donnée personnelle ni biométrique n'est enregistrée dans le dépôt : au premier lancement, une alerte invite à restaurer une sauvegarde `.json`, configurer le profil ou essayer le mode démonstration fictif.
- Toutes vos données restent stockées localement sur votre appareil (`localStorage` + miroir `IndexedDB`).
- Le transfert entre téléphone et ordinateur se fait via **Sauvegarder (.json)** / **Restaurer (.json)**, ou via la synchronisation optionnelle GitHub Gist chiffrée de bout en bout.
