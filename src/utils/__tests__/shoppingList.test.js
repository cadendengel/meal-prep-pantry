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
    expect(groups.map((g) => g.store)).toEqual(['Amazon', 'H-E-B', UNGROUPED]);
  });

  it('groups by the chosen store over the URL, and by the URL when there is no store', () => {
    const groups = buildList([meal('a', [
      ing({ name: 'Rice', store: 'Costco' }),
      ing({ name: 'Beans', store: ' Costco ', productUrl: 'https://www.heb.com/beans' }),
      ing({ name: 'Oats', productUrl: 'https://www.walmart.com/oats' }),
      ing({ name: 'Herbs', store: '  ' }),
    ])], new Set(['a']));
    expect(groups.map((g) => [g.store, g.rows.map((r) => r.name)])).toEqual([
      ['Costco', ['Beans', 'Rice']], ['Walmart', ['Oats']], [UNGROUPED, ['Herbs']],
    ]);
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

const OATS = {
  name: 'Oats', servingSizeQuantity: 40, servingSizeUnit: 'g', servingsPerContainer: 10, price: 4,
  productUrl: 'https://www.heb.com/oats',
};
const OATS_B = {
  id: 'B1', name: 'Oats B', servingSizeQuantity: 40, servingSizeUnit: 'g', servingsPerContainer: 10,
  price: 3, productUrl: 'https://www.kroger.com/oats-b',
};
const OATS_C = {
  id: 'B2', name: 'Oats C', servingSizeQuantity: 1, servingSizeUnit: 'oz', servingsPerContainer: 20,
  price: 5, productUrl: '',
};

function oatsMeals(backupsA = [OATS_B], backupsB = [OATS_B]) {
  return [
    meal('a', [ing({ ...OATS, itemId: 'I1', servingsUsed: 2, backups: backupsA })]),
    meal('b', [ing({ ...OATS, itemId: 'I1', servingsUsed: 1, backups: backupsB })]),
  ];
}

describe('buildList: lines follow the primary item', () => {
  it('combines rows of one item across meals into one line', () => {
    const rows = allRows(buildList(oatsMeals(), new Set(['a', 'b'])));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      key: 'item:I1', name: 'Oats', primaryName: 'Oats', totals: '120 g', store: 'H-E-B',
      meals: ['Meal a', 'Meal b'], swappedFrom: null, swappedTo: null,
    });
    expect(rows[0].cost).toBeCloseTo(1.2);
  });

  it('combines rows of one item even when their names differ', () => {
    const rows = allRows(buildList([
      meal('a', [ing({ name: 'Oats', itemId: 'I1' })]),
      meal('b', [ing({ name: 'Rolled oats', itemId: 'I1' })]),
    ], new Set(['a', 'b'])));
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Oats');
  });

  it('keeps a linked and an unlinked row with one name apart', () => {
    const rows = allRows(buildList([
      meal('a', [ing({ name: 'Rice', itemId: 'R1', backups: [] })]),
      meal('b', [ing({ name: 'Rice', backups: [] })]),
    ], new Set(['a', 'b'])));
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.name)).toEqual(['Rice', 'Rice']);
    expect(new Set(rows.map((r) => r.key))).toEqual(new Set(['item:R1', 'name:rice']));
  });

  it('keeps different items with one name apart', () => {
    const rows = allRows(buildList([
      meal('a', [ing({ name: 'Rice', itemId: 'R1' })]),
      meal('b', [ing({ name: 'Rice', itemId: 'R2' })]),
    ], new Set(['a', 'b'])));
    expect(rows).toHaveLength(2);
  });

  it('groups a row whose item was deleted by its itemId', () => {
    const rows = allRows(buildList([
      meal('a', [ing({ name: 'Gone', itemId: 'G1', itemMissing: true })]),
      meal('b', [ing({ name: 'Gone', itemId: 'G1', itemMissing: true })]),
    ], new Set(['a', 'b'])));
    expect(rows).toHaveLength(1);
    expect(rows[0].key).toBe('item:G1');
  });

  it('treats an empty or non-string itemId as unlinked', () => {
    const rows = allRows(buildList([
      meal('a', [ing({ name: 'Salt', itemId: '' }), ing({ name: 'salt', itemId: 7 })]),
    ], new Set(['a'])));
    expect(rows).toHaveLength(1);
    expect(rows[0].key).toBe('name:salt');
  });

  it('unions backups across rows in order of first appearance, without repeats', () => {
    const [row] = allRows(buildList(oatsMeals([OATS_B], [OATS_C, OATS_B]), new Set(['a', 'b'])));
    expect(row.backups.map((b) => b.id)).toEqual(['B1', 'B2']);
  });

  it('ignores missing, null or malformed backups', () => {
    const rows = allRows(buildList([meal('a', [
      ing({ name: 'A' }),
      ing({ name: 'B', backups: null }),
      ing({ name: 'C', backups: 'B1' }),
      ing({ name: 'D', itemId: 'D1', backups: [null, { name: 'no id' }, { id: '' }, { id: 5 }, OATS_B] }),
    ])], new Set(['a'])));
    expect(rows.map((r) => r.backups.map((b) => b.id))).toEqual([[], [], [], ['B1']]);
  });

  it('skips a row that is not an object', () => {
    const rows = allRows(buildList([meal('a', [null, ing({ name: 'Ok' })])], new Set(['a'])));
    expect(rows.map((r) => r.name)).toEqual(['Ok']);
  });
});

