import type {
  AppDataSnapshot,
  Household,
  HouseholdInvitation,
  HouseholdMember,
  MealPlanEntry,
  PantryItem,
  Recipe,
  ShoppingHistoryItem,
  ShoppingItem,
  Tag,
  UserProfile,
} from '../types';
import { getWeekDays } from '../utils/dates';
import {
  canonicalizeSingleName,
  inferShoppingCategory,
  normalizeIngredientsList,
} from './ingredients';

export const DEMO_USERS: UserProfile[] = [
  {
    id: 'demo-user-thomas',
    email: 'thomas@exemple.fr',
    fullName: 'Thomas',
  },
  {
    id: 'demo-user-camille',
    email: 'camille@exemple.fr',
    fullName: 'Camille',
  },
];

const HOUSEHOLD_ID = 'demo-household-1';

export function createInitialDemoSnapshot(): AppDataSnapshot {
  const now = new Date();
  const nowIso = now.toISOString();

  const currentWeek = getWeekDays(0, now);
  const prevWeek = getWeekDays(-1, now);
  const nextWeek = getWeekDays(1, now);

  const households: Household[] = [
    {
      id: HOUSEHOLD_ID,
      name: 'Chez Thomas & Camille',
      createdBy: DEMO_USERS[0].id,
      createdAt: nowIso,
    },
  ];

  const members: HouseholdMember[] = [
    {
      householdId: HOUSEHOLD_ID,
      userId: DEMO_USERS[0].id,
      email: DEMO_USERS[0].email,
      fullName: DEMO_USERS[0].fullName,
      role: 'owner',
      joinedAt: nowIso,
    },
    {
      householdId: HOUSEHOLD_ID,
      userId: DEMO_USERS[1].id,
      email: DEMO_USERS[1].email,
      fullName: DEMO_USERS[1].fullName,
      role: 'member',
      joinedAt: nowIso,
    },
  ];

  const invitations: HouseholdInvitation[] = [
    {
      id: 'demo-inv-1',
      householdId: HOUSEHOLD_ID,
      invitedEmail: 'alex.martin@exemple.fr',
      invitedBy: DEMO_USERS[0].id,
      status: 'pending',
      createdAt: nowIso,
    },
  ];

  const tags: Tag[] = [
    { id: 'tag-rapide', householdId: HOUSEHOLD_ID, name: 'Rapide', color: '#D95D39' },
    { id: 'tag-vege', householdId: HOUSEHOLD_ID, name: 'Végé', color: '#588157' },
    { id: 'tag-reconfort', householdId: HOUSEHOLD_ID, name: 'Réconfort', color: '#BC6C25' },
    { id: 'tag-batch', householdId: HOUSEHOLD_ID, name: 'Batch', color: '#6D597A' },
    { id: 'tag-leger', householdId: HOUSEHOLD_ID, name: 'Léger', color: '#3D7A80' },
    { id: 'tag-weekend', householdId: HOUSEHOLD_ID, name: 'Week-end', color: '#B56576' },
  ];

  const recipes: Recipe[] = [
    {
      id: 'rec-risotto',
      householdId: HOUSEHOLD_ID,
      title: 'Risotto crémeux aux champignons & parmesan',
      description:
        'Un risotto fondant parfumé au vin blanc sec, garni de champignons dorés au beurre et de parmesan affiné.',
      servings: 4,
      prepTime: 15,
      cookTime: 25,
      ingredients: normalizeIngredientsList([
        { id: 'ing-ris-1', name: 'riz arborio', quantity: 320, unit: 'g' },
        { id: 'ing-ris-2', name: 'champignons de Paris', quantity: 400, unit: 'g', prep_note: 'émincé' },
        { id: 'ing-ris-3', name: 'parmesan', quantity: 80, unit: 'g', prep_note: 'râpé' },
        { id: 'ing-ris-4', name: 'bouillon de légumes', quantity: 1, unit: 'L' },
        { id: 'ing-ris-5', name: 'vin blanc sec', quantity: 12, unit: 'cl' },
        { id: 'ing-ris-6', name: 'échalotes', quantity: 2, unit: 'pièces', prep_note: 'ciselé' },
        { id: 'ing-ris-7', name: 'beurre demi-sel', quantity: 40, unit: 'g' },
      ]),
      steps: [
        'Nettoyer et émincer les champignons, puis les faire revenir vivement dans une noisette de beurre jusqu’à belle coloration. Réserver.',
        'Dans une sauteuse, faire suer les échalotes ciselées avec un filet d’huile d’olive, puis nacrer le riz arborio pendant 2 minutes.',
        'Déglacer au vin blanc sec et laisser évaporer complètement en remuant.',
        'Ajouter le bouillon chaud louche par louche en mélangeant régulièrement pendant 18 minutes jusqu’à ce que le riz soit al dente et crémeux.',
        'Hors du feu, incorporer le beurre restant, le parmesan râpé et les champignons poêlés. Servir immédiatement.',
      ],
      tagIds: ['tag-vege', 'tag-reconfort'],
      rating: 5,
      accentColor: '#F3E5DC',
      emoji: '🍄',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'rec-poulet',
      householdId: HOUSEHOLD_ID,
      title: 'Poulet rôti au citron, ail & thym',
      description:
        'Un grand classique du dimanche à la peau bien croustillante, parfumé au citron confit et aux gousses d’ail en chemise.',
      servings: 4,
      prepTime: 15,
      cookTime: 60,
      ingredients: normalizeIngredientsList([
        { id: 'ing-pou-1', name: 'poulet fermier', quantity: 1.4, unit: 'kg' },
        { id: 'ing-pou-2', name: 'citrons', quantity: 2, unit: 'pièces' },
        { id: 'ing-pou-3', name: 'ail', quantity: 6, unit: 'gousses' },
        { id: 'ing-pou-4', name: 'thym frais', quantity: 4, unit: 'brins' },
        { id: 'ing-pou-5', name: 'pommes de terre grenaille', quantity: 700, unit: 'g' },
        { id: 'ing-pou-6', name: "huile d'olive", quantity: 3, unit: 'c. à s.', pantry_assumed: true },
        { id: 'ing-pou-7', name: 'sel', quantity: null, unit: 'au goût', pantry_assumed: true },
        { id: 'ing-pou-8', name: 'poivre', quantity: null, unit: 'au goût', pantry_assumed: true },
      ]),
      steps: [
        'Préchauffer le four à 200 °C. Glisser un citron coupé en deux, 2 gousses d’ail et le thym à l’intérieur du poulet.',
        'Déposer le poulet dans un grand plat avec les pommes de terre grenaille, les gousses d’ail restantes et le second citron en quartiers.',
        'Arroser d’huile d’olive, masser la peau et assaisonner généreusement de fleur de sel et de poivre.',
        'Enfourner 1 heure en arrosant le poulet avec son jus toutes les 20 minutes pour obtenir une peau dorée.',
        'Laisser reposer 10 minutes sous une feuille de papier cuisson avant de découper.',
      ],
      tagIds: ['tag-weekend', 'tag-reconfort'],
      rating: 5,
      accentColor: '#F8ECD4',
      emoji: '🍋',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'rec-shakshuka',
      householdId: HOUSEHOLD_ID,
      title: 'Shakshuka épicée aux poivrons & feta',
      description:
        'Œufs pochés dans une compotée de tomates, poivrons rouges et cumin, terminés avec de la feta émiettée.',
      servings: 2,
      prepTime: 10,
      cookTime: 20,
      ingredients: normalizeIngredientsList([
        { id: 'ing-sha-1', name: 'œufs', quantity: 4, unit: 'pièces' },
        { id: 'ing-sha-2', name: 'tomates', quantity: 400, unit: 'g', prep_note: 'concassé' },
        { id: 'ing-sha-3', name: 'poivron rouge', quantity: 1, unit: 'pièces' },
        { id: 'ing-sha-4', name: 'oignons', quantity: 1, unit: 'pièces', prep_note: 'émincé' },
        { id: 'ing-sha-5', name: 'feta', quantity: 80, unit: 'g', prep_note: 'émietté' },
        { id: 'ing-sha-6', name: 'cumin', quantity: 1, unit: 'c. à c.', prep_note: 'moulu', pantry_assumed: true },
        { id: 'ing-sha-7', name: 'pain au levain', quantity: 4, unit: 'tranches' },
      ]),
      steps: [
        'Faire revenir l’oignon émincé et le poivron coupé en lanières dans un filet d’huile d’olive pendant 7 minutes.',
        'Ajouter le cumin, une pincée de piment d’Espelette et les tomates concassées, puis laisser mijoter 10 minutes.',
        'Creuser quatre petits puits dans la sauce et y casser les œufs délicatement.',
        'Couvrir et cuire 4 à 5 minutes jusqu’à ce que les blancs soient pris et les jaunes encore coulants.',
        'Parsemer de feta émiettée et servir directement dans la poêle avec le pain au levain grillé.',
      ],
      tagIds: ['tag-rapide', 'tag-vege'],
      rating: 4,
      accentColor: '#F7DFD8',
      emoji: '🍳',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'rec-pates-courgettes',
      householdId: HOUSEHOLD_ID,
      title: 'Pâtes au pesto de courgettes & pignons',
      description:
        'Une sauce onctueuse aux courgettes poêlées, basilic frais, parmesan et pignons toastés, prête en 20 minutes.',
      servings: 2,
      prepTime: 10,
      cookTime: 12,
      ingredients: normalizeIngredientsList([
        { id: 'ing-pat-1', name: 'pâtes fusilli', quantity: 220, unit: 'g' },
        { id: 'ing-pat-2', name: 'courgettes', quantity: 2, unit: 'pièces', prep_note: 'en dés' },
        { id: 'ing-pat-3', name: 'basilic frais', quantity: 1, unit: 'bouquets' },
        { id: 'ing-pat-4', name: 'pignons de pin', quantity: 30, unit: 'g', prep_note: 'grillé' },
        { id: 'ing-pat-5', name: 'parmesan', quantity: 50, unit: 'g', prep_note: 'râpé' },
        { id: 'ing-pat-6', name: 'ail', quantity: 1, unit: 'gousses', prep_note: 'haché' },
      ]),
      steps: [
        'Cuire les pâtes dans un grand volume d’eau bouillante salée selon le temps indiqué, en gardant une louche d’eau de cuisson.',
        'Couper les courgettes en dés et les faire dorer 8 minutes à la poêle avec l’ail haché et un filet d’huile d’olive.',
        'Torréfier rapidement les pignons de pin à sec dans une petite poêle.',
        'Mixer les courgettes avec le basilic, le parmesan, la moitié des pignons et un peu d’eau de cuisson pour obtenir un pesto velouté.',
        'Mélanger les pâtes chaudes avec le pesto et garnir du reste de pignons grillés.',
      ],
      tagIds: ['tag-rapide', 'tag-vege', 'tag-leger'],
      rating: 4,
      accentColor: '#E4EFE4',
      emoji: '🍝',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'rec-saumon',
      householdId: HOUSEHOLD_ID,
      title: 'Saumon glacé teriyaki & riz jasmin',
      description:
        'Filets de saumon caramélisés au soja, miel et gingembre frais, servis sur un lit de riz jasmin parfumé.',
      servings: 2,
      prepTime: 10,
      cookTime: 15,
      ingredients: normalizeIngredientsList([
        { id: 'ing-sau-1', name: 'filets de saumon', quantity: 2, unit: 'pièces' },
        { id: 'ing-sau-2', name: 'riz jasmin', quantity: 160, unit: 'g' },
        { id: 'ing-sau-3', name: 'sauce soja', quantity: 3, unit: 'c. à s.', pantry_assumed: true },
        { id: 'ing-sau-4', name: 'miel', quantity: 1.5, unit: 'c. à s.', pantry_assumed: true },
        { id: 'ing-sau-5', name: 'gingembre frais', quantity: 15, unit: 'g', prep_note: 'râpé' },
        { id: 'ing-sau-6', name: 'brocoli', quantity: 250, unit: 'g', prep_note: 'en fleurettes' },
      ]),
      steps: [
        'Rincer le riz jasmin et le cuire à couvert dans 1,5 fois son volume d’eau pendant 12 minutes.',
        'Mélanger la sauce soja, le miel, le gingembre râpé et une cuillère à soupe d’eau.',
        'Cuire les fleurettes de brocoli à la vapeur pendant 5 minutes pour les garder croquantes.',
        'Saisir les filets de saumon côté peau 3 minutes, retourner, verser la sauce teriyaki et napper 3 minutes jusqu’à glaçage brillant.',
        'Dresser dans deux bols avec le riz, le saumon laqué et les brocolis.',
      ],
      tagIds: ['tag-rapide', 'tag-leger'],
      rating: 5,
      accentColor: '#F6E3DC',
      emoji: '🐟',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'rec-tarte-tomates',
      householdId: HOUSEHOLD_ID,
      title: 'Tarte fine tomates anciennes & moutarde',
      description:
        'Pâte feuilletée croustillante tapissée de moutarde à l’ancienne, tomates juteuses et herbes de Provence.',
      servings: 4,
      prepTime: 15,
      cookTime: 30,
      ingredients: normalizeIngredientsList([
        { id: 'ing-tar-1', name: 'pâte feuilletée pur beurre', quantity: 1, unit: 'rouleaux' },
        { id: 'ing-tar-2', name: 'tomates anciennes', quantity: 600, unit: 'g', prep_note: 'en tranches' },
        { id: 'ing-tar-3', name: "moutarde à l'ancienne", quantity: 3, unit: 'c. à s.', pantry_assumed: true },
        { id: 'ing-tar-4', name: 'chèvre frais', quantity: 100, unit: 'g' },
        {
          id: 'ing-tar-5',
          name: 'basilic frais',
          quantity: 0.5,
          unit: 'bouquets',
          optional: true,
          alternative_name: 'herbes de Provence',
        },
        { id: 'ing-tar-6', name: "huile d'olive", quantity: 2, unit: 'c. à s.', pantry_assumed: true },
      ]),
      steps: [
        'Préchauffer le four à 200 °C. Dérouler la pâte feuilletée sur une plaque et piquer le fond à la fourchette.',
        'Étaler la moutarde à l’ancienne uniformément en laissant 1,5 cm de bord libre.',
        'Couper les tomates en tranches régulières, les éponger légèrement puis les disposer en rosace.',
        'Parsemer de chèvre frais, arroser d’huile d’olive et enfourner 28 à 30 minutes jusqu’à ce que la pâte soit bien dorée.',
        'Ajouter les feuilles de basilic frais à la sortie du four et servir avec une salade verte.',
      ],
      tagIds: ['tag-vege', 'tag-weekend'],
      rating: 4,
      accentColor: '#F8DFD4',
      emoji: '🍅',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'rec-curry-pois-chiches',
      householdId: HOUSEHOLD_ID,
      title: 'Curry doux de pois chiches & lait de coco',
      description:
        'Un mijoté parfumé et généreux au lait de coco, épinards frais et épices douces, idéal en batch cooking.',
      servings: 4,
      prepTime: 10,
      cookTime: 25,
      ingredients: normalizeIngredientsList([
        { id: 'ing-cur-1', name: 'pois chiches', quantity: 500, unit: 'g', prep_note: 'égoutté' },
        { id: 'ing-cur-2', name: 'lait de coco', quantity: 400, unit: 'ml' },
        { id: 'ing-cur-3', name: 'tomates', quantity: 250, unit: 'g', prep_note: 'concassé' },
        { id: 'ing-cur-4', name: "pousses d'épinards", quantity: 150, unit: 'g' },
        { id: 'ing-cur-5', name: 'oignons', quantity: 1, unit: 'pièces', prep_note: 'ciselé' },
        { id: 'ing-cur-6', name: 'curry', quantity: 2, unit: 'c. à c.', pantry_assumed: true },
        { id: 'ing-cur-7', name: 'riz basmati', quantity: 280, unit: 'g' },
      ]),
      steps: [
        'Faire revenir l’oignon ciselé dans une cocotte avec un filet d’huile pendant 5 minutes.',
        'Ajouter le curry en poudre et torréfier 1 minute pour libérer les arômes.',
        'Verser les pois chiches égouttés, les tomates concassées et le lait de coco. Laisser mijoter 18 minutes à feu doux.',
        'Incorporer les pousses d’épinards en fin de cuisson jusqu’à ce qu’elles tombent délicatement.',
        'Servir bien chaud avec le riz basmati vapeur.',
      ],
      tagIds: ['tag-vege', 'tag-batch', 'tag-reconfort'],
      rating: 5,
      accentColor: '#F5E7CE',
      emoji: '🍛',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'rec-bowl-halloumi',
      householdId: HOUSEHOLD_ID,
      title: 'Bowl méditerranéen halloumi grillé',
      description:
        'Quinoa moelleux, halloumi doré à la poêle, tomates cerises, concombre croquant et sauce yaourt citronnée.',
      servings: 2,
      prepTime: 15,
      cookTime: 15,
      ingredients: normalizeIngredientsList([
        { id: 'ing-bow-1', name: 'halloumi', quantity: 200, unit: 'g', prep_note: 'en tranches' },
        { id: 'ing-bow-2', name: 'quinoa', quantity: 140, unit: 'g' },
        { id: 'ing-bow-3', name: 'tomates cerises', quantity: 200, unit: 'g', prep_note: 'coupé en deux' },
        { id: 'ing-bow-4', name: 'avocats', quantity: 1, unit: 'pièces' },
        { id: 'ing-bow-5', name: 'concombre', quantity: 0.5, unit: 'pièces' },
        { id: 'ing-bow-6', name: 'citrons', quantity: 1, unit: 'pièces' },
      ]),
      steps: [
        'Rincer le quinoa et le cuire 12 minutes dans de l’eau bouillante salée, puis égoutter.',
        'Couper les tomates cerises en deux, le concombre en demi-lunes et l’avocat en tranches.',
        'Trancher le halloumi et le faire griller 2 minutes par face dans une poêle bien chaude jusqu’à obtenir une croûte dorée.',
        'Composer les bols avec le quinoa tiède, les crudités et le halloumi encore chaud.',
        'Arroser de jus de citron frais et d’un filet d’huile d’olive avant de déguster.',
      ],
      tagIds: ['tag-rapide', 'tag-vege', 'tag-leger'],
      rating: 4,
      accentColor: '#E3EFE9',
      emoji: '🥗',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const mealPlans: MealPlanEntry[] = [
    // Previous week (-1): 3 archived meals
    {
      id: 'mp-prev-1',
      householdId: HOUSEHOLD_ID,
      plannedDate: prevWeek[1].iso, // Mardi S-1
      mealSlot: 'soir',
      recipeId: 'rec-curry-pois-chiches',
      position: 0,
      createdAt: nowIso,
    },
    {
      id: 'mp-prev-2',
      householdId: HOUSEHOLD_ID,
      plannedDate: prevWeek[3].iso, // Jeudi S-1
      mealSlot: 'soir',
      recipeId: 'rec-pates-courgettes',
      position: 0,
      createdAt: nowIso,
    },
    {
      id: 'mp-prev-3',
      householdId: HOUSEHOLD_ID,
      plannedDate: prevWeek[6].iso, // Dimanche S-1
      mealSlot: 'midi',
      recipeId: 'rec-poulet',
      position: 0,
      createdAt: nowIso,
    },

    // Current week (0): 6 meals
    {
      id: 'mp-cur-1',
      householdId: HOUSEHOLD_ID,
      plannedDate: currentWeek[0].iso, // Lundi
      mealSlot: 'soir',
      recipeId: 'rec-pates-courgettes',
      position: 0,
      createdAt: nowIso,
    },
    {
      id: 'mp-cur-2',
      householdId: HOUSEHOLD_ID,
      plannedDate: currentWeek[1].iso, // Mardi
      mealSlot: 'soir',
      recipeId: 'rec-saumon',
      position: 0,
      createdAt: nowIso,
    },
    {
      id: 'mp-cur-3',
      householdId: HOUSEHOLD_ID,
      plannedDate: currentWeek[2].iso, // Mercredi
      mealSlot: 'midi',
      recipeId: 'rec-bowl-halloumi',
      position: 0,
      createdAt: nowIso,
    },
    {
      id: 'mp-cur-4',
      householdId: HOUSEHOLD_ID,
      plannedDate: currentWeek[3].iso, // Jeudi
      mealSlot: 'soir',
      recipeId: 'rec-risotto',
      servingsOverride: 2,
      position: 0,
      createdAt: nowIso,
    },
    {
      id: 'mp-cur-5',
      householdId: HOUSEHOLD_ID,
      plannedDate: currentWeek[4].iso, // Vendredi
      mealSlot: 'soir',
      recipeId: 'rec-shakshuka',
      position: 0,
      createdAt: nowIso,
    },
    {
      id: 'mp-cur-6',
      householdId: HOUSEHOLD_ID,
      plannedDate: currentWeek[6].iso, // Dimanche
      mealSlot: 'midi',
      recipeId: 'rec-poulet',
      position: 0,
      createdAt: nowIso,
    },

    // Next week (+1): 2 upcoming meals
    {
      id: 'mp-next-1',
      householdId: HOUSEHOLD_ID,
      plannedDate: nextWeek[0].iso, // Lundi S+1
      mealSlot: 'soir',
      recipeId: 'rec-curry-pois-chiches',
      position: 0,
      createdAt: nowIso,
    },
    {
      id: 'mp-next-2',
      householdId: HOUSEHOLD_ID,
      plannedDate: nextWeek[2].iso, // Mercredi S+1
      mealSlot: 'soir',
      recipeId: 'rec-tarte-tomates',
      position: 0,
      createdAt: nowIso,
    },
  ];

  // Empty by default: never invent pantry stock without user confirmation.
  const pantryItems: PantryItem[] = [];

  const makeSeedShoppingItem = (params: {
    id: string;
    name: string;
    quantity: string;
    checked: boolean;
    neededQuantity?: number | null;
    neededUnit?: string | null;
  }): ShoppingItem => {
    const { canonicalName } = canonicalizeSingleName(params.name);
    return {
      id: params.id,
      householdId: HOUSEHOLD_ID,
      name: params.name,
      quantity: params.quantity,
      checked: params.checked,
      createdAt: nowIso,
      updatedAt: nowIso,
      archivedAt: null,
      canonicalName,
      prepNotes: [],
      sources: [],
      availability: 'a_acheter',
      pantryItemId: null,
      neededQuantity: params.neededQuantity ?? null,
      neededUnit: params.neededUnit ?? null,
      forcedToBuy: false,
      category: inferShoppingCategory(canonicalName),
    };
  };

  const shoppingItems: ShoppingItem[] = [
    makeSeedShoppingItem({
      id: 'shop-1',
      name: 'Parmesan',
      quantity: '150 g',
      checked: false,
      neededQuantity: 150,
      neededUnit: 'g',
    }),
    makeSeedShoppingItem({
      id: 'shop-2',
      name: 'Champignons de Paris',
      quantity: '400 g',
      checked: false,
      neededQuantity: 400,
      neededUnit: 'g',
    }),
    makeSeedShoppingItem({
      id: 'shop-3',
      name: 'Filets de saumon',
      quantity: '2 pièces',
      checked: false,
      neededQuantity: 2,
      neededUnit: 'pièces',
    }),
    makeSeedShoppingItem({
      id: 'shop-4',
      name: 'Pain au levain',
      quantity: '1 miche',
      checked: false,
      neededQuantity: 1,
      neededUnit: 'miche',
    }),
    makeSeedShoppingItem({
      id: 'shop-5',
      name: 'Citrons',
      quantity: '3 pièces',
      checked: true,
      neededQuantity: 3,
      neededUnit: 'pièces',
    }),
    makeSeedShoppingItem({
      id: 'shop-6',
      name: 'Œufs',
      quantity: '6 pièces',
      checked: true,
      neededQuantity: 6,
      neededUnit: 'pièces',
    }),
  ];

  const historyNames: Array<[string, number]> = [
    ['Parmesan', 14],
    ['Crème fraîche', 9],
    ['Œufs', 16],
    ['Citrons', 12],
    ['Ail', 15],
    ['Oignons', 13],
    ['Tomates cerises', 10],
    ['Lait de coco', 7],
    ["Huile d'olive", 11],
    ['Beurre demi-sel', 14],
    ['Pâtes fusilli', 8],
    ['Riz jasmin', 9],
    ['Champignons de Paris', 8],
    ['Courgettes', 10],
    ['Feta', 7],
    ['Pois chiches', 6],
    ['Filets de saumon', 6],
    ['Blancs de poulet', 8],
    ['Basilic frais', 9],
    ["Moutarde à l'ancienne", 5],
    ['Pain au levain', 11],
    ['Avocats', 7],
  ];

  const shoppingHistory: ShoppingHistoryItem[] = historyNames.map(([name, useCount], idx) => ({
    id: `hist-${idx + 1}`,
    householdId: HOUSEHOLD_ID,
    name,
    useCount,
    lastUsedAt: nowIso,
  }));

  return {
    households,
    activeHouseholdId: HOUSEHOLD_ID,
    members,
    invitations,
    tags,
    recipes,
    mealPlans,
    pantryItems,
    shoppingItems,
    shoppingHistory,
  };
}
