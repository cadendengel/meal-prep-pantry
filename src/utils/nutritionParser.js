/**
 * Nutrition Label Parser
 * 
 * Parses OCR text from nutrition labels to extract macro information.
 * Handles various nutrition label formats and text variations.
 */

import { densityFromServing, parseServingSize } from './units.js';
import { STORE_MAX_LENGTH } from '../../lib/fieldLimits.js';

// Store names by domain. Subdomains count as the domain.
const STORE_MAP = {
  'amazon.com': 'Amazon',
  'walmart.com': 'Walmart',
  'heb.com': 'H-E-B',
  'samsclub.com': "Sam's Club",
  'kroger.com': 'Kroger',
  'safeway.com': 'Safeway',
  'albertsons.com': 'Albertsons',
  'trader-joes.com': "Trader Joe's",
  'whole-foods-market.com': 'Whole Foods',
  'wholefoods.com': 'Whole Foods',
  'costco.com': 'Costco',
  'target.com': 'Target',
  'sprouts.com': 'Sprouts',
  'instacart.com': 'Instacart',
  'doordash.com': 'DoorDash',
  'aldi.com': 'Aldi',
  'publix.com': 'Publix',
  'wegmans.com': 'Wegmans',
  'ralphs.com': 'Ralphs',
  'vons.com': 'Vons',
  'piggly-wiggly.com': "Piggly Wiggly",
  'whole-foods.com': 'Whole Foods',
  // Real domains and further Kroger banners; the older entries above stay so
  // URLs saved by earlier versions still name their store.
  'traderjoes.com': "Trader Joe's",
  'wholefoodsmarket.com': 'Whole Foods',
  'pigglywiggly.com': 'Piggly Wiggly',
  'aldi.us': 'Aldi',
  'fredmeyer.com': 'Fred Meyer',
  'kingsoopers.com': 'King Soopers',
  'frysfood.com': "Fry's",
  'smithsfoodanddrug.com': "Smith's",
  'qfc.com': 'QFC',
  'harristeeter.com': 'Harris Teeter',
  'dillons.com': 'Dillons',
  'marianos.com': "Mariano's",
  'meijer.com': 'Meijer',
};

/** Every store name a Product URL can be recognised as, for suggestion lists. */
export const KNOWN_STORE_NAMES = [...new Set(Object.values(STORE_MAP))].sort((a, b) => a.localeCompare(b));

/**
 * Extract store name from URL
 * @param {string} url - Product URL
 * @returns {string | null} - Store name (e.g., 'H-E-B', 'Sam\'s Club', 'Amazon')
 */
export function getStoreFromUrl(url) {
  if (!url || typeof url !== 'string') {
    return null;
  }

  let urlObj;
  try {
    urlObj = new URL(url);
  } catch {
    // Invalid URL
    return null;
  }

  // Only http(s) URLs name a store. A "javascript:" URL parses but has an
  // empty hostname, which must not fall through to a store name.
  if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
    return null;
  }

  const hostname = urlObj.hostname.toLowerCase();
  if (!hostname) {
    return null;
  }

  // Remove 'www.' prefix for lookup
  const cleanedHostname = hostname.replace(/^www\./, '');

  // Match the domain or a subdomain of it, never a substring. A loose
  // substring test labels "evil-amazon.com.attacker.net" as Amazon.
  for (const [domain, name] of Object.entries(STORE_MAP)) {
    if (cleanedHostname === domain || cleanedHostname.endsWith(`.${domain}`)) {
      return name;
    }
  }

  // If no match found, return the domain as-is with capitalized first letter
  const label = cleanedHostname.split('.')[0];
  if (!label) {
    return null;
  }
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// Records saved before the store field existed have none.
function storeText(store) {
  return typeof store === 'string' ? store.trim() : '';
}

/**
 * The store an item or meal ingredient is bought at: the store chosen for it,
 * else the one its Product URL names.
 *
 * @param {object} ingredient - Item, meal ingredient or backup
 * @returns {string | null} Store name, or null when there is neither
 */
export function itemStore(ingredient) {
  return storeText(ingredient?.store) || getStoreFromUrl(ingredient?.productUrl);
}

/**
 * The Store field's value once the user has entered a Product URL. A store
 * already there is kept; a blank one takes the URL's store.
 *
 * @param {unknown} store - The Store field's current value
 * @param {unknown} url - The Product URL just entered
 * @returns {string} The value for the Store field, '' when there is none
 */
export function storeAfterUrl(store, url) {
  if (storeText(store)) return store;
  const name = getStoreFromUrl(url) ?? '';
  // An unknown host's name can be longer than the API accepts for a store.
  return [...name].length > STORE_MAX_LENGTH ? '' : name;
}

// What follows the serving size when OCR returns the whole label on one line.
const AFTER_SERVING_SIZE = /servings\s+per|amount\s+per|calories|total\s+fat/i;

/**
 * Parse nutrition label text and extract macros
 * @param {string} text - OCR extracted text from nutrition label
 * @returns {object} Parsed nutrition data
 */