describe('buildList: swapping a line to a backup', () => {
  const both = new Set(['a', 'b']);

  it('uses the backup name, store, link, amount and cost', () => {
    const groups = buildList(oatsMeals(), both, { 'item:I1': 'B1' });
    expect(groups.map((g) => g.store)).toEqual(['Kroger']);
    const [row] = groups[0].rows;
    expect(row).toMatchObject({
      key: 'item:I1', name: 'Oats B', primaryName: 'Oats', store: 'Kroger',
      productUrl: 'https://www.kroger.com/oats-b', totals: '120 g',
      swappedFrom: 'Oats', swappedTo: 'B1',
    });
    // 3 servings of a $3.00 tub of 10.
    expect(row.cost).toBeCloseTo(0.9);
    expect(groups[0].cost).toBeCloseTo(0.9);
  });

  it("groups a swapped line by the backup's chosen store", () => {
    const backup = { ...OATS_C, store: 'Costco' };
    const groups = buildList(oatsMeals([backup], []), both, { 'item:I1': 'B2' });
    expect(groups.map((g) => g.store)).toEqual(['Costco']);
  });

  it("converts the amount into the backup's serving unit", () => {
    const [row] = allRows(buildList(oatsMeals([OATS_C], []), both, { 'item:I1': 'B2' }));
    // 120 g is 4.233 oz; 4.233 of 20 one-ounce servings of a $5 bag.
    expect(row.totals).toMatch(/^4\.23 oz$/);
    expect(row.cost).toBeCloseTo((120 / 28.349523125 / 20) * 5, 5);
    expect(row.store).toBe(UNGROUPED);
    expect(row.productUrl).toBeNull();
  });

  it('counts the same servings when the units do not convert', () => {
    const cups = { id: 'B3', name: 'Oat cups', servingSizeQuantity: 1, servingSizeUnit: 'cup', price: 6, servingsPerContainer: 6 };
    const [row] = allRows(buildList(oatsMeals([cups], []), both, { 'item:I1': 'B3' }));
    expect(row.totals).toBe('3 cup');
    expect(row.cost).toBeCloseTo(3);
  });

  it('counts servings when the backup has no serving size or price', () => {
    const bare = { id: 'B4', name: 'Bare' };
    const [row] = allRows(buildList(oatsMeals([bare], []), both, { 'item:I1': 'B4' }));
    expect(row.totals).toMatch(/^3 serving/);
    expect(row.cost).toBe(0);
  });

  it('drops an unsafe backup link and keeps the primary name when the backup has none', () => {
    const bad = { id: 'B5', name: '  ', productUrl: 'javascript:alert(1)', servingSizeQuantity: 40, servingSizeUnit: 'g' };
    const [row] = allRows(buildList(oatsMeals([bad], []), both, { 'item:I1': 'B5' }));
    expect(row.name).toBe('Oats');
    expect(row.productUrl).toBeNull();
    expect(row.store).toBe(UNGROUPED);
  });

  it('ignores a backup id that is not among the line\'s backups', () => {
    const plain = buildList(oatsMeals(), both);
    expect(buildList(oatsMeals(), both, { 'item:I1': 'NOPE' })).toEqual(plain);
    expect(buildList(oatsMeals(), both, { 'item:OTHER': 'B1' })).toEqual(plain);
    expect(buildList(oatsMeals(), both, null)).toEqual(plain);
    expect(buildList(oatsMeals(), both, ['B1'])).toEqual(plain);
  });

  it('does not touch lines that are not swapped', () => {
    const meals = [...oatsMeals(), meal('c', [ing({ name: 'Flour', servingsUsed: 2, productUrl: 'https://www.heb.com/f' })])];
    const ids = new Set(['a', 'b', 'c']);
    const flour = (groups) => allRows(groups).find((r) => r.name === 'Flour');
    expect(flour(buildList(meals, ids, { 'item:I1': 'B1' }))).toEqual(flour(buildList(meals, ids)));
  });
});

describe('buildList: barcode on each line', () => {
  it('takes the first plausible barcode among the rows, trimmed, else null', () => {
    const rows = allRows(buildList([
      meal('a', [ing({ name: 'Eggs', barcode: '12ab' }), ing({ name: 'Milk' })]),
      meal('b', [ing({ name: 'eggs', barcode: ' 0001111060903 ' }), ing({ name: 'Milk', barcode: null })]),
    ], new Set(['a', 'b'])));
    expect(rows.find((r) => r.name === 'Eggs').barcode).toBe('0001111060903');
    expect(rows.find((r) => r.name === 'Milk').barcode).toBeNull();
  });

  it("uses a swapped backup's own barcode, never the primary's", () => {
    const meals = [meal('a', [ing({ ...OATS, itemId: 'I1', barcode: '11111111', backups: [OATS_B, { ...OATS_C, barcode: '22222222' }] })])];
    const ids = new Set(['a']);
    expect(allRows(buildList(meals, ids))[0].barcode).toBe('11111111');
    expect(allRows(buildList(meals, ids, { 'item:I1': 'B1' }))[0].barcode).toBeNull();
    expect(allRows(buildList(meals, ids, { 'item:I1': 'B2' }))[0].barcode).toBe('22222222');
  });
});
