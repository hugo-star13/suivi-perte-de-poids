import { formatQty } from "./utils.js";
import { getActivePhase } from "./calculator.js";

export const mainBatches = [
  {
    "carbs": "riz basmati + pommes de terre",
    "lunch": {
      "title": "Poulet citron-ail, riz basmati et duo brocoli-asperges",
      "macros": {
        "kcal": 585,
        "p": 52,
        "l": 13,
        "g": 65
      },
      "prepMin": 12,
      "cookMin": 20,
      "appliance": "Poêle + casserole + panier vapeur",
      "tempC": null,
      "ingredients": [
        {
          "item": "Blanc de poulet",
          "qty": 175,
          "unit": "g",
          "note": "cru, en aiguillettes ou filets ouverts"
        },
        {
          "item": "Riz basmati",
          "qty": 65,
          "unit": "g",
          "note": "cru, rincé à l'eau froide"
        },
        {
          "item": "Brocoli",
          "qty": 140,
          "unit": "g",
          "note": "cru, en petits bouquets"
        },
        {
          "item": "Asperges vertes",
          "qty": 100,
          "unit": "g",
          "note": "crues, base boisée retirée"
        },
        {
          "item": "Huile d'olive",
          "qty": 10,
          "unit": "ml",
          "note": "répartie entre poulet et légumes"
        },
        {
          "item": "Jus de citron",
          "qty": 15,
          "unit": "ml",
          "note": "frais"
        },
        {
          "item": "Ail",
          "qty": 1,
          "unit": "pièce",
          "note": "gousse crue, hachée finement"
        }
      ],
      "seasoning": "1/2 c. à c. ail en poudre, 1/2 c. à c. origan séché, 1/2 c. à c. zeste de citron, 1/2 c. à c. sel fin, 1/4 c. à c. poivre noir moulu, 1 c. à s. persil frais ciselé",
      "steps": [
        "Rincer le riz basmati dans 2 eaux claires jusqu'à ce que l'eau soit limpide. Le verser dans une casserole avec 110 ml d'eau froide et 1/4 c. à c. de sel fin. Porter à ébullition à feu vif (env. 3 min), couvrir immédiatement, baisser à feu très doux et cuire 11 min sans soulever le couvercle, puis laisser reposer 5 min hors du feu avant d'égrener à la fourchette.",
        "Pendant ce temps, mélanger le blanc de poulet avec 5 ml d'huile d'olive, 10 ml de jus de citron, l'ail en poudre, l'origan, le zeste de citron, 1/4 c. à c. de sel fin et le poivre noir. Laisser mariner 10 min à température ambiante.",
        "Cuire les bouquets de brocoli et les asperges vertes à la vapeur (eau frémissante en dessous) pendant 6 à 7 min : les légumes doivent rester vert vif et croquants sous la pointe du couteau. Arroser des 5 ml d'huile d'olive restants hors du feu.",
        "Chauffer une poêle antiadhésive à feu moyen-vif (7/10) pendant 2 min. Saisir le poulet 4 min sur la première face sans le déplacer pour obtenir une croûte dorée, retourner, ajouter la gousse d'ail hachée et cuire encore 3 à 4 min à feu moyen (5/10). Déglacer avec les 5 ml de jus de citron restants en grattant les sucs 30 s. Vérifier la cuisson : 74 °C à cœur, chair blanche et juteuse sans trace rosée. Parsemer de persil frais."
      ],
      "storage": "Laisser tiédir 30 min maximum à température ambiante avant de fermer en boîte hermétique. Réfrigérateur (4 °C) : 3 à 4 jours. Congélateur (-18 °C) : jusqu'à 2 mois (riz et poulet uniquement ; les asperges ramollissent). Réchauffage : 2 min 30 à 750 W au micro-ondes avec 1 c. à s. d'eau sur le riz et couvercle entrouvert, ou 5 min à la poêle à feu moyen (5/10)."
    },
    "dinner": {
      "title": "Filet mignon de porc maigre rôti aux herbes de Provence, pommes de terre rôties et haricots verts",
      "macros": {
        "kcal": 545,
        "p": 47,
        "l": 17,
        "g": 51
      },
      "prepMin": 12,
      "cookMin": 30,
      "appliance": "Four 200 °C + casserole",
      "tempC": 200,
      "ingredients": [
        {
          "item": "Filet mignon de porc",
          "qty": 180,
          "unit": "g",
          "note": "cru"
        },
        {
          "item": "Pommes de terre",
          "qty": 220,
          "unit": "g",
          "note": "crues, coupées en dés de 2 cm"
        },
        {
          "item": "Haricots verts",
          "qty": 150,
          "unit": "g",
          "note": "crus, équeutés"
        },
        {
          "item": "Huile d'olive",
          "qty": 8,
          "unit": "ml",
          "note": "5 ml pommes de terre, 3 ml porc"
        },
        {
          "item": "Ail",
          "qty": 1,
          "unit": "pièce",
          "note": "gousse, hachée"
        },
        {
          "item": "Herbes de Provence",
          "qty": 1,
          "unit": "c. à c.",
          "note": "séchées"
        },
        {
          "item": "Jus de citron",
          "qty": 10,
          "unit": "ml",
          "note": "pressé"
        },
        {
          "item": "Sel fin",
          "qty": 1,
          "unit": "g",
          "note": ""
        },
        {
          "item": "Poivre noir",
          "qty": 0.5,
          "unit": "g",
          "note": "moulu"
        }
      ],
      "seasoning": "Par portion : 1 c. à c. d'herbes de Provence, 1 gousse d'ail hachée, 10 ml de jus de citron, 1 g de sel fin et 0,5 g de poivre noir. Répartir les 8 ml d'huile d'olive entre les pommes de terre (5 ml) et le porc (3 ml).",
      "steps": [
        "Préchauffer le four à 200 °C. Mélanger les pommes de terre avec 5 ml d'huile d'olive, la moitié de l'ail, la moitié des herbes de Provence, la moitié du sel et du poivre. Étaler sur une plaque et rôtir 15 min.",
        "Pendant ce temps, sécher le filet mignon de porc et l'assaisonner avec les 3 ml d'huile d'olive restants, le reste d'ail et d'herbes, le reste de sel et de poivre, et le jus de citron.",
        "Après 15 min, déplacer les pommes de terre sur un côté de la plaque et ajouter le porc. Rôtir 12 à 18 min en retournant le porc à mi-cuisson, jusqu'à une température à cœur de 63 à 68 °C. Laisser reposer 3 min ; vérifier que les pommes de terre sont dorées et tendres.",
        "Cuire les haricots verts dans une casserole d'eau bouillante pendant 5 à 7 min, jusqu'à tendres mais encore fermes. Égoutter et servir avec le porc tranché et les pommes de terre."
      ],
      "storage": "Répartir en portions peu profondes et refroidir rapidement ; réfrigérer dans les 2 h. Conserver au réfrigérateur jusqu'à 3 jours (≤ 4 °C) ou congeler jusqu'à 2 mois. Décongeler une nuit au réfrigérateur. Réchauffer couvert au micro-ondes à 800 W pendant 2 à 3 min, en remuant à mi-temps, jusqu'à 74 °C à cœur."
    }
  },
  {
    "carbs": "tortillas complètes + haricots rouges",
    "lunch": {
      "title": "Émincés de dinde grillée façon fajitas, wraps complets et sauce yaourt",
      "macros": {
        "kcal": 582,
        "p": 54,
        "l": 14,
        "g": 60
      },
      "prepMin": 15,
      "cookMin": 12,
      "appliance": "Poêle antiadhésive ou poêle grill",
      "tempC": null,
      "ingredients": [
        {
          "item": "Blanc de dinde",
          "qty": 155,
          "unit": "g",
          "note": "cru, en fines lanières de 1 cm"
        },
        {
          "item": "Tortilla complète",
          "qty": 2,
          "unit": "pièce",
          "note": "petite, env. 40 g l'unité"
        },
        {
          "item": "Poivron rouge",
          "qty": 100,
          "unit": "g",
          "note": "cru, épépiné et émincé en lanières"
        },
        {
          "item": "Poivron jaune",
          "qty": 80,
          "unit": "g",
          "note": "cru, épépiné et émincé en lanières"
        },
        {
          "item": "Oignon rouge",
          "qty": 60,
          "unit": "g",
          "note": "cru, émincé finement"
        },
        {
          "item": "Yaourt grec 0 %",
          "qty": 60,
          "unit": "g",
          "note": "pour la sauce froide"
        },
        {
          "item": "Huile d'olive",
          "qty": 6,
          "unit": "ml",
          "note": "pour la cuisson"
        },
        {
          "item": "Jus de citron vert",
          "qty": 10,
          "unit": "ml",
          "note": "réparti : 5 ml dinde, 5 ml sauce"
        }
      ],
      "seasoning": "1 c. à c. cumin moulu, 1 c. à c. paprika fumé, 1/2 c. à c. origan séché, 1/2 c. à c. ail en poudre, 1/4 c. à c. piment doux en poudre, 1/2 c. à c. sel fin, 1/4 c. à c. poivre noir moulu, 1 c. à s. ciboulette fraîche ciselée",
      "steps": [
        "Mélanger les lanières de dinde avec 3 ml d'huile d'olive, 5 ml de jus de citron vert, le cumin, le paprika fumé, l'origan, la moitié de l'ail en poudre, le piment doux, 1/4 c. à c. de sel et le poivre. Préparer la sauce froide en fouettant le yaourt grec 0 % avec 5 ml de jus de citron vert, le reste de l'ail en poudre, la ciboulette ciselée et une pincée de sel.",
        "Chauffer une poêle large à feu vif (8/10) avec les 3 ml d'huile d'olive restants pendant 2 min. Saisir les poivrons rouge et jaune avec l'oignon rouge pendant 5 min en remuant régulièrement jusqu'à ce qu'ils soient légèrement grillés sur les bords mais encore croquants. Réserver sur une assiette.",
        "Dans la même poêle très chaude à feu moyen-vif (7/10), étaler les lanières de dinde en une seule couche. Saisir 2 min 30 sans bouger, puis retourner et poursuivre 2 min 30 à 3 min. La dinde doit être bien dorée, opaque et à 74 °C à cœur sans se dessécher. Remettre les légumes 1 min dans la poêle pour lier les épices, puis couper le feu.",
        "Chauffer les tortillas complètes à sec 20 s par face dans une poêle chaude (6/10) ou 25 s au micro-ondes à 750 W juste avant de servir. Garnir chaque tortilla de dinde, poivrons grillés et sauce yaourt froide, puis rouler serré."
      ],
      "storage": "Conserver séparément la garniture dinde-légumes, la sauce yaourt (petit pot fermé) et les tortillas dans leur sachet hermétique pour éviter qu'elles ne détrempent. Réfrigérateur (4 °C) : 3 à 4 jours. Congélateur (-18 °C) : jusqu'à 2 mois pour la dinde et les poivrons (pas la sauce yaourt). Réchauffage : garniture seule 1 min 45 à 750 W, puis montage avec sauce froide et tortillas réchauffées 20 s."
    },
    "dinner": {
      "title": "Bœuf 5 % façon chili-tacos léger, tortilla complète et crudités",
      "macros": {
        "kcal": 613,
        "p": 53,
        "l": 17,
        "g": 62
      },
      "prepMin": 12,
      "cookMin": 20,
      "appliance": "Sauteuse ou poêle profonde",
      "tempC": null,
      "ingredients": [
        {
          "item": "Steak haché de bœuf 5 % MG",
          "qty": 160,
          "unit": "g",
          "note": "cru, émietté"
        },
        {
          "item": "Haricots rouges",
          "qty": 80,
          "unit": "g",
          "note": "cuits, rincés et égouttés"
        },
        {
          "item": "Tortilla complète",
          "qty": 1,
          "unit": "pièce",
          "note": "petite, env. 40 g l'unité"
        },
        {
          "item": "Tomates concassées",
          "qty": 120,
          "unit": "g",
          "note": "en conserve, au naturel"
        },
        {
          "item": "Poivron rouge",
          "qty": 60,
          "unit": "g",
          "note": "cru, en petits dés"
        },
        {
          "item": "Oignon rouge",
          "qty": 50,
          "unit": "g",
          "note": "cru, finement ciselé"
        },
        {
          "item": "Salade romaine",
          "qty": 60,
          "unit": "g",
          "note": "crue, lavée et essorée, émincée"
        },
        {
          "item": "Tomate",
          "qty": 80,
          "unit": "g",
          "note": "crue, en petits dés"
        },
        {
          "item": "Concombre",
          "qty": 80,
          "unit": "g",
          "note": "cru, en demi-rondelles"
        },
        {
          "item": "Huile d'olive",
          "qty": 5,
          "unit": "ml",
          "note": "pour faire revenir oignon et poivron"
        },
        {
          "item": "Yaourt grec 0 %",
          "qty": 30,
          "unit": "g",
          "note": "en garniture froide façon crème"
        },
        {
          "item": "Jus de citron vert",
          "qty": 10,
          "unit": "ml",
          "note": "frais, sur les crudités"
        }
      ],
      "seasoning": "1 c. à c. cumin moulu, 1 c. à c. paprika doux, 1/2 c. à c. poudre de chili (ou piment d'Espelette), 1/2 c. à c. ail en poudre, 1/2 c. à c. origan séché, 1/2 c. à c. concentré de tomate, 1/2 c. à c. sel fin, 1/4 c. à c. poivre noir moulu",
      "steps": [
        "Chauffer l'huile d'olive dans une sauteuse à feu moyen (6/10) pendant 1 min. Faire revenir l'oignon rouge ciselé et les dés de poivron rouge pendant 4 min en remuant jusqu'à ce qu'ils deviennent translucides et légèrement fondants.",
        "Monter à feu moyen-vif (7/10), ajouter le bœuf haché 5 % et l'émietter à la spatule en bois. Saisir 4 min jusqu'à coloration brun doré complète sans eau résiduelle ni trace rosée.",
        "Saupoudrer le cumin, le paprika doux, la poudre de chili, l'ail en poudre, l'origan, le concentré de tomate, le sel et le poivre. Torréfier les épices 1 min en remuant. Verser la tomate concassée et les haricots rouges égouttés, puis baisser à feu doux (3/10) et laisser mijoter à découvert 10 à 12 min jusqu'à obtenir une sauce épaisse qui nappe la cuillère.",
        "Réchauffer la tortilla complète à sec 20 s par face dans une poêle chaude (6/10). Dresser le bol façon tacos : salade romaine, dés de tomate fraîche et concombre assaisonnés du jus de citron vert, chili chaud par-dessus, une cuillerée de yaourt grec 0 % bien froid et la tortilla complète coupée en triangles sur le côté."
      ],
      "storage": "Séparer le chili chaud, les crudités fraîches (avec un papier absorbant au fond de la boîte), le yaourt et la tortilla. Réfrigérateur (4 °C) : 3 à 4 jours pour le chili ; 2 jours idéalement pour les crudités coupées. Congélateur (-18 °C) : jusqu'à 3 mois pour le chili seul. Réchauffage : chili 2 min 15 à 750 W (remuer à mi-temps) ou 5 min à la casserole à feu doux avec 1 c. à s. d'eau."
    }
  },
  {
    "carbs": "patate douce + riz complet",
    "lunch": {
      "title": "Poulet curry-coco léger, patate douce rôtie et haricots verts",
      "macros": {
        "kcal": 574,
        "p": 51,
        "l": 14,
        "g": 61
      },
      "prepMin": 15,
      "cookMin": 30,
      "appliance": "Four 200 °C + casserole + poêle",
      "tempC": 200,
      "ingredients": [
        {
          "item": "Blanc de poulet",
          "qty": 185,
          "unit": "g",
          "note": "cru"
        },
        {
          "item": "Patate douce",
          "qty": 110,
          "unit": "g",
          "note": "crue, pelée et en cubes"
        },
        {
          "item": "Haricots verts",
          "qty": 150,
          "unit": "g",
          "note": "crus, équeutés"
        },
        {
          "item": "Lait de coco léger",
          "qty": 60,
          "unit": "ml",
          "note": ""
        },
        {
          "item": "Riz complet",
          "qty": 30,
          "unit": "g",
          "note": "cru / sec, rincé"
        },
        {
          "item": "Huile d'olive",
          "qty": 6,
          "unit": "ml",
          "note": "3 ml patate douce, 3 ml poulet"
        },
        {
          "item": "Oignon",
          "qty": 40,
          "unit": "g",
          "note": "émincé"
        },
        {
          "item": "Ail",
          "qty": 1,
          "unit": "pièce",
          "note": "gousse, hachée"
        },
        {
          "item": "Jus de citron",
          "qty": 5,
          "unit": "ml",
          "note": "frais"
        }
      ],
      "seasoning": "1 c. à c. curry doux (2 g), 1/4 c. à c. paprika (0,5 g), 1/4 c. à c. sel fin (1,5 g), poivre noir 0,2 g, 5 ml jus de citron",
      "steps": [
        "Préchauffer le four à 200 °C. Mélanger la patate douce avec 3 ml d'huile d'olive, la moitié du curry, le paprika et une pincée de sel. Étaler sur une plaque et rôtir 25 à 30 min, en retournant après 15 min ; les cubes doivent être tendres et dorés.",
        "Rincer le riz complet. Le cuire dans une casserole avec 75 ml d'eau légèrement salée (env. 2,5 volumes par portion), à couvert et à feu doux, 25 à 30 min (selon le paquet) ; les grains doivent être tendres et l'eau absorbée. Laisser reposer 5 min à couvert.",
        "Cuire les haricots verts dans l'eau bouillante salée 7 à 9 min, jusqu'à tendres mais encore légèrement fermes ; égoutter et refroidir rapidement.",
        "Pendant ce temps, couper le poulet en morceaux. Chauffer 3 ml d'huile d'olive dans une poêle à feu moyen-vif, faire revenir l'oignon 3 min puis l'ail 30 s. Ajouter le poulet et le reste du curry, saisir 4 min en remuant. Verser le lait de coco léger, baisser à feu doux et mijoter 8 à 10 min, jusqu'à cuisson complète (74 °C à cœur). Ajouter le jus de citron, goûter et répartir avec les accompagnements."
      ],
      "storage": "Refroidir rapidement en portions peu profondes, réfrigérer dans les 2 h ; 3 jours au réfrigérateur (≤ 4 °C). Congeler jusqu'à 2 mois. Décongeler au réfrigérateur ; réchauffer couvert au micro-ondes 3 à 4 min à 800 W, en remuant à mi-temps, jusqu'à 74 °C à cœur."
    },
    "dinner": {
      "title": "Bol thon au naturel en conserve façon sésame-soja, quinoa, edamame et courgettes rôties",
      "macros": {
        "kcal": 572,
        "p": 56,
        "l": 16,
        "g": 51
      },
      "prepMin": 10,
      "cookMin": 20,
      "appliance": "Four 200 °C + casserole",
      "tempC": 200,
      "ingredients": [
        {
          "item": "Thon au naturel en conserve",
          "qty": 140,
          "unit": "g",
          "note": "égoutté (1 boîte standard)"
        },
        {
          "item": "Quinoa",
          "qty": 55,
          "unit": "g",
          "note": "cru, rincé"
        },
        {
          "item": "Edamame",
          "qty": 60,
          "unit": "g",
          "note": "écossés, surgelés"
        },
        {
          "item": "Courgette",
          "qty": 180,
          "unit": "g",
          "note": "crue, coupée en demi-rondelles"
        },
        {
          "item": "Huile d'olive",
          "qty": 5,
          "unit": "ml",
          "note": "pour rôtir la courgette"
        },
        {
          "item": "Miso blanc",
          "qty": 8,
          "unit": "g",
          "note": "pâte"
        },
        {
          "item": "Sauce soja réduite en sel",
          "qty": 10,
          "unit": "ml",
          "note": "pour la sauce"
        },
        {
          "item": "Graines de sésame",
          "qty": 5,
          "unit": "g",
          "note": "crues"
        },
        {
          "item": "Jus de citron",
          "qty": 10,
          "unit": "ml",
          "note": "pressé"
        },
        {
          "item": "Ail",
          "qty": 1,
          "unit": "pièce",
          "note": "gousse, hachée"
        }
      ],
      "seasoning": "Par portion : mélanger 8 g de miso blanc, 10 ml de sauce soja réduite en sel, 10 ml de jus de citron et 1 gousse d'ail hachée avec 10 ml d'eau tiède. Parsemer de 5 g de graines de sésame au service.",
      "steps": [
        "Préchauffer le four à 200 °C. Mélanger la courgette avec 5 ml d'huile d'olive et rôtir sur une plaque pendant 15 à 18 min en retournant à mi-cuisson, jusqu'à tendre et légèrement dorée.",
        "Rincer le quinoa. Le mettre dans une casserole avec 110 ml d'eau, porter à ébullition, couvrir et cuire à feu doux 12 à 15 min, jusqu'à absorption de l'eau et grains tendres. Laisser reposer couvert 5 min puis égrainer.",
        "Cuire les edamame 4 à 5 min dans l'eau bouillante puis égoutter. Mélanger le miso blanc, la sauce soja réduite en sel, le jus de citron et l'ail haché avec 10 ml d'eau tiède pour obtenir une sauce homogène.",
        "Assembler le quinoa, les edamame et les courgettes rôties. Ajouter le thon au naturel égoutté, napper de sauce et parsemer de graines de sésame. Servir chaud ou laisser refroidir rapidement pour la conservation."
      ],
      "storage": "Refroidir rapidement en portions peu profondes et réfrigérer dans les 2 h ; conserver au réfrigérateur jusqu'à 2 jours (≤ 4 °C). Congélation déconseillée pour préserver la texture du thon et des légumes. Réchauffer couvert à 700 W pendant 1 à 2 min en mélangeant à mi-temps ; ajouter le thon en fin de réchauffage pour éviter qu'il ne sèche."
    }
  },
  {
    "carbs": "pâtes complètes + semoule complète",
    "lunch": {
      "title": "Bœuf 5 % façon bolognaise, pâtes complètes et épinards",
      "macros": {
        "kcal": 637,
        "p": 53,
        "l": 17,
        "g": 68
      },
      "prepMin": 15,
      "cookMin": 30,
      "appliance": "Casserole + grande poêle",
      "tempC": null,
      "ingredients": [
        {
          "item": "Bœuf haché 5 %",
          "qty": 170,
          "unit": "g",
          "note": "cru"
        },
        {
          "item": "Pâtes complètes",
          "qty": 70,
          "unit": "g",
          "note": "crues (sèches)"
        },
        {
          "item": "Épinards",
          "qty": 100,
          "unit": "g",
          "note": "crus, lavés"
        },
        {
          "item": "Tomates concassées",
          "qty": 180,
          "unit": "g",
          "note": "en conserve, nature"
        },
        {
          "item": "Carotte",
          "qty": 50,
          "unit": "g",
          "note": "crue, râpée"
        },
        {
          "item": "Oignon",
          "qty": 40,
          "unit": "g",
          "note": "émincé"
        },
        {
          "item": "Ail",
          "qty": 1,
          "unit": "pièce",
          "note": "gousse, hachée"
        },
        {
          "item": "Huile d'olive",
          "qty": 5,
          "unit": "ml",
          "note": ""
        },
        {
          "item": "Parmesan",
          "qty": 5,
          "unit": "g",
          "note": "râpé"
        }
      ],
      "seasoning": "1/2 c. à c. origan séché (0,5 g), 1/2 c. à c. paprika doux (1 g), 1/4 c. à c. sel fin (1,5 g), poivre noir 0,2 g",
      "steps": [
        "Chauffer l'huile d'olive dans une poêle profonde à feu moyen. Faire revenir l'oignon et la carotte râpée 4 min en remuant, jusqu'à ce qu'ils commencent à s'attendrir.",
        "Ajouter le bœuf haché 5 % et l'ail haché, monter à feu moyen-vif et cuire 5 à 6 min en émiettant la viande, jusqu'à ce qu'elle ne soit plus rosée. Incorporer origan, paprika, sel et poivre.",
        "Ajouter les tomates concassées. Porter à frémissement puis cuire à feu doux, partiellement couvert, 15 à 18 min ; la sauce doit épaissir et le bœuf atteindre 71 °C à cœur. Ajouter les épinards dans les 2 dernières minutes et remuer jusqu'à ce qu'ils tombent.",
        "Cuire les pâtes complètes dans une casserole d'eau bouillante selon le paquet (9 à 11 min) jusqu'à al dente. Égoutter sans rincer, répartir avec la sauce et finir avec le parmesan."
      ],
      "storage": "Refroidir rapidement en portions peu profondes, réfrigérer dans les 2 h ; 3 jours au réfrigérateur (≤ 4 °C). Congeler la sauce jusqu'à 2 mois ; pâtes séparées jusqu'à 1 mois. Réchauffer couvert 3 à 4 min à 800 W en remuant à mi-temps (sauce à 74 °C à cœur)."
    },
    "dinner": {
      "title": "Dinde moutarde-estragon, semoule complète et poivrons rôtis",
      "macros": {
        "kcal": 558,
        "p": 59,
        "l": 10,
        "g": 58
      },
      "prepMin": 12,
      "cookMin": 25,
      "appliance": "Four 210 °C + poêle + casserole",
      "tempC": 210,
      "ingredients": [
        {
          "item": "Filet de dinde",
          "qty": 180,
          "unit": "g",
          "note": "cru"
        },
        {
          "item": "Semoule complète",
          "qty": 60,
          "unit": "g",
          "note": "crue (sèche)"
        },
        {
          "item": "Poivron rouge",
          "qty": 120,
          "unit": "g",
          "note": "cru, en lanières"
        },
        {
          "item": "Poivron jaune",
          "qty": 80,
          "unit": "g",
          "note": "cru, en lanières"
        },
        {
          "item": "Skyr 0 %",
          "qty": 40,
          "unit": "g",
          "note": "nature, pour la sauce"
        },
        {
          "item": "Huile d'olive",
          "qty": 5,
          "unit": "ml",
          "note": "2 ml poivrons, 1 ml semoule, 2 ml dinde"
        },
        {
          "item": "Moutarde de Dijon",
          "qty": 10,
          "unit": "g",
          "note": ""
        },
        {
          "item": "Bouillon de légumes",
          "qty": 90,
          "unit": "ml",
          "note": "chaud, pour la semoule"
        },
        {
          "item": "Ail",
          "qty": 1,
          "unit": "pièce",
          "note": "gousse, hachée"
        },
        {
          "item": "Jus de citron",
          "qty": 5,
          "unit": "ml",
          "note": "frais"
        }
      ],
      "seasoning": "10 g moutarde de Dijon, 1/2 c. à c. estragon séché (1 g), 1 gousse d'ail hachée, 1 g sel fin, 0,2 g poivre noir, 5 ml jus de citron",
      "steps": [
        "Préchauffer le four à 210 °C. Mélanger les poivrons avec 2 ml d'huile d'olive, la moitié de l'estragon et une pincée de sel. Rôtir 18 à 22 min en remuant après 10 min, jusqu'à tendres avec quelques bords dorés.",
        "Verser le bouillon chaud sur la semoule complète dans un bol. Couvrir 5 min, puis égrainer à la fourchette avec 1 ml d'huile d'olive et réserver.",
        "Mélanger le Skyr 0 %, la moutarde de Dijon, le reste de l'estragon, l'ail, le jus de citron et 10 ml d'eau. Couper la dinde en lanières ; chauffer 2 ml d'huile d'olive dans une poêle à feu moyen-vif et saisir 3 min en remuant.",
        "Baisser à feu moyen, verser le mélange moutarde-Skyr et cuire encore 4 à 6 min en remuant doucement, jusqu'à dinde opaque et 74 °C à cœur. Ne pas faire bouillir la sauce. Servir avec la semoule et les poivrons."
      ],
      "storage": "Refroidir en portions peu profondes en moins de 2 h ; conserver 3 jours au réfrigérateur (≤ 4 °C). Congeler jusqu'à 2 mois, idéalement sauce séparée ; décongeler au réfrigérateur. Réchauffer couvert 2 à 3 min à 700 W, en remuant à mi-temps, jusqu'à 74 °C à cœur."
    }
  }
];

