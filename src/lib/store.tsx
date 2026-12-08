import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import type {
  ActiveTab,
  AppDataSnapshot,
  Household,
  HouseholdInvitation,
  HouseholdMember,
  Ingredient,
  MealPlanEntry,
  MealSlot,
  Recipe,
  ShoppingHistoryItem,
  ShoppingItem,
  Tag,
  UserProfile,
} from '../types';
import {
  formatQuantity,
  getArchiveCutoffISO,
  scaleQuantity,
} from '../utils/dates';
import { createInitialDemoSnapshot, DEMO_USERS } from './seedData';
import type { AppContextValue } from './storeTypes';
import { isSupabaseConfigured, supabase } from './supabase';

const DEMO_STORAGE_KEY = 'atable_demo_v1';

const AppContext = createContext<AppContextValue | null>(null);

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function pruneSnapshotMealPlans(snapshot: AppDataSnapshot): AppDataSnapshot {
  const cutoff = getArchiveCutoffISO();
  const pruned = snapshot.mealPlans.filter((m) => m.plannedDate >= cutoff);
  if (pruned.length === snapshot.mealPlans.length) {
    return snapshot;
  }
  return { ...snapshot, mealPlans: pruned };
}

function loadDemoSnapshot(): AppDataSnapshot {
  try {
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) {
      return pruneSnapshotMealPlans(createInitialDemoSnapshot());
    }
    const parsed = JSON.parse(raw) as Partial<AppDataSnapshot>;
    if (!parsed || !Array.isArray(parsed.households) || parsed.households.length === 0) {
      return pruneSnapshotMealPlans(createInitialDemoSnapshot());
    }
    const base = createInitialDemoSnapshot();
    const merged: AppDataSnapshot = {
      households: parsed.households,
      activeHouseholdId: parsed.activeHouseholdId ?? parsed.households[0].id,
      members: Array.isArray(parsed.members) ? parsed.members : base.members,
      invitations: Array.isArray(parsed.invitations) ? parsed.invitations : base.invitations,
      tags: Array.isArray(parsed.tags) ? parsed.tags : base.tags,
      recipes: Array.isArray(parsed.recipes) ? parsed.recipes : base.recipes,
      mealPlans: Array.isArray(parsed.mealPlans) ? parsed.mealPlans : base.mealPlans,
      shoppingItems: Array.isArray(parsed.shoppingItems)
        ? parsed.shoppingItems
        : base.shoppingItems,
      shoppingHistory: Array.isArray(parsed.shoppingHistory)
        ? parsed.shoppingHistory
        : base.shoppingHistory,
    };
    return pruneSnapshotMealPlans(merged);
  } catch {
    return pruneSnapshotMealPlans(createInitialDemoSnapshot());
  }
}

function emptySnapshot(): AppDataSnapshot {
  return {
    households: [],
    activeHouseholdId: '',
    members: [],
    invitations: [],
    tags: [],
    recipes: [],
    mealPlans: [],
    shoppingItems: [],
    shoppingHistory: [],
  };
}

function mapSupabaseUser(sbUser: SupabaseUser): UserProfile {
  const meta = sbUser.user_metadata ?? {};
  const email = sbUser.email ?? '';
  const fullName =
    (meta.full_name as string | undefined) ||
    (meta.name as string | undefined) ||
    (email ? email.split('@')[0] : 'Utilisateur');
  return {
    id: sbUser.id,
    email,
    fullName,
    avatarUrl: (meta.avatar_url as string | undefined) || undefined,
  };
}

