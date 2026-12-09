export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl?: string;
}

export interface Household {
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
}

export interface HouseholdMember {
  householdId: string;
  userId: string;
  email: string;
  fullName: string;
  role: 'owner' | 'member';
  joinedAt: string;
}

export interface HouseholdInvitation {
  id: string;
  householdId: string;
  invitedEmail: string;
  invitedBy: string;
  status: 'pending' | 'accepted' | 'revoked';
  createdAt: string;
}

export interface Tag {
  id: string;
  householdId: string;
  name: string;
  color: string;
}

export interface Ingredient {
  id: string;
  name: string;
  quantity: number | null; // null for "au goût" / "une pincée"
  unit: string;
  prep_note?: string | null;
  optional?: boolean;
  alternative_name?: string | null;
  pantry_assumed?: boolean;
}

export interface Recipe {
  id: string;
  householdId: string;
  title: string;
  description: string;
  servings: number; // default servings stored in DB
  prepTime: number; // minutes
  cookTime: number; // minutes
  ingredients: Ingredient[];
  steps: string[];
  tagIds: string[];
  rating: number | null; // 1 to 5, per household
  accentColor: string;
  emoji: string;
  createdAt: string;
  updatedAt: string;
}

export type MealSlot = 'midi' | 'soir';

export interface MealPlanEntry {
  id: string;
  householdId: string;
  plannedDate: string; // YYYY-MM-DD
  mealSlot: MealSlot;
  recipeId: string;
  servingsOverride?: number;
  position: number;
  createdAt: string;
}

export type PantryStatus = 'dispo' | 'bientot_fini' | 'fini';

export interface PantryItem {
  id: string;
  householdId: string;
  name: string; // canonical name
  quantity: number | null;
  unit: string | null;
  quantityLabel: string | null; // e.g. "une bouteille entamée"
  status: PantryStatus;
  isStaple: boolean;
  lastConfirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ShoppingAvailability = 'a_acheter' | 'deja_en_cuisine';

export interface ShoppingItem {
  id: string;
  householdId: string;
  name: string;
  quantity: string;
  checked: boolean;
  createdAt: string;
  updatedAt?: string;
  archivedAt?: string | null;
  externalId?: string | null;
  category?: string | null;
  source?: string | null;
  canonicalName?: string | null;
  prepNotes?: string[];
  sources?: string[];
  availability: ShoppingAvailability;
  pantryItemId?: string | null;
  neededQuantity?: number | null;
  neededUnit?: string | null;
  forcedToBuy?: boolean;
}

export interface ShoppingHistoryItem {
  id: string;
  householdId: string;
  name: string;
  useCount: number;
  lastUsedAt: string;
}

export type ActiveTab = 'calendar' | 'recipes' | 'shopping';

export interface AppDataSnapshot {
  households: Household[];
  activeHouseholdId: string;
  members: HouseholdMember[];
  invitations: HouseholdInvitation[];
  tags: Tag[];
  recipes: Recipe[];
  mealPlans: MealPlanEntry[];
  pantryItems: PantryItem[];
  shoppingItems: ShoppingItem[];
  shoppingHistory: ShoppingHistoryItem[];
}