export const breakfastRotations = [
  {
    "name": "Bowl Skyr 0 %, flocons d'avoine, chia et fruits rouges",
    "macros": {
      "kcal": 513,
      "p": 40,
      "l": 13,
      "g": 59
    },
    "prepMin": 4,
    "ingredients": [
      {
        "item": "Skyr 0 %",
        "qty": 250,
        "unit": "g",
        "note": "nature"
      },
      {
        "item": "Flocons d'avoine",
        "qty": 50,
        "unit": "g",
        "note": "crus"
      },
      {
        "item": "Graines de chia",
        "qty": 10,
        "unit": "g",
        "note": "sèches (~3,4 g fibres)"
      },
      {
        "item": "Fruits rouges",
        "qty": 80,
        "unit": "g",
        "note": "frais ou surgelés décongelés"
      },
      {
        "item": "Amandes",
        "qty": 12,
        "unit": "g",
        "note": "entières ou effilées, concassées"
      },
      {
        "item": "Miel",
        "qty": 1,
        "unit": "c. à c.",
        "note": "env. 7 g"
      }
    ],
    "steps": [
      "Déposer le Skyr 0 % bien froid au fond d'un bol, incorporer les 10 g de graines de chia et lisser à la cuillère (optionnel : laisser gonfler 5 à 10 min ou toute la nuit au frais pour une texture plus épaisse).",
      "Ajouter les flocons d'avoine crus et les fruits rouges (avec leur léger jus s'ils sont décongelés).",
      "Parsemer d'amandes concassées pour le croquant et napper d'1 c. à c. de miel juste avant de déguster."
    ],
    "storage": "Se prépare minute ou la veille façon overnight oats (sans les amandes pour garder le croquant) : 2 à 3 jours au réfrigérateur (4 °C) en bocal fermé. Ne pas congeler."
  },
  {
    "name": "Omelette complète à la dinde et pain complet",
    "macros": {
      "kcal": 485,
      "p": 39,
      "l": 21,
      "g": 35
    },
    "prepMin": 8,
    "ingredients": [
      {
        "item": "Œuf",
        "qty": 3,
        "unit": "pièce",
        "note": "calibre M, env. 55 g l'unité"
      },
      {
        "item": "Blanc de dinde en tranches",
        "qty": 2,
        "unit": "tranche",
        "note": "env. 30 g la tranche, coupées en dés"
      },
      {
        "item": "Pain complet",
        "qty": 2,
        "unit": "tranche",
        "note": "env. 35 g la tranche"
      },
      {
        "item": "Tomate",
        "qty": 60,
        "unit": "g",
        "note": "crue, en petits dés"
      },
      {
        "item": "Huile d'olive",
        "qty": 3,
        "unit": "ml",
        "note": "pour graisser la poêle"
      }
    ],
    "steps": [
      "Battre les 3 œufs entiers à la fourchette pendant 30 s avec 1 pincée de sel fin, 1 pincée de poivre noir et 1/2 c. à c. d'herbes de Provence. Incorporer les dés de blanc de dinde.",
      "Faire chauffer une poêle antiadhésive de 20 cm avec l'huile d'olive à feu moyen (5/10) pendant 1 min. Verser les œufs battus et répartir les dés de tomate par-dessus.",
      "Cuire 3 à 4 min à feu moyen-doux (4/10) sans remuer jusqu'à ce que les bords soient pris et le dessus encore légèrement baveux. Plier en deux, laisser 30 s hors du feu et servir immédiatement avec le pain complet grillé."
    ],
    "storage": "Meilleur consommé minute. Conservation possible 24 h maximum au réfrigérateur (4 °C) dans une boîte hermétique ; réchauffer doucement 45 s à 600 W au micro-ondes. Pain complet à griller au dernier moment."
  },
  {
    "name": "Pancakes protéinés express à la banane",
    "macros": {
      "kcal": 544,
      "p": 39,
      "l": 16,
      "g": 61
    },
    "prepMin": 10,
    "ingredients": [
      {
        "item": "Flocons d'avoine",
        "qty": 45,
        "unit": "g",
        "note": "crus, à mixer en farine"
      },
      {
        "item": "Banane",
        "qty": 1,
        "unit": "pièce",
        "note": "mûre, env. 100 g pelée"
      },
      {
        "item": "Œuf",
        "qty": 1,
        "unit": "pièce",
        "note": "calibre M, env. 55 g"
      },
      {
        "item": "Whey protéine vanille",
        "qty": 20,
        "unit": "g",
        "note": "en poudre"
      },
      {
        "item": "Lait demi-écrémé",
        "qty": 40,
        "unit": "ml",
        "note": "froid"
      },
      {
        "item": "Skyr 0 %",
        "qty": 60,
        "unit": "g",
        "note": "en nappage froid"
      },
      {
        "item": "Graines de chia",
        "qty": 10,
        "unit": "g",
        "note": "sur le nappage Skyr (~3,4 g fibres)"
      },
      {
        "item": "Huile d'olive",
        "qty": 3,
        "unit": "ml",
        "note": "pour graisser la poêle"
      },
      {
        "item": "Levure chimique",
        "qty": 1,
        "unit": "c. à c.",
        "note": "rase"
      }
    ],
    "steps": [
      "Mixer finement les flocons d'avoine, la banane pelée, l'œuf, la whey vanille, le lait demi-écrémé et la levure chimique pendant 30 s jusqu'à obtenir une pâte homogène et légèrement épaisse. Laisser reposer 2 min.",
      "Chauffer une poêle antiadhésive huilée au pinceau (ou papier absorbant) à feu moyen-doux (4/10). Déposer 3 à 4 petits tas de pâte de 8 cm de diamètre.",
      "Cuire 2 min sur la première face jusqu'à l'apparition de petites bulles en surface et de bords secs. Retourner délicatement et cuire encore 1 min à 1 min 30 jusqu'à coloration dorée. Servir tiède avec le Skyr 0 % froid parsemé des 10 g de graines de chia."
    ],
    "storage": "Pancakes seuls (sans nappage) : 3 jours au réfrigérateur (4 °C) en boîte hermétique, ou 1 mois au congélateur séparés par du papier cuisson. Réchauffer 40 s à 600 W ou au grille-pain à puissance douce, puis ajouter le Skyr froid."
  },
  {
    "name": "Porridge chaud protéiné & beurre de cacahuète",
    "macros": {
      "kcal": 483,
      "p": 33,
      "l": 15,
      "g": 54
    },
    "prepMin": 6,
    "ingredients": [
      {
        "item": "Flocons d'avoine",
        "qty": 55,
        "unit": "g",
        "note": "crus"
      },
      {
        "item": "Lait demi-écrémé",
        "qty": 200,
        "unit": "ml",
        "note": "plus 100 ml d'eau"
      },
      {
        "item": "Whey protéine vanille",
        "qty": 20,
        "unit": "g",
        "note": "en poudre"
      },
      {
        "item": "Beurre de cacahuète",
        "qty": 15,
        "unit": "g",
        "note": "100 % cacahuètes, lisse"
      },
      {
        "item": "Miel",
        "qty": 1,
        "unit": "c. à c.",
        "note": "env. 7 g"
      },
      {
        "item": "Cannelle moulue",
        "qty": 0.5,
        "unit": "c. à c.",
        "note": "facultatif selon goût"
      }
    ],
    "steps": [
      "Verser les flocons d'avoine, le lait demi-écrémé, 100 ml d'eau et la cannelle dans une petite casserole. Porter à léger frémissement à feu moyen (5/10), puis baisser à feu doux (3/10) et cuire 4 à 5 min en remuant régulièrement jusqu'à texture crémeuse.",
      "Couper le feu et laisser tiédir 1 min (env. 60 °C) avant d'incorporer la whey protéine vanille en fouettant vigoureusement pour éviter les grumeaux et la coagulation.",
      "Transférer dans un bol chaud, ajouter le beurre de cacahuète au centre et napper du miel."
    ],
    "storage": "La base flocons-lait peut se conserver 2 à 3 jours au réfrigérateur (4 °C). Réchauffer 1 min 30 à 750 W avec 30 ml d'eau ou de lait, puis incorporer la whey, le beurre de cacahuète et le miel hors chaleur vive."
  }
];

