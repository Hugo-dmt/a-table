import type {
  ActiveTab,
  Household,
  HouseholdInvitation,
  HouseholdMember,
  MealPlanEntry,
  MealSlot,
  PantryItem,
  PantryStatus,
  Recipe,
  ShoppingHistoryItem,
  ShoppingItem,
  Tag,
  UserProfile,
} from '../types';

export interface PantryItemInput {
  name: string;
  quantity?: number | null;
  unit?: string | null;
  quantityLabel?: string | null;
  status?: PantryStatus;
  isStaple?: boolean;
}

export interface RecipeShoppingSource {
  recipe: Recipe;
  targetServings: number;
}

export interface ShoppingGenerationResult {
  toBuyCount: number;
  inPantryCount: number;
  totalProcessed: number;
}

export interface AppContextValue {
  // Mode & Auth
  isSupabaseMode: boolean;
  loading: boolean;
  user: UserProfile | null;
  demoUsers: UserProfile[];
  signInWithGoogle: () => Promise<void>;
  signInWithMagicLink: (email: string) => Promise<{ error?: string }>;
  signInWithEmail: (
    email: string,
    password: string
  ) => Promise<{ error?: string }>;
  signUpWithEmail: (
    email: string,
    password: string,
    fullName?: string
  ) => Promise<{ error?: string; needsConfirmation?: boolean }>;
  signOut: () => Promise<void>;
  switchDemoUser: (userId: string) => void;

  // Navigation
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;

  // Toast feedback
  toast: { message: string; undo?: () => void } | null;
  showToast: (message: string, undo?: () => void) => void;
  dismissToast: () => void;

  // Households
  households: Household[];
  activeHousehold: Household | null;
  members: HouseholdMember[];
  invitations: HouseholdInvitation[];
  selectHousehold: (householdId: string) => void;
  createHousehold: (name: string) => Promise<void>;
  inviteByEmail: (email: string) => Promise<{ error?: string }>;
  revokeInvitation: (invitationId: string) => Promise<void>;
  acceptInvitationDemo: (invitationId: string) => Promise<void>;

  // Tags (scoped to activeHousehold)
  tags: Tag[];
  createTag: (name: string, color: string) => Promise<Tag | null>;
  deleteTag: (tagId: string) => Promise<void>;

  // Recipes (scoped to activeHousehold)
  recipes: Recipe[];
  createRecipe: (
    data: Omit<Recipe, 'id' | 'householdId' | 'createdAt' | 'updatedAt'>
  ) => Promise<Recipe | null>;
  updateRecipe: (
    recipeId: string,
    patch: Partial<Omit<Recipe, 'id' | 'householdId' | 'createdAt'>>
  ) => Promise<void>;
  deleteRecipe: (recipeId: string) => Promise<void>;
  rateRecipe: (recipeId: string, rating: number) => Promise<void>;

  // Meal Plans (scoped to activeHousehold, auto-pruned beyond -4 weeks)
  mealPlans: MealPlanEntry[];
  addMealPlan: (
    plannedDate: string,
    recipeId: string,
    mealSlot: MealSlot,
    servingsOverride?: number
  ) => Promise<void>;
  moveMealPlan: (
    entryId: string,
    newDate: string,
    newSlot: MealSlot
  ) => Promise<void>;
  removeMealPlan: (entryId: string) => Promise<void>;

  // Pantry ("Ma couisine", scoped to activeHousehold)
  pantryItems: PantryItem[];
  upsertPantryItem: (input: PantryItemInput) => Promise<PantryItem | null>;
  updatePantryItem: (
    itemId: string,
    patch: Partial<Omit<PantryItem, 'id' | 'householdId' | 'createdAt'>>
  ) => Promise<void>;
  deletePantryItem: (itemId: string) => Promise<void>;
  confirmPantryItem: (itemId: string) => Promise<void>;
  confirmSuggestedStaples: (names: string[]) => Promise<number>;

  // Shopping List & Autocomplete History (scoped to activeHousehold)
  shoppingItems: ShoppingItem[];
  shoppingHistory: ShoppingHistoryItem[];
  addShoppingItem: (name: string, quantity?: string) => Promise<void>;
  addRecipeIngredientsToShopping: (
    recipe: Recipe,
    targetServings: number
  ) => Promise<number>;
  addRecipesToShopping: (
    sources: RecipeShoppingSource[]
  ) => Promise<ShoppingGenerationResult>;
  toggleShoppingItem: (itemId: string) => Promise<void>;
  validateShoppingItem: (itemId: string) => Promise<void>;
  addMissingIngredientsToCart: (itemIds: string[]) => Promise<void>;
  togglePendingIngredientInCart: (itemId: string) => Promise<void>;
  deleteShoppingItem: (itemId: string) => Promise<void>;
  clearCheckedShoppingItems: () => Promise<void>;

  // Shopping <-> Pantry actions on "Déjà en cuisine" items
  moveShoppingItemToBuy: (itemId: string) => Promise<void>;
  markShoppingItemOutOfStock: (itemId: string) => Promise<void>;
  markShoppingItemRunningLow: (itemId: string) => Promise<void>;
  confirmShoppingItemInPantry: (itemId: string) => Promise<void>;
}
