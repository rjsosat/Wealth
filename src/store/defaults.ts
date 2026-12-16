import type { AppData, Category } from '../model';

const c = (id: string, name: string, emoji: string, color: string, group: Category['group'], includeInSpending = group !== 'income' && group !== 'transfer'): Category =>
  ({ id, name, emoji, color, group, includeInSpending });

export const DEFAULT_CATEGORIES: Category[] = [
  c('salary', 'Sueldo', '💼', '#2f9e6b', 'income'),
  c('other-income', 'Otros ingresos', '💵', '#3fb27f', 'income'),
  c('housing', 'Vivienda', '🏠', '#6a5acd', 'bills'),
  c('utilities', 'Servicios', '⚡', '#8b7be8', 'bills'),
  c('phone', 'Teléfono e internet', '📶', '#7f8fe8', 'bills'),
  c('insurance', 'Seguros', '🛡️', '#5c6bc0', 'bills'),
  c('groceries', 'Supermercado', '🛒', '#e8a33d', 'spending'),
  c('restaurants', 'Restaurantes', '🍽️', '#e86a4a', 'spending'),
  c('coffee', 'Café', '☕', '#b07a4f', 'spending'),
  c('transport', 'Transporte', '🚗', '#3d8be8', 'spending'),
  c('shopping', 'Compras', '🛍️', '#d6559b', 'spending'),
  c('health', 'Salud', '💊', '#e85a6e', 'spending'),
  c('fun', 'Entretenimiento', '🎬', '#a35ad6', 'spending'),
  c('subscriptions', 'Suscripciones', '🔁', '#4fb3c9', 'spending'),
  c('travel', 'Viajes', '✈️', '#2fb3a3', 'spending'),
  c('education', 'Educación', '📚', '#8a9a3d', 'spending'),
  c('pets', 'Mascotas', '🐾', '#c98a3d', 'spending'),
  c('gifts', 'Regalos', '🎁', '#e8708a', 'spending'),
  c('uncategorized', 'Sin categoría', '❔', '#8a8f98', 'spending'),
  c('transfer', 'Transferencias', '↔️', '#8a8f98', 'transfer'),
  c('card-payment', 'Pago de tarjeta', '💳', '#7a808a', 'transfer'),
];

export const emptyData = (): AppData => ({
  version: 1,
  accounts: [],
  categories: DEFAULT_CATEGORIES,
  transactions: [],
  recurring: [],
  budgets: [],
  rules: [],
  goals: [],
  snapshots: [],
  settings: { currency: 'USD', spendLimitMode: 'budget' },
  dismissedRecurring: [],
});