export const snackRotations = [
  {
    "name": "Skyr 0 %, chia, pomme croquante et amandes",
    "macros": {
      "kcal": 347,
      "p": 28,
      "l": 11,
      "g": 34
    },
    "prepMin": 3,
    "ingredients": [
      {
        "item": "Skyr 0 %",
        "qty": 200,
        "unit": "g",
        "note": "nature"
      },
      {
        "item": "Graines de chia",
        "qty": 10,
        "unit": "g",
        "note": "sèches (~3,4 g fibres)"
      },
      {
        "item": "Pomme",
        "qty": 1,
        "unit": "pièce",
        "note": "moyenne, env. 150 g"
      },
      {
        "item": "Amandes",
        "qty": 15,
        "unit": "g",
        "note": "entières, nature non salées"
      }
    ],
    "steps": [
      "Laver la pomme et la couper en quartiers ou en dés (en conservant la peau pour les fibres). Verser le Skyr 0 % froid dans un bol.",
      "Incorporer ou parsemer les 10 g de graines de chia dans le Skyr 0 % (laisser reposer 5 min si vous préférez une texture plus onctueuse), puis ajouter les morceaux de pomme et les amandes entières."
    ],
    "storage": "Se conserve très bien à emporter dans un sac isotherme. Pomme entière : température ambiante. Skyr 0 % : jusqu'au moment de manger au réfrigérateur (4 °C) ou dans la limite de sa DLC ; amandes en petit sachet hermétique."
  },
  {
    "name": "Fromage blanc 0 %, banane et beurre de cacahuète",
    "macros": {
      "kcal": 290,
      "p": 24,
      "l": 6,
      "g": 35
    },
    "prepMin": 3,
    "ingredients": [
      {
        "item": "Fromage blanc 0 %",
        "qty": 250,
        "unit": "g",
        "note": "nature, lisse"
      },
      {
        "item": "Banane",
        "qty": 1,
        "unit": "pièce",
        "note": "petite, env. 100 g pelée"
      },
      {
        "item": "Beurre de cacahuète",
        "qty": 10,
        "unit": "g",
        "note": "100 % cacahuètes"
      },
      {
        "item": "Cannelle moulue",
        "qty": 0.5,
        "unit": "c. à c.",
        "note": "en finition"
      }
    ],
    "steps": [
      "Verser le fromage blanc 0 % bien frais dans un bol et couper la banane en rondelles régulières.",
      "Disposer les rondelles de banane, déposer le beurre de cacahuète en filet et saupoudrer de cannelle moulue."
    ],
    "storage": "Préparer minute pour éviter que la banane ne noircisse. Conserver le fromage blanc 0 % au réfrigérateur (4 °C) en pot fermé et la banane entière à température ambiante."
  },
  {
    "name": "Tartines cottage cheese, blanc de dinde et concombre",
    "macros": {
      "kcal": 307,
      "p": 25,
      "l": 7,
      "g": 36
    },
    "prepMin": 4,
    "ingredients": [
      {
        "item": "Pain complet",
        "qty": 2,
        "unit": "tranche",
        "note": "env. 35 g la tranche"
      },
      {
        "item": "Cottage cheese",
        "qty": 100,
        "unit": "g",
        "note": "égoutté légèrement"
      },
      {
        "item": "Blanc de dinde en tranches",
        "qty": 1,
        "unit": "tranche",
        "note": "env. 30 g, coupée en deux"
      },
      {
        "item": "Concombre",
        "qty": 60,
        "unit": "g",
        "note": "cru, en fines rondelles"
      }
    ],
    "steps": [
      "Toaster légèrement les 2 tranches de pain complet (env. 1 min 30 au grille-pain) pour une base croustillante. Tartiner chacune avec 50 g de cottage cheese.",
      "Déposer les demi-tranches de blanc de dinde et les rondelles de concombre. Assaisonner d'1 pincée de poivre noir moulu et d'1/2 c. à c. de ciboulette ou d'origan si désiré."
    ],
    "storage": "Monter juste avant consommation pour préserver le croustillant du pain. Cottage cheese, concombre coupé et dinde se conservent séparément 2 à 3 jours au réfrigérateur (4 °C)."
  },
  {
    "name": "Shaker protéiné vanille, fruits rouges et amandes",
    "macros": {
      "kcal": 274,
      "p": 28,
      "l": 10,
      "g": 18
    },
    "prepMin": 3,
    "ingredients": [
      {
        "item": "Whey protéine vanille",
        "qty": 25,
        "unit": "g",
        "note": "en poudre"
      },
      {
        "item": "Lait demi-écrémé",
        "qty": 150,
        "unit": "ml",
        "note": "froid, plus 50 ml d'eau fraîche"
      },
      {
        "item": "Fruits rouges",
        "qty": 80,
        "unit": "g",
        "note": "frais ou surgelés"
      },
      {
        "item": "Amandes",
        "qty": 12,
        "unit": "g",
        "note": "entières, à croquer à côté"
      }
    ],
    "steps": [
      "Verser le lait demi-écrémé froid et 50 ml d'eau dans un shaker (ou blender), ajouter la whey protéine vanille et secouer énergiquement 20 s (ou mixer 20 s directement avec les fruits rouges pour une texture smoothie).",
      "Servir bien frais accompagné des fruits rouges (si non mixés) et des amandes entières."
    ],
    "storage": "À boire de préférence juste après préparation. Peut se préparer à l'avance et se conserver 12 h maximum au réfrigérateur (4 °C) en bouteille hermétique ; secouer à nouveau avant de boire. Transporter la poudre sèche à part si transport sans froid."
  }
];

