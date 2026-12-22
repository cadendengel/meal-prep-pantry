# Stores and input methods

A living matrix: which grocery stores Meal Prep Pantry can work with, and which ways of getting a
product into the app exist for each. Update it whenever a store or an input method is added, a
source is verified, or its terms or limits change. Every source must be free (no monthly or usage
charge); a paid-only source is listed as ❌ with the reason.

Legend: ✅ in the app · 🟡 planned (a card exists) · ❓ exists, not yet verified (terms, limits or
behaviour) · ❌ no free, official route known.

Last updated: 2026-12-22 (Price history per item per store, FAC-533). 2026-12-21: Store chosen per item, FAC-532; Kroger exact product and price by UPC per store, FAC-530. 2026-12-20: first version, from desk research; nothing below ❓ has been tried yet. Walmart, Amazon / Amazon Fresh, Whole Foods and Instacart terms read from the programs' own pages (see Verified under Stores; FAC-528). Search link: every store with a site search has one (FAC-527). Link → store: the real domains of the Kroger banners, Whole Foods, Aldi, Trader Joe's, Piggly Wiggly and Meijer are now recognised (FAC-526).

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
- **Link → store**: a pasted product URL is recognised as this store (src/utils/nutritionParser.js STORE_MAP).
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
| Walmart | ✅ | ✅ | ❓ Walmart affiliate API: `/items?upc=` exists (open: no fee, rate limit or API-key step is on any readable official page) | ❓ same endpoint ("real time item status including price and availability"; open: same fee and limit gap) | ❓ open: whether the API returns an add-to-cart URL (the response spec pages are JavaScript-only and could not be read) | no charge is stated. Joining is through Impact Radius at Walmart's sole discretion, and terms (Verified, below) ban price tracking/alerting and require price data refreshed within 24 hours. A pricing or cart use must stay inside them |
| Target | ✅ | ✅ | ❌ | ❌ | ❌ | no public API |
| H-E-B | ✅ | ✅ | ❌ | ❌ | ❌ | no public API; also on Instacart? verify |
| Costco | ✅ | ✅ | ❌ | ❌ | ❌ | via Instacart in many areas |
| Sam's Club | ✅ | ✅ | ❌ | ❌ | ❌ | |
| Amazon / Amazon Fresh | ✅ | ✅ | ❌ PA-API 5 is deprecated (calls return 403); its successor, the Creators API, needs an Associates account with at least 10 qualifying sales in the past 30 days, and GetItems takes ASINs only (no UPC input) | ❌ same gate: Creators API price (`offersV2`) needs those sales | ❌ the Creators API has no cart operation; the PA-API add-to-cart page redirects to the deprecation notice | free of charge, but access is lost after 30 days without qualifying referred sales (this app has none). Starting limit 1 request/second and 8,640/day, rising with shipped revenue |
| Whole Foods | ✅ wholefoodsmarket.com (also whole-foods-market.com, whole-foods.com, wholefoods.com) | ✅ | ❌ | ❌ | ❌ via Amazon: the Amazon row's gate and no-cart finding apply | the Creators API US search indexes list "Grocery & Gourmet Food" but no Whole Foods or Fresh index |
| Albertsons family (Safeway, Vons, Albertsons, ...) | ✅ safeway, vons, albertsons | ✅ Safeway, Vons, Albertsons | ❌ | ❌ | ❌ | via Instacart |
| Aldi | ✅ aldi.us (also aldi.com) | ✅ | ❌ | ❌ | ❌ | via Instacart |
| Publix | ✅ | ✅ | ❌ | ❌ | ❌ | via Instacart |
| Trader Joe's | ✅ traderjoes.com (also trader-joes.com) | ✅ | ❌ | ❌ | ❌ | no online ordering |
| Sprouts | ✅ | ✅ | ❌ | ❌ | ❌ | via Instacart |
| Wegmans | ✅ | ✅ | ❌ | ❌ | ❌ | |
| Piggly Wiggly | ✅ pigglywiggly.com (also piggly-wiggly.com) | ❌ independent franchise sites, no shared search | ❌ | ❌ | ❌ | |
| Meijer | ✅ meijer.com | ✅ | ❌ | ❌ | ❌ | |
| Instacart (many stores) | ✅ | n/a | ❌ | ❌ | ❌ Developer Platform "shopping list page" link: needs an approved application, and Instacart is "currently not accepting new applications" | no fee is stated. Applicants must be 18+ and "a registered business or resident of the US or Canada"; approval is in Instacart's sole discretion. The link takes UPCs but returns only a URL (no product or price), and the FAQ says directing users to a specific store is not supported |
| DoorDash | ✅ | n/a | ❌ | ❌ | ❌ | |

### Verified

Read from each program owner's own pages. Nothing is built on any of them; no account was created.

**Walmart affiliate API (checked 2026-12-20).** Join: through Impact Radius; applicants must be of majority age and not a Walmart employee, and Walmart "may accept or reject any application in our sole discretion" and approves each website that links to it; every API call takes your Impact Radius publisher id. No fee is stated on the pages that could be read, and no rate limit is published on them either. The API's `/items` endpoint takes `upc` or `ids` and returns "real time item status including price and availability"; `/search` returns up to 25 items. The pages that would show the response fields (any add-to-cart URL) and the key-creation steps are JavaScript-only and could not be read, so those stay open (❓ in the row). Terms (sections 1-16 read in full): no price tracking or price alerting, no re-distributing the datafeed or product information to a third party, update price and availability within 24 hours, show only prices Walmart provides; they are written for linking affiliate sites and do not say whether they cover an app using the API. URLs: https://walmart.io/apidocs/affiliates/introduction , https://walmart.io/apidocs/affiliates/affiliate-marketing-api , https://affiliates.walmart.com/ , https://affiliates.walmart.com/terms