function upsertHistoryList(
  list: ShoppingHistoryItem[],
  householdId: string,
  names: string[]
): ShoppingHistoryItem[] {
  const nowIso = new Date().toISOString();
  const next = [...list];
  for (const rawName of names) {
    const trimmed = rawName.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    const idx = next.findIndex(
      (h) => h.householdId === householdId && h.name.toLowerCase() === lower
    );
    if (idx >= 0) {
      next[idx] = {
        ...next[idx],
        useCount: next[idx].useCount + 1,
        lastUsedAt: nowIso,
      };
    } else {
      next.push({
        id: generateId('hist'),
        householdId,
        name: trimmed,
        useCount: 1,
        lastUsedAt: nowIso,
      });
    }
  }
  return next;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const isSupabaseMode = isSupabaseConfigured && supabase !== null;

  const [loading, setLoading] = useState<boolean>(isSupabaseMode);
  const [user, setUser] = useState<UserProfile | null>(() =>
    isSupabaseMode ? null : DEMO_USERS[0]
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('calendar');
  const [toast, setToast] = useState<{ message: string; undo?: () => void } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [snapshot, setSnapshot] = useState<AppDataSnapshot>(() =>
    isSupabaseMode ? emptySnapshot() : loadDemoSnapshot()
  );

  // Persist Demo Mode changes to localStorage
  useEffect(() => {
    if (isSupabaseMode) return;
    try {
      window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota errors
    }
  }, [isSupabaseMode, snapshot]);

  // Toast helpers
  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback((message: string, undo?: () => void) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message, undo });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Load all data for a signed-in Supabase user
  const fetchSupabaseData = useCallback(async (userId: string) => {
    if (!supabase) return;
    setLoading(true);
    try {
      const { data: membershipRows } = await supabase
        .from('household_members')
        .select('household_id')
        .eq('user_id', userId);

      const householdIds = (membershipRows ?? []).map((r) => r.household_id as string);
      if (householdIds.length === 0) {
        setSnapshot(emptySnapshot());
        return;
      }

      const cutoffISO = getArchiveCutoffISO();

      const [
        householdsRes,
        membersRes,
        invitationsRes,
        tagsRes,
        recipesRes,
        mealPlansRes,
        shoppingItemsRes,
        shoppingHistoryRes,
      ] = await Promise.all([
        supabase
          .from('households')
          .select('id, name, created_by, created_at')
          .in('id', householdIds)
          .order('created_at', { ascending: true }),
        supabase
          .from('household_members')
          .select('household_id, user_id, role, joined_at, profiles(email, full_name)')
          .in('household_id', householdIds),
        supabase
          .from('household_invitations')
          .select('id, household_id, invited_email, invited_by, status, created_at')
          .in('household_id', householdIds)
          .order('created_at', { ascending: false }),
        supabase
          .from('tags')
          .select('id, household_id, name, color')
          .in('household_id', householdIds)
          .order('name', { ascending: true }),
        supabase
          .from('recipes')
          .select(
            'id, household_id, title, description, servings, prep_time, cook_time, ingredients, steps, rating, accent_color, emoji, created_at, updated_at, recipe_tags(tag_id)'
          )
          .in('household_id', householdIds)
          .order('created_at', { ascending: false }),
        supabase
          .from('meal_plans')
          .select(
            'id, household_id, planned_date, meal_slot, recipe_id, servings_override, position, created_at'
          )
          .in('household_id', householdIds)
          .gte('planned_date', cutoffISO)
          .order('position', { ascending: true }),
        supabase
          .from('shopping_items')
          .select('id, household_id, name, quantity, checked, created_at')
          .in('household_id', householdIds)
          .is('archived_at', null)
          .order('created_at', { ascending: false }),
        supabase
          .from('shopping_history')
          .select('id, household_id, name, use_count, last_used_at')
          .in('household_id', householdIds)
          .order('use_count', { ascending: false }),
      ]);

      const households: Household[] = (householdsRes.data ?? []).map((h) => ({
        id: h.id as string,
        name: h.name as string,
        createdBy: (h.created_by as string) ?? '',
        createdAt: h.created_at as string,
      }));

      const members: HouseholdMember[] = (membersRes.data ?? []).map((m) => {
        const prof = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
        const email = (prof?.email as string | undefined) ?? '';
        const fullName =
          (prof?.full_name as string | undefined) ||
          (email ? email.split('@')[0] : 'Membre');
        return {
          householdId: m.household_id as string,
          userId: m.user_id as string,
          email,
          fullName,
          role: (m.role as 'owner' | 'member') ?? 'member',
          joinedAt: m.joined_at as string,
        };
      });

      const invitations: HouseholdInvitation[] = (invitationsRes.data ?? []).map((inv) => ({
        id: inv.id as string,
        householdId: inv.household_id as string,
        invitedEmail: inv.invited_email as string,
        invitedBy: (inv.invited_by as string) ?? '',
        status: inv.status as 'pending' | 'accepted' | 'revoked',
        createdAt: inv.created_at as string,
      }));

      const tags: Tag[] = (tagsRes.data ?? []).map((t) => ({
        id: t.id as string,
        householdId: t.household_id as string,
        name: t.name as string,
        color: t.color as string,
      }));

      const recipes: Recipe[] = (recipesRes.data ?? []).map((r) => {
        const tagLinks = Array.isArray(r.recipe_tags) ? r.recipe_tags : [];
        return {
          id: r.id as string,
          householdId: r.household_id as string,
          title: r.title as string,
          description: (r.description as string) ?? '',
          servings: (r.servings as number) ?? 2,
          prepTime: (r.prep_time as number) ?? 15,
          cookTime: (r.cook_time as number) ?? 20,
          ingredients: Array.isArray(r.ingredients) ? (r.ingredients as Ingredient[]) : [],
          steps: Array.isArray(r.steps) ? (r.steps as string[]) : [],
          tagIds: tagLinks.map((rt: { tag_id: string }) => rt.tag_id),
          rating: (r.rating as number | null) ?? null,
          accentColor: (r.accent_color as string) ?? '#F3E5DC',
          emoji: (r.emoji as string) ?? '🍽️',
          createdAt: r.created_at as string,
          updatedAt: r.updated_at as string,
        };
      });

      const mealPlans: MealPlanEntry[] = (mealPlansRes.data ?? []).map((mp) => ({
        id: mp.id as string,
        householdId: mp.household_id as string,
        plannedDate: mp.planned_date as string,
        mealSlot: (mp.meal_slot as MealSlot) ?? 'soir',
        recipeId: mp.recipe_id as string,
        servingsOverride: (mp.servings_override as number | null) ?? undefined,
        position: (mp.position as number) ?? 0,
        createdAt: mp.created_at as string,
      }));

      const shoppingItems: ShoppingItem[] = (shoppingItemsRes.data ?? []).map((item) => ({
        id: item.id as string,
        householdId: item.household_id as string,
        name: item.name as string,
        quantity: (item.quantity as string) ?? '',
        checked: Boolean(item.checked),
        createdAt: item.created_at as string,
      }));

      const shoppingHistory: ShoppingHistoryItem[] = (shoppingHistoryRes.data ?? []).map((h) => ({
        id: h.id as string,
        householdId: h.household_id as string,
        name: h.name as string,
        useCount: (h.use_count as number) ?? 1,
        lastUsedAt: h.last_used_at as string,
      }));

      setSnapshot((prev) => {
        const keepActive = households.some((h) => h.id === prev.activeHouseholdId)
          ? prev.activeHouseholdId
          : (households[0]?.id ?? '');
        return {
          households,
          activeHouseholdId: keepActive,
          members,
          invitations,
          tags,
          recipes,
          mealPlans,
          shoppingItems,
          shoppingHistory,
        };
      });
    } finally {
      setLoading(false);
    }
  }, []);

  // Supabase auth session listener
  useEffect(() => {
    if (!isSupabaseMode || !supabase) return;

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const sbUser = data.session?.user ?? null;
      if (sbUser) {
        const mapped = mapSupabaseUser(sbUser);
        setUser(mapped);
        void fetchSupabaseData(mapped.id);
      } else {
        setUser(null);
        setSnapshot(emptySnapshot());
        setLoading(false);
      }
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      const sbUser = session?.user ?? null;
      if (sbUser) {
        const mapped = mapSupabaseUser(sbUser);
        setUser(mapped);
        void fetchSupabaseData(mapped.id);
      } else {
        setUser(null);
        setSnapshot(emptySnapshot());
        setLoading(false);
      }
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [isSupabaseMode, fetchSupabaseData]);

  // Derived active household and scoped collections
  const activeHousehold = useMemo<Household | null>(() => {
    if (snapshot.households.length === 0) return null;
    return (
      snapshot.households.find((h) => h.id === snapshot.activeHouseholdId) ??
      snapshot.households[0]
    );
  }, [snapshot.households, snapshot.activeHouseholdId]);

  const activeHouseholdId = activeHousehold?.id ?? '';

  const members = useMemo(
    () => snapshot.members.filter((m) => m.householdId === activeHouseholdId),
    [snapshot.members, activeHouseholdId]
  );

  const invitations = useMemo(
    () => snapshot.invitations.filter((i) => i.householdId === activeHouseholdId),
    [snapshot.invitations, activeHouseholdId]
  );

  const tags = useMemo(
    () => snapshot.tags.filter((t) => t.householdId === activeHouseholdId),
    [snapshot.tags, activeHouseholdId]
  );

  const recipes = useMemo(
    () => snapshot.recipes.filter((r) => r.householdId === activeHouseholdId),
    [snapshot.recipes, activeHouseholdId]
  );

  const mealPlans = useMemo(
    () => snapshot.mealPlans.filter((mp) => mp.householdId === activeHouseholdId),
    [snapshot.mealPlans, activeHouseholdId]
  );

  const shoppingItems = useMemo(
    () => snapshot.shoppingItems.filter((item) => item.householdId === activeHouseholdId),
    [snapshot.shoppingItems, activeHouseholdId]
  );

  const shoppingHistory = useMemo(
    () =>
      snapshot.shoppingHistory
        .filter((h) => h.householdId === activeHouseholdId)
        .sort((a, b) => b.useCount - a.useCount || b.lastUsedAt.localeCompare(a.lastUsedAt)),
    [snapshot.shoppingHistory, activeHouseholdId]
  );

  // Auth actions
  const getAuthRedirectUrl = useCallback(
    () => new URL(import.meta.env.BASE_URL, window.location.origin).toString(),
    []
  );

  const formatAuthError = useCallback((message: string): string => {
    const lower = message.toLowerCase();
    if (lower.includes('invalid login credentials')) {
      return 'E-mail ou mot de passe incorrect.';
    }
    if (lower.includes('email not confirmed')) {
      return 'Confirmez d’abord votre adresse via le lien reçu par e-mail.';
    }
    if (lower.includes('user already registered')) {
      return 'Un compte existe déjà avec cette adresse e-mail.';
    }
    if (lower.includes('password should be at least')) {
      return 'Le mot de passe doit contenir au moins 6 caractères.';
    }
    if (lower.includes('rate limit') || lower.includes('too many requests')) {
      return 'Trop de tentatives. Patientez quelques instants avant de réessayer.';
    }
    return message;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (isSupabaseMode && supabase) {
      await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: getAuthRedirectUrl() },
      });
      return;
    }
    setUser(DEMO_USERS[0]);
    showToast(`Connecté en mode démo (${DEMO_USERS[0].fullName})`);
  }, [getAuthRedirectUrl, isSupabaseMode, showToast]);

  const signInWithMagicLink = useCallback(
    async (rawEmail: string): Promise<{ error?: string }> => {
      const email = rawEmail.trim().toLowerCase();
      if (!email) return { error: 'Veuillez saisir votre adresse e-mail.' };
      if (isSupabaseMode && supabase) {
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: getAuthRedirectUrl() },
        });
        if (error) {
          return { error: formatAuthError(error.message) };
        }
        return {};
      }
      setUser(DEMO_USERS[0]);
      showToast(`Connecté en mode démo (${DEMO_USERS[0].fullName})`);
      return {};
    },
    [formatAuthError, getAuthRedirectUrl, isSupabaseMode, showToast]
  );

  const signInWithEmail = useCallback(
    async (rawEmail: string, password: string): Promise<{ error?: string }> => {
      const email = rawEmail.trim().toLowerCase();
      if (!email || !password) {
        return { error: 'Veuillez saisir votre e-mail et votre mot de passe.' };
      }
      if (isSupabaseMode && supabase) {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) {
          return { error: formatAuthError(error.message) };
        }
        return {};
      }
      setUser(DEMO_USERS[0]);
      showToast(`Connecté en mode démo (${DEMO_USERS[0].fullName})`);
      return {};
    },
    [formatAuthError, isSupabaseMode, showToast]
  );

  const signUpWithEmail = useCallback(
    async (
      rawEmail: string,
      password: string,
      fullName?: string
    ): Promise<{ error?: string; needsConfirmation?: boolean }> => {
      const email = rawEmail.trim().toLowerCase();
      if (!email || !password) {
        return { error: 'Veuillez saisir votre e-mail et un mot de passe.' };
      }
      if (password.length < 6) {
        return { error: 'Le mot de passe doit contenir au moins 6 caractères.' };
      }
      if (isSupabaseMode && supabase) {
        const trimmedName = fullName?.trim();
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: getAuthRedirectUrl(),
            data: trimmedName ? { full_name: trimmedName } : undefined,
          },
        });
        if (error) {
          return { error: formatAuthError(error.message) };
        }
        return { needsConfirmation: !data.session };
      }
      setUser(DEMO_USERS[0]);
      showToast(`Connecté en mode démo (${DEMO_USERS[0].fullName})`);
      return { needsConfirmation: false };
    },
    [formatAuthError, getAuthRedirectUrl, isSupabaseMode, showToast]
  );

  const signOut = useCallback(async () => {
    if (isSupabaseMode && supabase) {
      await supabase.auth.signOut();
      setUser(null);
      setSnapshot(emptySnapshot());
      return;
    }
    setUser(null);
  }, [isSupabaseMode]);

  const switchDemoUser = useCallback(
    (userId: string) => {
      const target = DEMO_USERS.find((u) => u.id === userId);
      if (target) {
        setUser(target);
        showToast(`Profil actif : ${target.fullName}`);
      }
    },
    [showToast]
  );

  // Household actions
  const selectHousehold = useCallback((householdId: string) => {
    setSnapshot((prev) => ({ ...prev, activeHouseholdId: householdId }));
  }, []);

  const createHousehold = useCallback(
    async (name: string) => {
      const trimmed = name.trim();
      if (!trimmed || !user) return;
      const nowIso = new Date().toISOString();

      if (isSupabaseMode && supabase) {
        const { data: created, error } = await supabase
          .from('households')
          .insert({ name: trimmed, created_by: user.id })
          .select('id, name, created_by, created_at')
          .single();
        if (error || !created) return;

        await supabase.from('household_members').insert({
          household_id: created.id,
          user_id: user.id,
          role: 'owner',
        });

        const newHousehold: Household = {
          id: created.id as string,
          name: created.name as string,
          createdBy: user.id,
          createdAt: created.created_at as string,
        };
        const newMember: HouseholdMember = {
          householdId: newHousehold.id,
          userId: user.id,
          email: user.email,
          fullName: user.fullName,
          role: 'owner',
          joinedAt: nowIso,
        };

        setSnapshot((prev) => ({
          ...prev,
          households: [...prev.households, newHousehold],
          activeHouseholdId: newHousehold.id,
          members: [...prev.members, newMember],
        }));
        showToast(`Foyer « ${trimmed} » créé`);
        return;
      }

      const newId = generateId('hh');
      const newHousehold: Household = {
        id: newId,
        name: trimmed,
        createdBy: user.id,
        createdAt: nowIso,
      };
      const newMember: HouseholdMember = {
        householdId: newId,
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        role: 'owner',
        joinedAt: nowIso,
      };

      setSnapshot((prev) => ({
        ...prev,
        households: [...prev.households, newHousehold],
        activeHouseholdId: newId,
        members: [...prev.members, newMember],
      }));
      showToast(`Foyer « ${trimmed} » créé`);
    },
    [isSupabaseMode, user, showToast]
  );

  const inviteByEmail = useCallback(
    async (email: string): Promise<{ error?: string }> => {
      const normalized = email.trim().toLowerCase();
      if (!normalized || !normalized.includes('@')) {
        return { error: 'Adresse e-mail invalide.' };
      }
      if (!activeHouseholdId || !user) {
        return { error: 'Aucun foyer actif.' };
      }

      const alreadyMember = members.some((m) => m.email.toLowerCase() === normalized);
      if (alreadyMember) {
        return { error: 'Cette personne fait déjà partie du foyer.' };
      }
      const alreadyPending = invitations.some(
        (i) => i.status === 'pending' && i.invitedEmail.toLowerCase() === normalized
      );
      if (alreadyPending) {
        return { error: 'Une invitation est déjà en attente pour cette adresse.' };
      }

      if (isSupabaseMode && supabase) {
        const { data, error } = await supabase
          .from('household_invitations')
          .insert({
            household_id: activeHouseholdId,
            invited_email: normalized,
            invited_by: user.id,
            status: 'pending',
          })
          .select('id, household_id, invited_email, invited_by, status, created_at')
          .single();
        if (error || !data) {
          return { error: "Impossible d'envoyer l'invitation." };
        }
        const inv: HouseholdInvitation = {
          id: data.id as string,
          householdId: data.household_id as string,
          invitedEmail: data.invited_email as string,
          invitedBy: (data.invited_by as string) ?? user.id,
          status: 'pending',
          createdAt: data.created_at as string,
        };
        setSnapshot((prev) => ({ ...prev, invitations: [inv, ...prev.invitations] }));
        showToast(`Invitation envoyée à ${normalized}`);
        return {};
      }

      const inv: HouseholdInvitation = {
        id: generateId('inv'),
        householdId: activeHouseholdId,
        invitedEmail: normalized,
        invitedBy: user.id,
        status: 'pending',
        createdAt: new Date().toISOString(),
      };
      setSnapshot((prev) => ({ ...prev, invitations: [inv, ...prev.invitations] }));
      showToast(`Invitation envoyée à ${normalized}`);
      return {};
    },
    [activeHouseholdId, user, members, invitations, isSupabaseMode, showToast]
  );

  const revokeInvitation = useCallback(
    async (invitationId: string) => {
      if (isSupabaseMode && supabase) {
        await supabase
          .from('household_invitations')
          .update({ status: 'revoked' })
          .eq('id', invitationId);
      }
      setSnapshot((prev) => ({
        ...prev,
        invitations: prev.invitations.map((inv) =>
          inv.id === invitationId ? { ...inv, status: 'revoked' } : inv
        ),
      }));
      showToast('Invitation révoquée');
    },
    [isSupabaseMode, showToast]
  );

  const acceptInvitationDemo = useCallback(
    async (invitationId: string) => {
      const target = snapshot.invitations.find((i) => i.id === invitationId);
      if (!target || target.status !== 'pending') return;

      const localName = target.invitedEmail.split('@')[0] ?? 'Invité';
      const formattedName =
        localName.charAt(0).toUpperCase() + localName.slice(1).replace(/[._-]+/g, ' ');
      const newMember: HouseholdMember = {
        householdId: target.householdId,
        userId: generateId('demo-user'),
        email: target.invitedEmail,
        fullName: formattedName,
        role: 'member',
        joinedAt: new Date().toISOString(),
      };

      setSnapshot((prev) => ({
        ...prev,
        invitations: prev.invitations.map((inv) =>
          inv.id === invitationId ? { ...inv, status: 'accepted' } : inv
        ),
        members: [...prev.members, newMember],
      }));
      showToast(`${formattedName} a rejoint le foyer`);
    },
    [snapshot.invitations, showToast]
  );

  // Tag actions
  const createTag = useCallback(
    async (name: string, color: string): Promise<Tag | null> => {
      const trimmed = name.trim();
      if (!trimmed || !activeHouseholdId) return null;

      const existing = tags.find((t) => t.name.toLowerCase() === trimmed.toLowerCase());
      if (existing) return existing;

      if (isSupabaseMode && supabase) {
        const { data, error } = await supabase
          .from('tags')
          .insert({ household_id: activeHouseholdId, name: trimmed, color })
          .select('id, household_id, name, color')
          .single();
        if (error || !data) return null;
        const created: Tag = {
          id: data.id as string,
          householdId: data.household_id as string,
          name: data.name as string,
          color: data.color as string,
        };
        setSnapshot((prev) => ({ ...prev, tags: [...prev.tags, created] }));
        return created;
      }

      const created: Tag = {
        id: generateId('tag'),
        householdId: activeHouseholdId,
        name: trimmed,
        color,
      };
      setSnapshot((prev) => ({ ...prev, tags: [...prev.tags, created] }));
      return created;
    },
    [activeHouseholdId, tags, isSupabaseMode]
  );

  const deleteTag = useCallback(
    async (tagId: string) => {
      if (isSupabaseMode && supabase) {
        await supabase.from('tags').delete().eq('id', tagId);
      }
      setSnapshot((prev) => ({
        ...prev,
        tags: prev.tags.filter((t) => t.id !== tagId),
        recipes: prev.recipes.map((r) => ({
          ...r,
          tagIds: r.tagIds.filter((id) => id !== tagId),
        })),
      }));
    },
    [isSupabaseMode]
  );

  // Recipe actions
  const createRecipe = useCallback(
    async (
      data: Omit<Recipe, 'id' | 'householdId' | 'createdAt' | 'updatedAt'>
    ): Promise<Recipe | null> => {
      if (!activeHouseholdId) return null;
      const nowIso = new Date().toISOString();

      if (isSupabaseMode && supabase) {
        const { data: inserted, error } = await supabase
          .from('recipes')
          .insert({
            household_id: activeHouseholdId,
            title: data.title,
            description: data.description,
            servings: data.servings,
            prep_time: data.prepTime,
            cook_time: data.cookTime,
            ingredients: data.ingredients,
            steps: data.steps,
            rating: data.rating,
            accent_color: data.accentColor,
            emoji: data.emoji,
          })
          .select('id, created_at, updated_at')
          .single();
        if (error || !inserted) return null;

        const recipeId = inserted.id as string;
        if (data.tagIds.length > 0) {
          await supabase
            .from('recipe_tags')
            .insert(data.tagIds.map((tagId) => ({ recipe_id: recipeId, tag_id: tagId })));
        }

        const created: Recipe = {
          ...data,
          id: recipeId,
          householdId: activeHouseholdId,
          createdAt: inserted.created_at as string,
          updatedAt: inserted.updated_at as string,
        };
        setSnapshot((prev) => ({ ...prev, recipes: [created, ...prev.recipes] }));
        showToast('Recette ajoutée');
        return created;
      }

      const created: Recipe = {
        ...data,
        id: generateId('rec'),
        householdId: activeHouseholdId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setSnapshot((prev) => ({ ...prev, recipes: [created, ...prev.recipes] }));
      showToast('Recette ajoutée');
      return created;
    },
    [activeHouseholdId, isSupabaseMode, showToast]
  );

  const updateRecipe = useCallback(
    async (
      recipeId: string,
      patch: Partial<Omit<Recipe, 'id' | 'householdId' | 'createdAt'>>
    ) => {
      const nowIso = new Date().toISOString();

      if (isSupabaseMode && supabase) {
        const dbPatch: Record<string, unknown> = { updated_at: nowIso };
        if (patch.title !== undefined) dbPatch.title = patch.title;
        if (patch.description !== undefined) dbPatch.description = patch.description;
        if (patch.servings !== undefined) dbPatch.servings = patch.servings;
        if (patch.prepTime !== undefined) dbPatch.prep_time = patch.prepTime;
        if (patch.cookTime !== undefined) dbPatch.cook_time = patch.cookTime;
        if (patch.ingredients !== undefined) dbPatch.ingredients = patch.ingredients;
        if (patch.steps !== undefined) dbPatch.steps = patch.steps;
        if (patch.rating !== undefined) dbPatch.rating = patch.rating;
        if (patch.accentColor !== undefined) dbPatch.accent_color = patch.accentColor;
        if (patch.emoji !== undefined) dbPatch.emoji = patch.emoji;

        await supabase.from('recipes').update(dbPatch).eq('id', recipeId);

        if (patch.tagIds !== undefined) {
          await supabase.from('recipe_tags').delete().eq('recipe_id', recipeId);
          if (patch.tagIds.length > 0) {
            await supabase
              .from('recipe_tags')
              .insert(patch.tagIds.map((tagId) => ({ recipe_id: recipeId, tag_id: tagId })));
          }
        }
      }

      setSnapshot((prev) => ({
        ...prev,
        recipes: prev.recipes.map((r) =>
          r.id === recipeId ? { ...r, ...patch, updatedAt: nowIso } : r
        ),
      }));
    },
    [isSupabaseMode]
  );

  const deleteRecipe = useCallback(
    async (recipeId: string) => {
      if (isSupabaseMode && supabase) {
        await supabase.from('recipes').delete().eq('id', recipeId);
      }
      setSnapshot((prev) => ({
        ...prev,
        recipes: prev.recipes.filter((r) => r.id !== recipeId),
        mealPlans: prev.mealPlans.filter((mp) => mp.recipeId !== recipeId),
      }));
      showToast('Recette supprimée');
    },
    [isSupabaseMode, showToast]
  );

  const rateRecipe = useCallback(
    async (recipeId: string, rating: number) => {
      const clamped = Math.max(1, Math.min(5, Math.round(rating)));
      await updateRecipe(recipeId, { rating: clamped });
    },
    [updateRecipe]
  );

  // Meal plan actions
  const addMealPlan = useCallback(
    async (
      plannedDate: string,
      recipeId: string,
      mealSlot: MealSlot,
      servingsOverride?: number
    ) => {
      if (!activeHouseholdId) return;
      const existingCount = mealPlans.filter(
        (m) => m.plannedDate === plannedDate && m.mealSlot === mealSlot
      ).length;
      const nowIso = new Date().toISOString();

      if (isSupabaseMode && supabase) {
        const { data, error } = await supabase
          .from('meal_plans')
          .insert({
            household_id: activeHouseholdId,
            planned_date: plannedDate,
            meal_slot: mealSlot,
            recipe_id: recipeId,
            servings_override: servingsOverride ?? null,
            position: existingCount,
          })
          .select('id, created_at')
          .single();
        if (error || !data) return;

        const entry: MealPlanEntry = {
          id: data.id as string,
          householdId: activeHouseholdId,
          plannedDate,
          mealSlot,
          recipeId,
          servingsOverride,
          position: existingCount,
          createdAt: data.created_at as string,
        };
        setSnapshot((prev) => ({ ...prev, mealPlans: [...prev.mealPlans, entry] }));
        return;
      }

      const entry: MealPlanEntry = {
        id: generateId('mp'),
        householdId: activeHouseholdId,
        plannedDate,
        mealSlot,
        recipeId,
        servingsOverride,
        position: existingCount,
        createdAt: nowIso,
      };
      setSnapshot((prev) => ({ ...prev, mealPlans: [...prev.mealPlans, entry] }));
    },
    [activeHouseholdId, mealPlans, isSupabaseMode]
  );

  const moveMealPlan = useCallback(
    async (entryId: string, newDate: string, newSlot: MealSlot) => {
      if (isSupabaseMode && supabase) {
        await supabase
          .from('meal_plans')
          .update({ planned_date: newDate, meal_slot: newSlot })
          .eq('id', entryId);
      }
      setSnapshot((prev) => ({
        ...prev,
        mealPlans: prev.mealPlans.map((mp) =>
          mp.id === entryId ? { ...mp, plannedDate: newDate, mealSlot: newSlot } : mp
        ),
      }));
    },
    [isSupabaseMode]
  );

  const removeMealPlan = useCallback(
    async (entryId: string) => {
      const removed = snapshot.mealPlans.find((mp) => mp.id === entryId);
      if (!removed) return;

      if (isSupabaseMode && supabase) {
        await supabase.from('meal_plans').delete().eq('id', entryId);
      }

      setSnapshot((prev) => ({
        ...prev,
        mealPlans: prev.mealPlans.filter((mp) => mp.id !== entryId),
      }));

      const undoFn = () => {
        setSnapshot((prev) => {
          if (prev.mealPlans.some((mp) => mp.id === removed.id)) return prev;
          return { ...prev, mealPlans: [...prev.mealPlans, removed] };
        });
        if (isSupabaseMode && supabase) {
          void supabase.from('meal_plans').insert({
            id: removed.id,
            household_id: removed.householdId,
            planned_date: removed.plannedDate,
            meal_slot: removed.mealSlot,
            recipe_id: removed.recipeId,
            servings_override: removed.servingsOverride ?? null,
            position: removed.position,
          });
        }
      };

      showToast('Recette retirée du menu', undoFn);
    },
    [snapshot.mealPlans, isSupabaseMode, showToast]
  );

  // Shopping list & autocomplete history actions
  const recordShoppingHistorySupabase = useCallback(
    async (householdId: string, names: string[]) => {
      if (!supabase) return;
      const nowIso = new Date().toISOString();
      for (const rawName of names) {
        const trimmed = rawName.trim();
        if (!trimmed) continue;
        const { data: existing } = await supabase
          .from('shopping_history')
          .select('id, use_count')
          .eq('household_id', householdId)
          .ilike('name', trimmed)
          .maybeSingle();

        if (existing) {
          await supabase
            .from('shopping_history')
            .update({
              use_count: ((existing.use_count as number) ?? 0) + 1,
              last_used_at: nowIso,
            })
            .eq('id', existing.id as string);
        } else {
          await supabase.from('shopping_history').insert({
            household_id: householdId,
            name: trimmed,
            use_count: 1,
            last_used_at: nowIso,
          });
        }
      }
    },
    []
  );

  const addShoppingItem = useCallback(
    async (name: string, quantity = '') => {
      const trimmed = name.trim();
      if (!trimmed || !activeHouseholdId) return;
      const trimmedQty = quantity.trim();
      const nowIso = new Date().toISOString();

      if (isSupabaseMode && supabase) {
        const { data, error } = await supabase
          .from('shopping_items')
          .insert({
            household_id: activeHouseholdId,
            name: trimmed,
            quantity: trimmedQty,
            checked: false,
          })
          .select('id, created_at')
          .single();
        if (error || !data) return;

        const newItem: ShoppingItem = {
          id: data.id as string,
          householdId: activeHouseholdId,
          name: trimmed,
          quantity: trimmedQty,
          checked: false,
          createdAt: data.created_at as string,
        };
        setSnapshot((prev) => ({
          ...prev,
          shoppingItems: [newItem, ...prev.shoppingItems],
          shoppingHistory: upsertHistoryList(prev.shoppingHistory, activeHouseholdId, [trimmed]),
        }));
        void recordShoppingHistorySupabase(activeHouseholdId, [trimmed]);
        return;
      }

      const newItem: ShoppingItem = {
        id: generateId('shop'),
        householdId: activeHouseholdId,
        name: trimmed,
        quantity: trimmedQty,
        checked: false,
        createdAt: nowIso,
      };
      setSnapshot((prev) => ({
        ...prev,
        shoppingItems: [newItem, ...prev.shoppingItems],
        shoppingHistory: upsertHistoryList(prev.shoppingHistory, activeHouseholdId, [trimmed]),
      }));
    },
    [activeHouseholdId, isSupabaseMode, recordShoppingHistorySupabase]
  );

  const addRecipeIngredientsToShopping = useCallback(
    async (recipe: Recipe, targetServings: number): Promise<number> => {
      if (!activeHouseholdId || recipe.ingredients.length === 0) return 0;

      const nowIso = new Date().toISOString();
      const prepared = recipe.ingredients
        .map((ing) => {
          const trimmedName = ing.name.trim();
          if (!trimmedName) return null;
          const scaled = scaleQuantity(ing.quantity, recipe.servings, targetServings);
          const qtyStr = formatQuantity(scaled, ing.unit);
          return { name: trimmedName, quantity: qtyStr };
        })
        .filter((x): x is { name: string; quantity: string } => x !== null);

      if (prepared.length === 0) return 0;

      if (isSupabaseMode && supabase) {
        const { data, error } = await supabase
          .from('shopping_items')
          .insert(
            prepared.map((p) => ({
              household_id: activeHouseholdId,
              name: p.name,
              quantity: p.quantity,
              checked: false,
            }))
          )
          .select('id, household_id, name, quantity, checked, created_at');

        if (error || !data) return 0;

        const inserted: ShoppingItem[] = data.map((row) => ({
          id: row.id as string,
          householdId: row.household_id as string,
          name: row.name as string,
          quantity: (row.quantity as string) ?? '',
          checked: Boolean(row.checked),
          createdAt: row.created_at as string,
        }));

        const names = prepared.map((p) => p.name);
        setSnapshot((prev) => ({
          ...prev,
          shoppingItems: [...inserted, ...prev.shoppingItems],
          shoppingHistory: upsertHistoryList(prev.shoppingHistory, activeHouseholdId, names),
        }));
        void recordShoppingHistorySupabase(activeHouseholdId, names);
        showToast(`${inserted.length} ingrédients ajoutés aux courses`);
        return inserted.length;
      }

      const newItems: ShoppingItem[] = prepared.map((p) => ({
        id: generateId('shop'),
        householdId: activeHouseholdId,
        name: p.name,
        quantity: p.quantity,
        checked: false,
        createdAt: nowIso,
      }));
      const names = prepared.map((p) => p.name);

      setSnapshot((prev) => ({
        ...prev,
        shoppingItems: [...newItems, ...prev.shoppingItems],
        shoppingHistory: upsertHistoryList(prev.shoppingHistory, activeHouseholdId, names),
      }));
      showToast(`${newItems.length} ingrédients ajoutés aux courses`);
      return newItems.length;
    },
    [activeHouseholdId, isSupabaseMode, recordShoppingHistorySupabase, showToast]
  );

  const toggleShoppingItem = useCallback(
    async (itemId: string) => {
      const target = snapshot.shoppingItems.find((i) => i.id === itemId);
      if (!target) return;
      const nextChecked = !target.checked;

      if (isSupabaseMode && supabase) {
        await supabase
          .from('shopping_items')
          .update({ checked: nextChecked })
          .eq('id', itemId);
      }
      setSnapshot((prev) => ({
        ...prev,
        shoppingItems: prev.shoppingItems.map((i) =>
          i.id === itemId ? { ...i, checked: nextChecked } : i
        ),
      }));
    },
    [snapshot.shoppingItems, isSupabaseMode]
  );

  const deleteShoppingItem = useCallback(
    async (itemId: string) => {
      if (isSupabaseMode && supabase) {
        await supabase.from('shopping_items').delete().eq('id', itemId);
      }
      setSnapshot((prev) => ({
        ...prev,
        shoppingItems: prev.shoppingItems.filter((i) => i.id !== itemId),
      }));
    },
    [isSupabaseMode]
  );

  const clearCheckedShoppingItems = useCallback(async () => {
    if (!activeHouseholdId) return;
    if (isSupabaseMode && supabase) {
      await supabase
        .from('shopping_items')
        .delete()
        .eq('household_id', activeHouseholdId)
        .eq('checked', true);
    }
    setSnapshot((prev) => ({
      ...prev,
      shoppingItems: prev.shoppingItems.filter(
        (i) => !(i.householdId === activeHouseholdId && i.checked)
      ),
    }));
    showToast('Articles cochés supprimés');
  }, [activeHouseholdId, isSupabaseMode, showToast]);

  const value = useMemo<AppContextValue>(
    () => ({
      isSupabaseMode,
      loading,
      user,
      demoUsers: DEMO_USERS,
      signInWithGoogle,
      signInWithMagicLink,
      signInWithEmail,
      signUpWithEmail,
      signOut,
      switchDemoUser,

      activeTab,
      setActiveTab,

      toast,
      showToast,
      dismissToast,

      households: snapshot.households,
      activeHousehold,
      members,
      invitations,
      selectHousehold,
      createHousehold,
      inviteByEmail,
      revokeInvitation,
      acceptInvitationDemo,

      tags,
      createTag,
      deleteTag,

      recipes,
      createRecipe,
      updateRecipe,
      deleteRecipe,
      rateRecipe,

      mealPlans,
      addMealPlan,
      moveMealPlan,
      removeMealPlan,

      shoppingItems,
      shoppingHistory,
      addShoppingItem,
      addRecipeIngredientsToShopping,
      toggleShoppingItem,
      deleteShoppingItem,
      clearCheckedShoppingItems,
    }),
    [
      isSupabaseMode,
      loading,
      user,
      signInWithGoogle,
      signInWithMagicLink,
      signInWithEmail,
      signUpWithEmail,
      signOut,
      switchDemoUser,
      activeTab,
      toast,
      showToast,
      dismissToast,
      snapshot.households,
      activeHousehold,
      members,
      invitations,
      selectHousehold,
      createHousehold,
      inviteByEmail,
      revokeInvitation,
      acceptInvitationDemo,
      tags,
      createTag,
      deleteTag,
      recipes,
      createRecipe,
      updateRecipe,
      deleteRecipe,
      rateRecipe,
      mealPlans,
      addMealPlan,
      moveMealPlan,
      removeMealPlan,
      shoppingItems,
      shoppingHistory,
      addShoppingItem,
      addRecipeIngredientsToShopping,
      toggleShoppingItem,
      deleteShoppingItem,
      clearCheckedShoppingItems,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp doit être utilisé à l’intérieur de AppProvider');
  }
  return ctx;
}