export const STARCH_KEYWORDS = ["riz", "pommes de terre", "patate", "quinoa", "pâte", "semoule"];

const CARB_SCALE_KEYWORDS = [
  "riz", "pommes de terre", "patate douce", "quinoa", "pâtes",
  "semoule", "flocons d'avoine", "haricots rouges", "tortilla", "pain complet", "miel"
];

const FAT_SCALE_KEYWORDS = [
  "huile d'olive", "lait de coco", "graines de sésame", "parmesan", "amandes", "beurre de cacahuète"
];

export function getActiveMenuRotation(rotationIdx) {
  const idx = Math.max(0, Math.floor(Number(rotationIdx) || 0));
  const aIdx = (idx * 2) % mainBatches.length;
  const bIdx = (idx * 2 + 1) % mainBatches.length;
  return {
    aIdx,
    bIdx,
    bfIdx: idx % breakfastRotations.length,
    snIdx: (idx + Math.floor(idx / 2)) % snackRotations.length,
    ordered: [
      { id: "A", days: "Lun–Mer (3 j)", ...mainBatches[aIdx] },
      { id: "B", days: "Jeu–Dim (4 j)", ...mainBatches[bIdx] }
    ],
    breakfast: breakfastRotations[idx % breakfastRotations.length],
    snack: snackRotations[(idx + Math.floor(idx / 2)) % snackRotations.length]
  };
}

