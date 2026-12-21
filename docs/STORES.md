# Stores and input methods

A living matrix: which grocery stores Meal Prep Pantry can work with, and which ways of getting a
product into the app exist for each. Update it whenever a store or an input method is added, a
source is verified, or its terms or limits change. Every source must be free (no monthly or usage
charge); a paid-only source is listed as ❌ with the reason.

Legend: ✅ in the app · 🟡 planned (a card exists) · ❓ exists, not yet verified (terms, limits or
behaviour) · ❌ no free, official route known.

Last updated: 2026-12-21 (Kroger exact product and price by UPC per store, FAC-530). Search link: every store with a site search has one (FAC-527). 2026-12-20: first version, from desk research; nothing below ❓ has been tried yet. Link → store: the real domains of the Kroger banners, Whole Foods, Aldi, Trader Joe's, Piggly Wiggly and Meijer are now recognised (FAC-526).

## Store-independent input methods

How a product's identity and nutrition get into the app, whatever store it is bought at.

| Method | Status | Gives | Limits and notes |
|---|---|---|---|
| Manual entry | ✅ | everything | always the fallback |
| Typed barcode → Open Food Facts | ✅ | name, brand, serving, macros, density | free, no key; thin for US store brands and produce; often per 100 g only |
| Camera barcode scan | ✅ | the barcode | BarcodeDetector on Chrome/Edge on Android and macOS; ZXing (WebAssembly) everywhere else, including iPhone Safari, which has no working BarcodeDetector; needs https; Permissions-Policy camera=(self) |
| Photo of a barcode (upload) | ✅ | the barcode | same decoders as the camera scan |
| Label photo → OCR (Tesseract) | ✅ | serving, servings per container, macros | least accurate; runs in the browser (meal ingredient rows) |
| Pasted label text | ✅ | serving, servings per container, macros | meal ingredient rows |
| Barcode + label photo (OCR fills nutrition the databases lack) | ✅ | barcode names the product, OCR fills serving, servings per container and macros | in the barcode "Check the product" dialog (Pantry and meal rows); offered first when the databases have no nutrition; the photo is not saved and the result is not written to any shared cache |
| USDA FoodData Central (Branded Foods) | 🟡 | name, brand, serving, macros, by GTIN/UPC | free API key (api.data.gov); strong US branded coverage |
| UPCitemdb (free plan) | ❓ | name, brand, image, size; recorded price range | no sign-up; 100 requests/day, 6/minute; search capped lower (20 or 40/day, sources disagree); no nutrition |
| Barcode + label photo combined | 🟡 | barcode names the product, OCR fills the numbers | for products the databases lack |
| Shared product cache (MongoDB, by GTIN) | 🟡 | any of the above, once | cuts third-party calls; every user benefits from one lookup |

## Stores

Columns:
- **Link → store**: a pasted product URL is recognised as this store (src/utils/nutritionParser.js storeMap).
- **Search link**: the app can open the store's own search for a barcode or name (no API).
  Built by src/utils/storeSearch.js (SEARCH_STORES, buildStoreSearchUrl) and shown on /items (Pantry) cards and
  /shopping-list rows: 'Search name' searches brand and name; 'Search barcode' searches the barcode's digits and
  shows only for an 8 to 14 digit code (many store sites do not find products by UPC). The store picker starts on
  the store of the item's Product URL, else the store last picked. Templates checked in a headless browser on
  2026-12-20: Whole Foods, Publix, Aldi, Sprouts and Wegmans land on results; Costco and Sam's Club redirect to
  the template used; Target, Safeway, Vons and Albertsons open their search page; the Kroger banners, Walmart,
  H-E-B, Amazon, Trader Joe's and Meijer refuse headless browsers, so their templates are not yet confirmed.
- **Exact product**: an official, free way to find this store's product for a barcode.
- **Price**: an official, free way to read this store's price.
- **Add to cart**: an official, free way to put items in the user's cart (web or app).

