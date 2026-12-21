import { describe, it, expect } from 'vitest';
import { toIngredient } from '../foodFacts.js';
import {
  getStoreFromUrl,
  itemStore,
  storeAfterUrl,
  KNOWN_STORE_NAMES,
  parseNutritionLabel,
  hasValidNutritionData,
  formatNutritionSummary,
} from '../nutritionParser.js';

const FULL_LABEL = `Nutrition Facts
Serving size 1 cup (240g)
Servings Per Container 4
Calories 150
Total Fat 8g
Saturated Fat 1.5g
Trans Fat 0g
Total Carbohydrate 30g
Dietary Fiber 2g
Total Sugars 12g
Protein 9g`;

describe('getStoreFromUrl', () => {
  it('names a known store from an exact host', () => {
    expect(getStoreFromUrl('https://heb.com/product/1')).toBe('H-E-B');
  });

  it('strips a www prefix', () => {
    expect(getStoreFromUrl('https://www.amazon.com/dp/B000')).toBe('Amazon');
  });

  it('matches a subdomain of a known store', () => {
    expect(getStoreFromUrl('https://smile.amazon.com/dp/B000')).toBe('Amazon');
  });

  it('does not match a look-alike host that merely contains the domain', () => {
    expect(getStoreFromUrl('https://evil-amazon.com.attacker.net/x')).not.toBe('Amazon');
  });

  it.each([
    ['traderjoes.com', "Trader Joe's"],
    ['wholefoodsmarket.com', 'Whole Foods'],
    ['pigglywiggly.com', 'Piggly Wiggly'],
    ['aldi.us', 'Aldi'],
    ['fredmeyer.com', 'Fred Meyer'],
    ['kingsoopers.com', 'King Soopers'],
    ['frysfood.com', "Fry's"],
    ['smithsfoodanddrug.com', "Smith's"],
    ['qfc.com', 'QFC'],
    ['harristeeter.com', 'Harris Teeter'],
    ['dillons.com', 'Dillons'],
    ['marianos.com', "Mariano's"],
    ['meijer.com', 'Meijer'],
  ])('names %s as %s with and without www.', (domain, name) => {
    expect(getStoreFromUrl(`https://www.${domain}/p/eggs/0001111060903`)).toBe(name);
    expect(getStoreFromUrl(`https://${domain}/p/eggs/0001111060903`)).toBe(name);
  });

  it('still names a store from an older, wrong domain saved by earlier versions', () => {
    expect(getStoreFromUrl('https://www.trader-joes.com/x')).toBe("Trader Joe's");
    expect(getStoreFromUrl('https://aldi.com/x')).toBe('Aldi');
    expect(getStoreFromUrl('https://www.whole-foods-market.com/x')).toBe('Whole Foods');
    expect(getStoreFromUrl('https://piggly-wiggly.com/x')).toBe('Piggly Wiggly');
  });

  it('rejects a javascript: URL instead of naming a store', () => {
    expect(getStoreFromUrl('javascript:alert(1)')).toBeNull();
  });

  it('rejects a data: URL', () => {
    expect(getStoreFromUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
  });

  it('rejects a non-http scheme', () => {
    expect(getStoreFromUrl('ftp://files.example.com/x')).toBeNull();
  });

  it('falls back to the capitalized first label for an unknown store', () => {
    expect(getStoreFromUrl('https://www.mygrocer.net/item')).toBe('Mygrocer');
  });

  it('returns null for empty and non-string input', () => {
    expect(getStoreFromUrl('')).toBeNull();
    expect(getStoreFromUrl(null)).toBeNull();
    expect(getStoreFromUrl(42)).toBeNull();
  });

  it('returns null for an unparseable string', () => {
    expect(getStoreFromUrl('not a url at all')).toBeNull();
  });
});

describe('KNOWN_STORE_NAMES', () => {
  it('lists each store once, sorted', () => {
    expect(KNOWN_STORE_NAMES).toEqual(expect.arrayContaining(['Costco', 'H-E-B', "Trader Joe's", 'Walmart']));
    expect(new Set(KNOWN_STORE_NAMES).size).toBe(KNOWN_STORE_NAMES.length);
    expect(KNOWN_STORE_NAMES).toEqual([...KNOWN_STORE_NAMES].sort((a, b) => a.localeCompare(b)));
  });
});

describe('itemStore', () => {
  const productUrl = 'https://www.walmart.com/ip/1';

  it('returns the chosen store, trimmed, over the one the URL names', () => {
    expect(itemStore({ store: '  Costco ', productUrl })).toBe('Costco');
    expect(itemStore({ store: 'Costco' })).toBe('Costco');
  });

  it('falls back to the URL when the store is missing, blank or not a string', () => {
    for (const store of [undefined, null, '', '   ', 123, {}]) {
      expect(itemStore({ store, productUrl })).toBe('Walmart');
    }
  });

  it('returns null with neither a store nor a URL that names one', () => {
    for (const value of [{}, { store: '', productUrl: '' }, { productUrl: 'javascript:alert(1)' }, null, undefined]) {
      expect(itemStore(value)).toBeNull();
    }
  });
});

describe('storeAfterUrl', () => {
  const heb = 'https://www.heb.com/product-detail/x';

  it('fills a blank store from the URL', () => {
    for (const store of ['', '  ', undefined, null]) expect(storeAfterUrl(store, heb)).toBe('H-E-B');
  });

  it('keeps a store that is already there', () => {
    expect(storeAfterUrl('Costco', heb)).toBe('Costco');
  });

  it('stays blank when the URL names no store, or one longer than a store may be', () => {
    expect(storeAfterUrl('', '')).toBe('');
    expect(storeAfterUrl(undefined, 'not a url')).toBe('');
    expect(storeAfterUrl('', `https://${'a'.repeat(60)}.com/x`)).toHaveLength(60);
    expect(storeAfterUrl('', `https://${'a'.repeat(61)}.com/x`)).toBe('');
  });
});

describe('parseNutritionLabel', () => {
  it('extracts every field from a standard label', () => {
    const result = parseNutritionLabel(FULL_LABEL);
    expect(result.servingSize).toBe('1 cup (240g)');
    expect(result.servingSizeQuantity).toBe(1);
    expect(result.servingSizeUnit).toBe('cup');
    expect(result.servingsPerContainer).toBe(4);
    expect(result.calories).toBe(150);
    expect(result.fat).toBe(8);
    expect(result.carbs).toBe(30);
    expect(result.protein).toBe(9);
  });

  it('does not report saturated fat as total fat', () => {
    const result = parseNutritionLabel('Calories 150\nSaturated Fat 1.5g\nProtein 9g');
    expect(result.fat).not.toBe(1.5);
  });

  it('does not report trans fat as total fat', () => {
    const result = parseNutritionLabel('Calories 150\nTrans Fat 3g\nProtein 9g');
    expect(result.fat).not.toBe(3);
  });

  it('still reads an unqualified Fat line', () => {
    const result = parseNutritionLabel('Calories 100\nFat 5g\nProtein 2g');
    expect(result.fat).toBe(5);
  });

  it('prefers Total Fat over the saturated line that follows it', () => {
    const result = parseNutritionLabel('Total Fat 12g\nSaturated Fat 2g');
    expect(result.fat).toBe(12);
  });

  it('prefers Total Carbohydrate over fiber and sugar lines', () => {
    const result = parseNutritionLabel('Total Carbohydrate 27g\nDietary Fiber 4g\nTotal Sugars 1g');
    expect(result.carbs).toBe(27);
  });

  it('parses a fractional serving size', () => {
    const result = parseNutritionLabel('Serving size 1/2 cup\nCalories 80');
    expect(result.servingSizeQuantity).toBe(0.5);
    expect(result.servingSizeUnit).toBe('cup');
  });

  it('parses a decimal serving size in grams', () => {
    const result = parseNutritionLabel('Serving size 62.5 g\nCalories 80');
    expect(result.servingSizeQuantity).toBe(62.5);
    expect(result.servingSizeUnit).toBe('g');
  });

  it('normalizes liter spellings', () => {
    expect(parseNutritionLabel('Serving size 1 liter').servingSizeUnit).toBe('l');
    expect(parseNutritionLabel('Serving size 2 ml').servingSizeUnit).toBe('ml');
  });

  it('reads "about N servings" for servings per container', () => {
    const result = parseNutritionLabel('about 3.5 servings per container\nCalories 90');
    expect(result.servingsPerContainer).toBe(3.5);
  });

  it('returns all-null for text with no nutrition data', () => {
    const result = parseNutritionLabel('Ingredients: water, salt, natural flavor.');
    expect(result.calories).toBeNull();
    expect(result.protein).toBeNull();
    expect(result.carbs).toBeNull();
    expect(result.fat).toBeNull();
  });

  it('handles a single-line OCR result with no newlines', () => {
    const result = parseNutritionLabel('Calories 210 Total Fat 11g Total Carbohydrate 22g Protein 5g');
    expect(result.calories).toBe(210);
    expect(result.fat).toBe(11);
    expect(result.carbs).toBe(22);
    expect(result.protein).toBe(5);
  });
});

describe('parseNutritionLabel serving size', () => {
  it.each([
    ['1/2 cup (60g)', 0.5, 'cup'],
    ['55g', 55, 'g'],
    ['2 tbsp (32 g)', 2, 'tbsp'],
    ['8 fl oz (240 ml)', 240, 'ml'],
    ['2 slices (56 g)', 56, 'g'],
    ['3 cookies', 3, 'serving'],
  ])('reads %j as %d %s, the same as a barcode lookup', (text, quantity, unit) => {
    const label = parseNutritionLabel(`Serving size ${text}\nCalories 100`);
    expect(label.servingSizeQuantity).toBe(quantity);
    expect(label.servingSizeUnit).toBe(unit);

    const product = toIngredient({ serving_size: text, nutriments: { 'energy-kcal_serving': 100 } });
    expect(product.servingSizeQuantity).toBe(label.servingSizeQuantity);
    expect(product.servingSizeUnit).toBe(label.servingSizeUnit);
  });

  it.each([
    ['2 slices Calories 150 Total Fat 8g Protein 4g', 2, 'slice'],
    ['3 cookies Servings Per Container 4 Calories 90 Total Fat 8g', 3, 'serving'],
    ['3 cookies Amount Per Serving Protein 4g', 3, 'serving'],
    ['3 cookies TOTAL FAT 8g', 3, 'serving'],
  ])('ignores the rest of a one-line label: %j', (text, quantity, unit) => {
    const result = parseNutritionLabel(`Serving size ${text}`);
    expect(result.servingSizeQuantity).toBe(quantity);
    expect(result.servingSizeUnit).toBe(unit);
    expect(result.servingSize).toBe(text);
  });

  it('returns no unit when the amount cannot be read', () => {
    const result = parseNutritionLabel('Serving size one cup\nCalories 100');
    expect(result.servingSizeQuantity).toBeNull();
    expect(result.servingSizeUnit).toBeNull();
    expect(result.calories).toBe(100);
  });
});

describe('parseNutritionLabel servings per container', () => {
  const MODERN_LABEL =
    '8 servings per container\nServing size 2/3 cup (55g)\nCalories 230\nTotal Fat 8g\nTotal Carbohydrate 37g\nProtein 3g';

  it('reads a full modern FDA label and leaves the other fields as they were', () => {
    const result = parseNutritionLabel(MODERN_LABEL);
    expect(result.servingsPerContainer).toBe(8);
    expect(result.calories).toBe(230);
    expect(result.fat).toBe(8);
    expect(result.carbs).toBe(37);
    expect(result.protein).toBe(3);
    expect(result.servingSizeQuantity).toBeCloseTo(0.667, 3);
    expect(result.servingSizeUnit).toBe('cup');
  });

  it.each([
    ['8 servings per container', 8],
    ['8 SERVINGS PER CONTAINER', 8],
    ['8servings per container', 8],
    ['8   servings\n\nper   container', 8],
    ['about 8 servings per container', 8],
    ['About 2.5 servings per container', 2.5],
    ['Calories 230\n8 servings\nper container', 8],
    ['Servings Per Container about 8', 8],
    ['Servings Per Container 4', 4],
    ['Servings per container: 12', 12],
    ['about 3.5 servings per container', 3.5],
  ])('reads %j as %d', (text, expected) => {
    expect(parseNutritionLabel(text).servingsPerContainer).toBe(expected);
  });

  it('takes the number directly in front of the phrase, not an earlier one', () => {
    expect(parseNutritionLabel('Serving size 2/3 cup (55g)\n8 servings per container').servingsPerContainer).toBe(8);
    expect(parseNutritionLabel('Calories 230\n6 servings per container').servingsPerContainer).toBe(6);
    expect(parseNutritionLabel('Serving size 1 cup (240g)\nabout 10 servings per container').servingsPerContainer).toBe(10);
  });

  it('keeps reading the old label', () => {
    expect(parseNutritionLabel(FULL_LABEL).servingsPerContainer).toBe(4);
  });

  it.each([
    'Ingredients: water, salt, natural flavor.',
    'Serving size 1 cup (240g)\nCalories 150',
    'Servings per container',
  ])('is null when %j has no servings-per-container count', (text) => {
    expect(parseNutritionLabel(text).servingsPerContainer).toBeNull();
  });
});

describe('hasValidNutritionData', () => {
  it('is true when one macro is present', () => {
    expect(hasValidNutritionData(parseNutritionLabel('Calories 100'))).toBe(true);
  });

  it('is false when no macro is present', () => {
    expect(hasValidNutritionData(parseNutritionLabel('Ingredients: water'))).toBe(false);
  });
});

describe('formatNutritionSummary', () => {
  it('lists every field it was given', () => {
    const summary = formatNutritionSummary(parseNutritionLabel(FULL_LABEL));
    expect(summary).toContain('150 cal per serving');
    expect(summary).toContain('9g protein');
    expect(summary).toContain('30g carbs');
    expect(summary).toContain('8g fat');
  });

  it('returns an empty string when nothing was parsed', () => {
    expect(formatNutritionSummary(parseNutritionLabel('nothing here'))).toBe('');
  });
});

describe('parseNutritionLabel density', () => {
  it('reads a density from a serving size with a volume and a weight', () => {
    const result = parseNutritionLabel('Serving size 1 cup (240g)\nCalories 150');
    expect(result.density).toBeCloseTo(1.0144, 4);
    expect(result.servingSizeUnit).toBe('cup');
  });

  it('reads it from the full label', () => {
    expect(parseNutritionLabel(FULL_LABEL).density).toBeCloseTo(1.0144, 4);
  });

  it('is null when the serving size has no weight and volume pair', () => {
    expect(parseNutritionLabel('Serving size 2 slices\nCalories 150').density).toBeNull();
    expect(parseNutritionLabel('Serving size 55 g\nCalories 150').density).toBeNull();
  });

  it('is null when there is no serving size at all', () => {
    expect(parseNutritionLabel('Calories 150').density).toBeNull();
  });
});