export const BATCH_SLOTS = [
  { id: "a_lunch", lotIdx: 0, meal: "lunch", mult: 3 },
  { id: "a_dinner", lotIdx: 0, meal: "dinner", mult: 3 },
  { id: "b_lunch", lotIdx: 1, meal: "lunch", mult: 4 },
  { id: "b_dinner", lotIdx: 1, meal: "dinner", mult: 4 },
  { id: "breakfast", lotIdx: null, meal: "breakfast", mult: 7 },
  { id: "snack", lotIdx: null, meal: "snack", mult: 7 }
];

// Returns the known slot ids in canonical order, or null when nothing valid is selected.
export function normalizeBatchSelection(raw) {
  if (!Array.isArray(raw)) return null;
  const ids = BATCH_SLOTS.map(s => s.id).filter(id => raw.includes(id));
  return ids.length ? ids : null;
}

export function getBatchDishes(rot, selection) {
  return BATCH_SLOTS.filter(s => selection.includes(s.id)).map(s => ({
    ...s,
    recipe: s.lotIdx === null ? rot[s.meal] : rot.ordered[s.lotIdx][s.meal]
  }));
}

// Preparations are done one after the other while the cooking overlaps.
export function estimateBatchMinutes(dishes) {
  if (!dishes.length) return 0;
  const prep = dishes.reduce((sum, d) => sum + d.recipe.prepMin, 0);
  const cook = Math.max(...dishes.map(d => d.recipe.cookMin || 0));
  return Math.max(5, Math.round((prep + cook) / 5) * 5);
}

