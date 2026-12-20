import { describe, it, expect } from 'vitest';
import { buildList, UNGROUPED } from '../shoppingList.js';

function ing(overrides) {
  return {
    name: 'Thing',
    servingSizeQuantity: 100,
    servingSizeUnit: 'g',
    servingsPerContainer: 10,
    price: 5,
    servingsUsed: 1,
    productUrl: '',
    ...overrides,
  };
}

function meal(id, ingredients, name = `Meal ${id}`) {
  return { id, name, ingredients };
}

function allRows(groups) {
  return groups.flatMap((g) => g.rows);
}

describe('buildList: old meals (no itemId)', () => {
  it('returns nothing when no meal is selected', () => {
    expect(buildList([meal('a', [ing()])], new Set())).toEqual([]);
  });

  it('groups by store, named stores alphabetically and the unlinked bucket last', () => {
    const groups = buildList([meal('a', [
      ing({ name: 'Herbs' }),
      ing({ name: 'Salt', productUrl: 'https://www.amazon.com/salt' }),
      ing({ name: 'Rice', productUrl: 'https://www.heb.com/rice' }),
    ])], new Set(['a']));
    expect(groups.map((g) => g.store)).toEqual(['Amazon', 'HEB', UNGROUPED]);
  });

  it('combines the same name across meals, case and spaces ignored, and converts units', () => {
    const groups = buildList([
      meal('a', [ing({ name: 'Shared Oats', servingsUsed: 3 })]),
      meal('b', [ing({ name: '  shared oats ', servingSizeQuantity: 200, servingsUsed: 1 })]),
    ], new Set(['a', 'b']));
    const rows = allRows(groups);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: 'Shared Oats', totals: '500 g', meals: ['Meal a', 'Meal b'], convertedWithDensity: false,
    });
    expect(rows[0].cost).toBeCloseTo(2.0);
  });

  it('prorates cost by the fraction of the container used', () => {
    const [row] = allRows(buildList([meal('a', [
      ing({ name: 'Costly', price: 10, servingsPerContainer: 4, servingsUsed: 1 }),
    ])], new Set(['a'])));
    expect(row.cost).toBeCloseTo(2.5);
  });

  it('combines grams and cups with a density, and keeps them apart without one', () => {
    const flourMeals = (density) => [
      meal('a', [ing({ name: 'Flour', servingsUsed: 2 })]),
      meal('b', [ing({
        name: 'Flour', servingSizeQuantity: 1, servingSizeUnit: 'cup', ...(density ? { density } : {}),
      })]),
    ];
    const [withDensity] = allRows(buildList(flourMeals(0.5), new Set(['a', 'b'])));
    expect(withDensity.totals).toBe('318.29 g');
    expect(withDensity.convertedWithDensity).toBe(true);

    const [without] = allRows(buildList(flourMeals(null), new Set(['a', 'b'])));
    expect(without.totals).toBe('200 g + 1 cup');
    expect(without.convertedWithDensity).toBe(false);
  });

  it('counts servings when the row has no serving size, and skips blank names', () => {
    const rows = allRows(buildList([meal('a', [
      ing({ name: 'Eggs', servingSizeQuantity: '', servingSizeUnit: '', servingsUsed: 2 }),
      ing({ name: '   ' }),
    ])], new Set(['a'])));
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Eggs');
    expect(rows[0].totals).toMatch(/^2 serving/);
  });

  it('drops an unsafe product URL and files the row under the unlinked bucket', () => {
    const groups = buildList([meal('a', [ing({ name: 'Bad', productUrl: 'javascript:alert(1)' })])], new Set(['a']));
    expect(groups[0].store).toBe(UNGROUPED);
    expect(groups[0].rows[0].productUrl).toBeNull();
  });

  it('sums group cost and sorts rows by name', () => {
    const [group] = buildList([meal('a', [ing({ name: 'Zucchini' }), ing({ name: 'Apple' })])], new Set(['a']));
    expect(group.rows.map((r) => r.name)).toEqual(['Apple', 'Zucchini']);
    expect(group.cost).toBeCloseTo(1.0);
  });

  it('copes with a meal that has no ingredients array', () => {
    expect(buildList([{ id: 'a', name: 'Empty' }], new Set(['a']))).toEqual([]);
  });
});