| Store | Link → store | Search link | Exact product | Price | Add to cart | Notes |
|---|---|---|---|---|---|---|
| Kroger family (Kroger, Ralphs, Fred Meyer, King Soopers, Fry's, Smith's, QFC, Harris Teeter, Dillons, Mariano's, ...) | ✅ kroger.com, ralphs.com, fredmeyer.com, kingsoopers.com, frysfood.com, smithsfoodanddrug.com, qfc.com, harristeeter.com, dillons.com, marianos.com | ✅ each banner on its own domain | ✅ Kroger Products API, by UPC (GET /api/product?upc=&locationId=) | ✅ per store location (stores by ZIP: GET /api/product?zip=) | ❓ Kroger Cart API (user signs in with Kroger, OAuth) | free developer account; Kroger's stated limits: Products 10,000 calls/day, Locations 1,600 calls/day per endpoint, shared by all clients (developer.kroger.com, read 2026-12-20); the app caches stores 24 h and prices 1 h and allows 100 uncached lookups per user per hour; checkout stays in Kroger's app/site. Best "real" integration candidate |
| Walmart | ✅ | ✅ | ❓ Walmart affiliate API (needs program approval) | ❓ same | ❓ affiliate add-to-cart URL | verify approval terms are free |
| Target | ✅ | ✅ | ❌ | ❌ | ❌ | no public API |
| H-E-B | ✅ | ✅ | ❌ | ❌ | ❌ | no public API; also on Instacart? verify |
| Costco | ✅ | ✅ | ❌ | ❌ | ❌ | via Instacart in many areas |
| Sam's Club | ✅ | ✅ | ❌ | ❌ | ❌ | |
| Amazon / Amazon Fresh | ✅ | ✅ | ❓ Product Advertising API (needs an Associates account with sales) | ❓ same | ❓ cart-add URL | verify the free terms |
| Whole Foods | ✅ wholefoodsmarket.com (also whole-foods-market.com, whole-foods.com, wholefoods.com) | ✅ | ❌ | ❌ | via Amazon ❓ | |
| Albertsons family (Safeway, Vons, Albertsons, ...) | ✅ safeway, vons, albertsons | ✅ Safeway, Vons, Albertsons | ❌ | ❌ | ❌ | via Instacart |
| Aldi | ✅ aldi.us (also aldi.com) | ✅ | ❌ | ❌ | ❌ | via Instacart |
| Publix | ✅ | ✅ | ❌ | ❌ | ❌ | via Instacart |
| Trader Joe's | ✅ traderjoes.com (also trader-joes.com) | ✅ | ❌ | ❌ | ❌ | no online ordering |
| Sprouts | ✅ | ✅ | ❌ | ❌ | ❌ | via Instacart |
| Wegmans | ✅ | ✅ | ❌ | ❌ | ❌ | |
| Piggly Wiggly | ✅ pigglywiggly.com (also piggly-wiggly.com) | ❌ independent franchise sites, no shared search | ❌ | ❌ | ❌ | |
| Meijer | ✅ meijer.com | ✅ | ❌ | ❌ | ❌ | |
| Instacart (many stores) | ✅ | n/a | ❌ | ❌ | ❓ Developer Platform "shopping list page" link: user picks the store and checks out | pricing and terms unverified; an API key may unlock one endpoint at first |
| DoorDash | ✅ | n/a | ❌ | ❌ | ❌ | |

## Your own data (every store)

| Method | Status | Notes |
|---|---|---|
| Price you enter, remembered per item per store | 🟡 | builds a personal price history; "cheapest place I've bought this" |
| Store chosen per item (not only from a URL) | 🟡 | lets the shopping list group items with no link |

## Sources

- Kroger public APIs (third-party docs): https://developers.qodex.ai/the-kroger-co-s-public/kroger-public-apis ; official portal: https://developer.kroger.com
- UPCitemdb plans and limits: https://www.upcitemdb.com/wp/docs/main/plan , https://www.upcitemdb.com/wp/docs/main/development/api-rate-limits/
- Instacart Developer Platform: https://docs.instacart.com/developer_platform_api/api/products/create_shopping_list_page , FAQ https://docs.instacart.com/developer_platform_api/faq
- BarcodeDetector support: https://caniuse.com/mdn-api_barcodedetector_barcodedetector ; iOS 18 regression https://bugs.webkit.org/show_bug.cgi?id=281848

## Where items are entered in the app

- Typed barcode lookup on /items (Open Food Facts, then the "Check the product" dialog): type the
  8 to 14 digits in the Barcode field and choose "Look up". Works in every supported browser.
- Barcode photo (BarcodeDetector or ZXing WebAssembly): "Scan a barcode photo" reads UPC-A, UPC-E,
  EAN-13, EAN-8 or ITF-14 from a photo in the browser, fills the Barcode field and runs the same
  lookup. BarcodeDetector is used on Chrome and Edge on Android and macOS; every other current
  browser (Safari on iPhone, iPad and Mac, Firefox, Chrome and Edge on Windows and Linux) uses the
  self-hosted ZXing WebAssembly decoder, loaded on first use.
- Camera scan: "Scan with camera" opens a live rear-camera preview, reads about four frames a
  second with the same decoders (BarcodeDetector on Chrome and Edge on Android and macOS, ZXing
  WebAssembly everywhere else, including Safari on iPhone), and fills and looks up the first code
  with a valid check digit. Frames stay in the browser. A denied or missing camera closes the
  scanner with a toast pointing to the photo or typing; without navigator.mediaDevices (an http
  page or an old browser) the button is not shown. vercel.json sends Permissions-Policy
  camera=(self), microphone=(), geolocation=().
- Nutrition label photo (OCR) or pasted label text, on a meal's ingredient row
- Entry by hand on /items
- Scan groceries mode (/pantry/scan): look up, check and save one item after another; a barcode
  already on a saved item asks "Update {name}", "Add as a new size" or "Cancel"

The research behind the store side is in [research/add-to-cart.md](research/add-to-cart.md).