export function getIngredientCategory(itemName) {
  const low = String(itemName || "").toLowerCase();
  if (CARB_SCALE_KEYWORDS.some(kw => low.includes(kw))) return "carb";
  if (FAT_SCALE_KEYWORDS.some(kw => low.includes(kw))) return "fat";
  return "core";
}

export function getPhaseAdjustedQty(ing, phaseId) {
  const phase = getActivePhase(phaseId);
  const cat = getIngredientCategory(ing.item);
  const mult = cat === "carb" ? phase.carbMult : (cat === "fat" ? phase.fatMult : 1.0);
  const base = Number(ing.qty);
  if (!Number.isFinite(base) || base <= 0 || Math.abs(mult - 1.0) < 0.0001) return base;
  const raw = base * mult;
  if (ing.unit === "g" || ing.unit === "ml") {
    return base >= 25 ? Math.max(5, Math.round(raw / 5) * 5) : Math.max(1, Math.round(raw));
  }
  return Math.max(0.5, Math.round(raw * 2) / 2);
}

export function getScaledRecipeMacros(recipe, phaseId) {
  const phase = getActivePhase(phaseId);
  const m = recipe.macros;
  if (phase.id === "s1_s3") {
    return { kcal: Math.round(m.kcal), p: Math.round(m.p), l: Math.round(m.l), g: Math.round(m.g) };
  }
  const p = Math.round(m.p);
  const l = Math.max(1, Math.round(m.l * phase.fatMult));
  const g = Math.max(1, Math.round(m.g * phase.carbMult));
  return { kcal: p * 4 + l * 9 + g * 4, p, l, g };
}

