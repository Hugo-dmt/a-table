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
}

export interface Recipe {
  id: string;
  householdId: string;
  title: string;
  description: string;
  servings: number; // default servings stored in Supabase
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

export interface ShoppingItem {
  id: string;
  householdId: string;
  name: string;
  quantity: string;
  checked: boolean;
  createdAt: string;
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
  shoppingItems: ShoppingItem[];
  shoppingHistory: ShoppingHistoryItem[];
}
