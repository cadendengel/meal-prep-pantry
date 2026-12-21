import { describe, it, expect } from 'vitest';
import {
  itemUses, usedInLabel, itemDeleteMessage, mealName, ITEM_USES_NAME_LIMIT,
} from '../itemUses.js';

const row = (itemId, backupItemIds = []) => ({ id: 'r', itemId, backupItemIds });
const meal = (id, name, ingredients) => ({ id, name, ingredients });

describe('itemUses', () => {
  it('lists primary and backup uses sorted by name', () => {
    const meals = [
      meal('2', 'snack', [row('x', ['oats'])]),
      meal('1', 'Breakfast', [row('oats')]),
      meal('3', 'Lunch', [row('x')]),
    ];
    expect(itemUses(meals, 'oats')).toEqual([
      { id: '1', name: 'Breakfast', role: 'primary' },
      { id: '2', name: 'snack', role: 'backup' },
    ]);
  });

  it('skips rows that only record a copy, and old meals', () => {
    const meals = [
      meal('1', 'Old', [{ id: 'r', sourceIngredientId: 'oats', name: 'Oats' }]),
      { id: '2', name: 'Broken' },
      null,
    ];
    expect(itemUses(meals, 'oats')).toEqual([]);
    expect(itemUses(null, 'oats')).toEqual([]);
  });
});

describe('usedInLabel', () => {
  it('uses the singular for one meal', () => {
    expect(usedInLabel(1)).toBe('Used in 1 meal');
    expect(usedInLabel(2)).toBe('Used in 2 meals');
    expect(usedInLabel(0)).toBe('Used in 0 meals');
  });
});

describe('mealName', () => {
  it('falls back for a name that is not a non-blank string', () => {
    expect(mealName('Soup')).toBe('Soup');
    expect(mealName({ a: 1 })).toBe('Untitled meal');
    expect(mealName('  ')).toBe('Untitled meal');
    expect(mealName(undefined)).toBe('Untitled meal');
  });
});

describe('itemDeleteMessage', () => {
  const uses = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i), name: `M${i + 1}`, role: 'primary' }));
  const tail = " Those meals will keep this item's last saved values.";

  it('asks plainly when no meal uses the item', () => {
    expect(itemDeleteMessage('Oats', [])).toBe('Delete "Oats"?');
    expect(itemDeleteMessage('Oats', undefined)).toBe('Delete "Oats"?');
  });

  it('names one meal', () => {
    expect(itemDeleteMessage('Oats', uses(1))).toBe(`Delete "Oats"? Used in 1 meal: M1.${tail}`);
  });

  it('names two meals', () => {
    expect(itemDeleteMessage('Oats', [{ name: 'Breakfast' }, { name: 'Snack' }]))
      .toBe(`Delete "Oats"? Used in 2 meals: Breakfast, Snack.${tail}`);
  });

  it('names up to five meals with no remainder', () => {
    expect(ITEM_USES_NAME_LIMIT).toBe(5);
    expect(itemDeleteMessage('Oats', uses(5)))
      .toBe(`Delete "Oats"? Used in 5 meals: M1, M2, M3, M4, M5.${tail}`);
  });

  it('summarises the meals after the fifth', () => {
    expect(itemDeleteMessage('Oats', uses(6)))
      .toBe(`Delete "Oats"? Used in 6 meals: M1, M2, M3, M4, M5 and 1 more.${tail}`);
    expect(itemDeleteMessage('Oats', uses(7)))
      .toBe(`Delete "Oats"? Used in 7 meals: M1, M2, M3, M4, M5 and 2 more.${tail}`);
  });

  it('shows a fallback for a meal name that is not a string', () => {
    expect(itemDeleteMessage('Oats', [{ name: 42 }]))
      .toBe(`Delete "Oats"? Used in 1 meal: Untitled meal.${tail}`);
  });
});