export function summarizeIngredients(ings, phaseId) {
  return ings.map(i => `${i.item} (${formatQty(getPhaseAdjustedQty(i, phaseId), i.unit)})`).join(", ");
}

export function aggregateIngredients(groups, phaseId) {
  const map = new Map();
  groups.forEach(({ ingredients, mult }) => {
    ingredients.forEach(ing => {
      const key = `${ing.item.trim().toLowerCase()}|${ing.unit}`;
      const prev = map.get(key);
      const addQty = getPhaseAdjustedQty(ing, phaseId) * mult;
      if (prev) {
        prev.qty += addQty;
      } else {
        map.set(key, { item: ing.item.trim(), qty: addQty, unit: ing.unit });
      }
    });
  });
  return Array.from(map.values()).map(entry => `${entry.item} : ${formatQty(entry.qty, entry.unit)}`);
}

export function dishHasTuna(dish) {
  if (!dish) return false;
  if (String(dish.title || "").toLowerCase().includes("thon")) return true;
  return Array.isArray(dish.ingredients) && dish.ingredients.some(i => String(i.item || "").toLowerCase().includes("thon"));
}

export function getIngredientCookInfo(itemName, recipe) {
  const low = String(itemName || "").toLowerCase();
  const title = String((recipe && (recipe.title || recipe.name)) || "").toLowerCase();
  const tempC = (recipe && typeof recipe.tempC === "number") ? recipe.tempC : null;

  // Féculents & bases longues
  if (low.includes("riz basmati")) return { method: "Casserole (à couvert, feu très doux)", duration: "11 min + 5 min repos", tempC: null };
  if (low.includes("riz complet")) return { method: "Casserole (à couvert, feu doux)", duration: "25–30 min + 5 min repos", tempC: null };
  if (low.includes("pommes de terre")) return { method: "Four (plaque)", duration: "27–33 min (15 + 12–18 min)", tempC: 200 };
  if (low.includes("patate douce")) return { method: "Four (plaque, retourner à 15 min)", duration: "25–30 min", tempC: 200 };
  if (low.includes("quinoa")) return { method: "Casserole (à couvert, feu doux)", duration: "12–15 min + 5 min repos", tempC: null };
  if (low.includes("pâtes complètes")) return { method: "Casserole (eau bouillante)", duration: "9–11 min (al dente)", tempC: null };
  if (low.includes("semoule complète")) return { method: "Bol couvert (bouillon chaud)", duration: "5 min", tempC: null };

  // Protéines
  if (low.includes("blanc de poulet")) {
    return title.includes("curry")
      ? { method: "Poêle (saisi + mijoté)", duration: "12–14 min", tempC: null }
      : { method: "Poêle (feu moyen-vif)", duration: "7–8 min", tempC: null };
  }
  if (low.includes("filet mignon de porc")) return { method: "Four (plaque)", duration: "12–18 min (+ 3 min repos)", tempC: 200 };
  if (low.includes("blanc de dinde") && !low.includes("en tranches")) return { method: "Poêle (feu moyen-vif)", duration: "5–6 min", tempC: null };
  if (low.includes("filet de dinde")) return { method: "Poêle (saisi + sauce)", duration: "7–9 min", tempC: null };
  if (low.includes("steak haché de bœuf")) return { method: "Sauteuse (saisi + mijoté)", duration: "15–16 min", tempC: null };
  if (low.includes("bœuf haché")) return { method: "Poêle profonde (saisi + mijoté)", duration: "20–24 min", tempC: null };
  if (low.includes("thon au naturel")) return { method: "Sans cuisson (égoutté)", duration: "0 min", tempC: null };

  // Légumes cuits & accompagnements
  if (low.includes("brocoli") || low.includes("asperges vertes")) return { method: "Vapeur", duration: "6–7 min", tempC: null };
  if (low.includes("haricots verts")) {
    return title.includes("curry")
      ? { method: "Casserole (eau bouillante)", duration: "7–9 min", tempC: null }
      : { method: "Casserole (eau bouillante)", duration: "5–7 min", tempC: null };
  }
  if (low.includes("courgette")) return { method: "Four (plaque, retourner à mi-cuisson)", duration: "15–18 min", tempC: 200 };
  if (low.includes("edamame")) return { method: "Casserole (eau bouillante)", duration: "4–5 min", tempC: null };
  if (low.includes("poivron rouge") || low.includes("poivron jaune")) {
    if (tempC === 210) return { method: "Four (plaque, remuer à 10 min)", duration: "18–22 min", tempC: 210 };
    if (title.includes("fajitas")) return { method: "Poêle (feu vif)", duration: "5 min", tempC: null };
    return { method: "Sauteuse (feu moyen)", duration: "4 min", tempC: null };
  }
  if (low.includes("épinards")) return { method: "Poêle (fin de cuisson)", duration: "2 min", tempC: null };
  if (low.includes("haricots rouges")) return { method: "Sauteuse (mijoté doux)", duration: "10–12 min", tempC: null };
  if (low.includes("carotte")) return { method: "Poêle (feu moyen)", duration: "4 min", tempC: null };
  if (low.includes("oignon rouge") || low === "oignon") {
    if (title.includes("fajitas")) return { method: "Poêle (feu vif)", duration: "5 min", tempC: null };
    if (title.includes("curry")) return { method: "Poêle (feu moyen-vif)", duration: "3 min", tempC: null };
    return { method: "Poêle / sauteuse", duration: "4 min", tempC: null };
  }
  if (low.includes("tortilla complète")) return { method: "Poêle à sec (au service)", duration: "20 s / face", tempC: null };

  // Petits-déjeuners cuits
  if (low.includes("œuf") && title.includes("omelette")) return { method: "Poêle (feu moyen-doux)", duration: "3–4 min", tempC: null };
  if (low.includes("flocons d'avoine") && title.includes("porridge")) return { method: "Casserole (feu doux)", duration: "4–5 min", tempC: null };
  if (low.includes("pain complet") && (title.includes("omelette") || title.includes("tartines"))) return { method: "Grille-pain", duration: "1–2 min", tempC: null };
  return null;
}