**Amazon Product Advertising API (checked 2026-12-20).** PA-API 5 "has been deprecated and is being replaced by the Creators API"; its documentation URLs redirect to the deprecation notice, and calls return HTTP 403 `AccessDeniedException`; no retirement date is stated. The Creators API is free of charge (the Associates program "is free to join") but needs an accepted Associates account with "at least 10 qualifying sales within the past 30 days", and an account "will lose access to Creators API if it has not generated qualified referring sales for a consecutive 30-day period". Limits: 1 request/second and 8,640/day for the first 30 days, then one extra request/day per five cents of shipped revenue (one extra request/second per $4,320 in 30 days, up to 10/second). GetItems takes ASINs only (up to 10), SearchItems takes keywords (barcodes are not documented), and price needs the `offersV2.listings.price` resource; there is no cart operation. The Associates policies (the reader summarised part of that page, so re-read it before building) restrict price display and caching (non-image data about 24 hours), client-side apps and price tracking, and say tags "should only be used to benefit from Amazon Associates commissions". URLs: https://affiliate-program.amazon.com/creatorsapi/docs/en-us/paapiv5-deprecation , https://affiliate-program.amazon.com/creatorsapi/docs/en-us/introduction , https://affiliate-program.amazon.com/creatorsapi/docs/en-us/onboarding/register-for-creators-api , https://affiliate-program.amazon.com/creatorsapi/docs/en-us/concepts/api-rates , https://affiliate-program.amazon.com/creatorsapi/docs/en-us/api-reference/operations/get-items , https://affiliate-program.amazon.com/creatorsapi/docs/en-us/api-reference/operations/search-items , https://affiliate-program.amazon.com/creatorsapi/docs/en-us/locale-reference/united-states , https://affiliate-program.amazon.com/help/operating/agreement , https://affiliate-program.amazon.com/help/operating/policies

**Instacart Developer Platform (checked 2026-12-20).** Join: apply with contact and business details and the intended use; applicants must be 18+ and "a registered business or resident of the US or Canada"; Instacart may approve or reject "in its sole discretion"; about 30-40 days from access request to demo approval and production key; and the page says "We are currently not accepting new applications" with no waitlist. No fee or commission is stated; the Developer Terms say Instacart may add "fees for previously free features" and may set request limits "in our sole discretion" (no numbers are published on the pages read). The shopping-list endpoint (`POST /idp/v1/products/products_link`) accepts `upcs` and returns only a `products_link_url`: no product data and no price; the user opens it, picks a store and checks out, and the FAQ says directing users to a specific store is not supported (the endpoint page says the user can select one). Terms forbid showing "priced items from multiple retailers on the same screen", moving items between retailer baskets, and any checkout other than Instacart's; Instacart Data must be deleted on request. Live integrations "will be able to sign up as affiliate partners and receive commissions", with no rates given. URLs: https://company.instacart.com/business/developers , https://docs.instacart.com/developer_platform_api/get_started/overview , https://docs.instacart.com/developer_platform_api/api/products/create_shopping_list_page , https://docs.instacart.com/developer_platform_api/faq , https://docs.instacart.com/developer_platform_api/guide/terms_and_policies/developer_terms

## Your own data (every store)

| Method | Status | Notes |
|---|---|---|
| Price you enter, remembered per item per store | ✅ | each item save records the price with its store and date; the item card shows the last price paid per store and the cheapest one |
| Store chosen per item (not only from a URL) | ✅ | a Store box on each item, filled from the Product URL when blank; the shopping list and meal page use it, else the link's store |

## Sources

- Kroger public APIs (third-party docs): https://developers.qodex.ai/the-kroger-co-s-public/kroger-public-apis ; official portal: https://developer.kroger.com
- UPCitemdb plans and limits: https://www.upcitemdb.com/wp/docs/main/plan , https://www.upcitemdb.com/wp/docs/main/development/api-rate-limits/
- Instacart Developer Platform: https://docs.instacart.com/developer_platform_api/api/products/create_shopping_list_page , FAQ https://docs.instacart.com/developer_platform_api/faq
- Walmart affiliate API: https://walmart.io/apidocs/affiliates/introduction , https://walmart.io/apidocs/affiliates/affiliate-marketing-api , https://affiliates.walmart.com/ , https://affiliates.walmart.com/terms
- Amazon Creators API (successor to PA-API 5): https://affiliate-program.amazon.com/creatorsapi/docs/en-us/paapiv5-deprecation , https://affiliate-program.amazon.com/creatorsapi/docs/en-us/introduction , https://affiliate-program.amazon.com/creatorsapi/docs/en-us/onboarding/register-for-creators-api , https://affiliate-program.amazon.com/creatorsapi/docs/en-us/concepts/api-rates , https://affiliate-program.amazon.com/creatorsapi/docs/en-us/api-reference/operations/get-items , https://affiliate-program.amazon.com/creatorsapi/docs/en-us/api-reference/operations/search-items , https://affiliate-program.amazon.com/creatorsapi/docs/en-us/locale-reference/united-states , https://affiliate-program.amazon.com/help/operating/agreement , https://affiliate-program.amazon.com/help/operating/policies
- Instacart developer program and terms: https://company.instacart.com/business/developers , https://docs.instacart.com/developer_platform_api/get_started/overview , https://docs.instacart.com/developer_platform_api/guide/terms_and_policies/developer_terms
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