export function parseNutritionLabel(text) {
  const result = {
    servingSize: null,
    servingSizeQuantity: null,
    servingSizeUnit: null,
    servingsPerContainer: null,
    calories: null,
    protein: null,
    carbs: null,
    fat: null,
    density: null,
  };

  // Normalize text: convert to lowercase, remove extra spaces
  const normalizedText = text.toLowerCase().replace(/\s+/g, ' ');
  

  // Extract serving size (keep original case for display)
  const servingSizePatterns = [
    /serving size[:\s]+([^\n]+?)(?=\n|$)/i,
    /servings?[:\s]+([0-9.]+\s*[a-z]+[^\n]*?)(?=\n|$)/i,
  ];

  for (const pattern of servingSizePatterns) {
    const match = text.match(pattern);
    if (match) {
      result.servingSize = match[1].trim();
      const parsedServing = parseServingSize(result.servingSize.split(AFTER_SERVING_SIZE)[0]);
      result.servingSizeQuantity = parsedServing.quantity;
      result.servingSizeUnit = parsedServing.unit;
      result.density = densityFromServing(result.servingSize) ?? null;
      break;
    }
  }

  // Extract servings per container
  const servingsPerContainerPatterns = [
    /servings per container[:\s]+(?:about\s+)?(\d+\.?\d*)/i,
    // Current FDA label: the number comes first ("8 servings per container",
    // "about 8 servings per container"; OCR may drop the space: "8servings").
    /(\d+\.?\d*)\s*servings per container/i,
    /about\s+(\d+\.?\d*)\s+servings/i,
  ];

  for (const pattern of servingsPerContainerPatterns) {
    const match = normalizedText.match(pattern);
    if (match) {
      result.servingsPerContainer = parseFloat(match[1]);
      break;
    }
  }

  // Extract calories
  // Patterns: "Calories 120", "120 Calories", "Calories: 120", etc.
  const caloriesPatterns = [
    /calories[:\s]+(\d+)/i,
    /(\d+)\s*calories/i,
    /cal[:\s]+(\d+)/i,
  ];

  for (const pattern of caloriesPatterns) {
    const match = normalizedText.match(pattern);
    if (match) {
      result.calories = parseInt(match[1]);
      break;
    }
  }

  // Extract protein
  // Patterns: "Protein 10g", "Protein: 10 g", "10g protein", etc.
  const proteinPatterns = [
    /protein[:\s]+(\d+\.?\d*)\s*g/i,
    /(\d+\.?\d*)\s*g?\s*protein/i,
  ];

  for (const pattern of proteinPatterns) {
    const match = normalizedText.match(pattern);
    if (match) {
      result.protein = parseFloat(match[1]);
      break;
    }
  }

  // Extract total carbohydrates
  // Patterns: "Total Carbohydrate 30g", "Carbs: 30g", etc.
  // "Total Carbohydrate" is the value we want. Fiber and sugar lines sit
  // underneath it and must not be picked up by the looser patterns.
  const carbsPatterns = [
    /total carbohydrate[:\s]+(\d+\.?\d*)\s*g/i,
    /carbohydrate[:\s]+(\d+\.?\d*)\s*g/i,
    /carbs?[:\s]+(\d+\.?\d*)\s*g/i,
    /(\d+\.?\d*)\s*g?\s*carb/i,
  ];

  for (const pattern of carbsPatterns) {
    const match = normalizedText.match(pattern);
    if (match) {
      result.carbs = parseFloat(match[1]);
      break;
    }
  }

  // Extract total fat
  // Patterns: "Total Fat 8g", "Fat: 8g", etc.
  // "Total Fat" is the value we want. The looser patterns must not match a
  // "Saturated Fat" or "Trans Fat" line and report it as total fat.
  const fatPatterns = [
    /total fat[:\s]+(\d+\.?\d*)\s*g/i,
    /(?<!saturated |trans |monounsaturated |polyunsaturated )\bfat[:\s]+(\d+\.?\d*)\s*g/i,
    /(\d+\.?\d*)\s*g?\s*(?<!saturated |trans )fat/i,
  ];

  for (const pattern of fatPatterns) {
    const match = normalizedText.match(pattern);
    if (match) {
      result.fat = parseFloat(match[1]);
      break;
    }
  }

  return result;
}

/**
 * Check if parsed data contains any valid nutrition information
 * @param {object} parsedData - Result from parseNutritionLabel
 * @returns {boolean} True if at least one macro was found
 */
export function hasValidNutritionData(parsedData) {
  return (
    parsedData.calories !== null ||
    parsedData.protein !== null ||
    parsedData.carbs !== null ||
    parsedData.fat !== null
  );
}

/**
 * Format nutrition data for display
 * @param {object} parsedData - Result from parseNutritionLabel
 * @returns {string} Formatted summary
 */
export function formatNutritionSummary(parsedData) {
  const parts = [];
  
  if (parsedData.servingSizeQuantity !== null && parsedData.servingSizeUnit) {
    parts.push(`Serving Size: ${parsedData.servingSizeQuantity} ${parsedData.servingSizeUnit}`);
  } else if (parsedData.servingSize) {
    parts.push(`Serving Size: ${parsedData.servingSize}`);
  }
  if (parsedData.servingsPerContainer) {
    parts.push(`Servings per container: ${parsedData.servingsPerContainer}`);
  }
  if (parsedData.calories !== null) {
    parts.push(`${parsedData.calories} cal per serving`);
  }
  if (parsedData.protein !== null) {
    parts.push(`${parsedData.protein}g protein`);
  }
  if (parsedData.carbs !== null) {
    parts.push(`${parsedData.carbs}g carbs`);
  }
  if (parsedData.fat !== null) {
    parts.push(`${parsedData.fat}g fat`);
  }

  return parts.join('\n');
}
