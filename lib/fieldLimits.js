// Length and count limits for meal and pantry fields, shared by the API and
// the front end. Keep this file free of dependencies on other modules, so
// that Vite can bundle it. Lengths are in characters (Unicode code points).

// A meal's name, measured after trimming.
export const MEAL_NAME_MAX_LENGTH = 200;
// A meal's notes, measured as sent (they are stored untrimmed).
export const MEAL_NOTES_MAX_LENGTH = 5000;
// A meal ingredient's or pantry item's name, measured after trimming.
export const INGREDIENT_NAME_MAX_LENGTH = 200;
// A pantry item's brand, measured after trimming.
export const INGREDIENT_BRAND_MAX_LENGTH = 200;
// A meal ingredient's or pantry item's barcode, measured after trimming.
export const INGREDIENT_BARCODE_MAX_LENGTH = 64;
// A pantry item's package size text (such as '18 oz'), measured after trimming.
export const INGREDIENT_PACKAGE_SIZE_MAX_LENGTH = 100;
// A meal ingredient's or pantry item's product URL, measured after trimming.
export const PRODUCT_URL_MAX_LENGTH = 2048;
// A meal ingredient's or pantry item's store name, measured after trimming.
export const STORE_MAX_LENGTH = 60;
// A meal ingredient's or pantry item's notes, measured as sent.
export const INGREDIENT_NOTES_MAX_LENGTH = 1000;
// The legacy servingSize label on a meal ingredient (from label scans).
export const INGREDIENT_SERVING_SIZE_TEXT_MAX_LENGTH = 200;
// A meal ingredient's id or sourceIngredientId, when sent as text.
export const INGREDIENT_ID_MAX_LENGTH = 100;
// The most ingredients one meal may have.
export const MEAL_MAX_INGREDIENTS = 200;
// The most backup items one linked meal ingredient may have.
export const MEAL_MAX_BACKUP_ITEMS = 10;
