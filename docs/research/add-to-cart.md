# Add to cart: per-store routes, terms, sources and a recommended order

Research for FAC-498, read 2026-12-20. Written for Caden's review before any build card is filed.

**Question:** for each store, is there an official, free way for Meal Prep Pantry to put a meal's
items into the signed-in user's cart (an API with OAuth, a cart-add URL, or an app deep link or
universal link)? If so, what does the user have to do, and what do the terms say?

**Method and rules**

- Only official, documented routes count: the store's or platform's own developer, affiliate, help
  or terms pages. Third-party write-ups (API mirrors, blogs, PyPI packages, Stack Overflow) are
  leads only. A claim that only they support is marked **unverified**.
- Scraping, browser automation, and unofficial or private APIs are out. They are listed once under
  [Excluded routes](#excluded-routes) and never recommended.
- "Free" means no fee to use the API or link. A route that needs a production review, an affiliate
  approval or a partner contract is **needs approval**, and the Terms notes say what is tied to
  sales.
- Nothing was tested on a phone. App versus website comes from the documentation, or it is marked
  unverified.
- Some pages could not be read: they are JavaScript-only, bot-blocked or gone. The section that
  needs them says so, and [Sources](#sources) lists every URL with what it showed.
- Each fact carries a source tag like [K1] that points to [Sources](#sources).

## Summary table

| Store | Route | Official and free | User must | Store location | Exact product | Mobile app / Website | Terms notes |
|---|---|---|---|---|---|---|---|
| Kroger family | Kroger Public Cart API: `PUT` add to cart, OAuth 2 authorization code [K2][K4] | yes | Sign in with Kroger and approve access (OAuth consent) [K4][K6] | Products are priced and stocked per `locationId` [K3]. Whether the cart follows the user's store on kroger.com is unverified | UPC: Kroger's cart items carry a 13-digit `upc` [K8] | Cart lives in the user's Kroger account. That it shows in both the Kroger app and kroger.com is unverified | Free self-service registration [K1]. 5,000 cart calls a day, shared by all clients [K2][K7]. Items only on the user's explicit request; no storing data derived from cart adds [K5] |
| Walmart | None found. The "affiliate add-to-cart URL" is not documented on any Walmart page that could be read [W1][W2][W3] | no | — | — | — | — | Affiliate program on Impact, free, approval at Walmart's discretion, up to 4% [W2]. No cart or checkout API in the developer portal [W4] |
| Target | None found [T1][T2] | no | — | — | — | — | Target Partners affiliate program on Impact, free to join [T2]; no cart link documented. Instacart: unverified [I15] |
| H-E-B | None found [H1] | no | — | — | — | — | H-E-B runs its own curbside and delivery [H1]. No Instacart store page found [I14] |
| Costco | None of its own [C1]. Instacart shopping list link reaches it [C2][I10] | needs approval (via Instacart) | Via Instacart: pick Costco, sign in to Instacart | Via Instacart: the user's Instacart store choice | Via Instacart: UPC preferred, name search fallback [I1] | Via Instacart: app or web [I6] | Costco Same-Day is "Powered by Instacart" [C2]. Instacart terms apply |
| Sam's Club | None found (samsclub.com blocks automated reads [S1]). Instacart reaches it [I11] | needs approval (via Instacart) | Via Instacart: pick Sam's Club, sign in to Instacart | Via Instacart | Via Instacart: UPC preferred, name search fallback [I1] | Via Instacart: app or web [I6] | Instacart terms apply. Whether a Sam's Club membership is needed on Instacart is unverified |
| Amazon / Whole Foods | Add-to-cart form `amazon.com/gp/aws/cart/add.html`, documented only on a 2009 Associates page [A2]. The PA-API 5 page now redirects to a deprecation notice [A1] | no (current docs for it could not be found) | Have an Amazon account; Associates tag on the link [A2][A4] | No location parameter documented [A2] | ASIN or OfferListingId [A2]. The app stores no ASIN | Website. Links in client-side apps are barred unless the app is approved [A4] | Associates: free to join [A6], 1% on grocery [A5]. PA-API 5 is deprecated for the Creators API [A1][A3]. Whole Foods: unverified |
| Albertsons family | None found [B1]. Instacart reaches Safeway and Vons [I12][I13] and Albertsons-banner stores [B2] | needs approval (via Instacart) | Via Instacart: pick the banner store, sign in to Instacart | Via Instacart | Via Instacart: UPC preferred, name search fallback [I1] | Via Instacart: app or web [I6] | Instacart terms apply |
| Aldi | None of its own. Instacart reaches it [I9][D1] | needs approval (via Instacart) | Via Instacart: pick Aldi, sign in to Instacart | Via Instacart | Via Instacart: UPC preferred, name search fallback [I1] | Via Instacart: app or web [I6] | Aldi's own FAQ covers its Instacart delivery [D1]. Instacart terms apply |
| Publix | None of its own. publix.com's delivery link hands off to Instacart [P1][I8] | needs approval (via Instacart) | Via Instacart: pick Publix, sign in to Instacart | Via Instacart | Via Instacart: UPC preferred, name search fallback [I1] | Via Instacart: app or web [I6] | Instacart terms apply |
| Instacart | Developer Platform "Create shopping list page": `POST /idp/v1/products/products_link` returns a link [I1] | needs approval (production key review) [I4][I5] | Open the link, pick a store, sign in to or create an Instacart account, check out on Instacart [I2][I3] | The user picks the store. Partners cannot preselect one [I3] | `upcs` or `product_ids` per line item, with the name as search fallback [I1]. The FAQ says name only "for now" [I3] | Link opens the Instacart app on iOS and Android; iOS may open the web app [I3] | API price not stated. Optional Impact affiliate commission [I7]. No multi-retailer price screens, no own checkout [I5] |

## Kroger family

Kroger, Ralphs, Fred Meyer, King Soopers, Fry's, Smith's, QFC, Harris Teeter and the other Kroger
banners.

**Starting point: "Kroger Cart API (OAuth, add to cart, checkout at Kroger)". Verdict: holds,
with limits.**

- **Route.** Yes. Kroger's Public APIs include a Cart API that "allows you to add an item to an
  authenticated customer's cart". It has one operation: Add to cart, `PUT` [K2]. Reading, listing
  or deleting cart items is in the Partner Carts API only [K9]. Partner APIs need "a contractual
  agreement with Kroger" and are "not available through our self-service app registration" [K10].
  So the public route can add items but cannot show the user what is already in their cart.
- **What the user must do.** Sign in with Kroger and approve the requested scopes. The Cart API
  needs the OAuth 2 Authorization Code grant, which "allows the application to request permission
  from the customer to make API requests on their behalf" [K4]. The authorize URL is
  `https://api.kroger.com/v1/connect/oauth2/authorize`, with `redirect_uri` (the app's registered
  redirect URL) and PKCE (`code_challenge`, `code_challenge_method=S256`) [K6]. Access tokens last
  30 minutes. Refresh tokens last six months and are single-use [K4]. Kroger's tutorial requests
  the scope `cart.basic:rw` [K6]. The exact scope a public app is granted for the Cart API could
  not be read (the API reference page needs a login), so the scope name is unverified.
  Third-party mirrors name it `cart.basic:write`.
- **Store location.** The Products API returns price, fulfillment (in store, delivery, curbside)
  and stock only when the request includes `filter.locationId` [K3]. The Locations API finds
  stores [K11]. The Partner cart example tags each item with `"modality": "PICKUP"` [K8]. Whether
  the public add-to-cart call takes a location, or uses the store the user chose on kroger.com, is
  unverified: the public request schema could not be read.
- **Exact product.** By UPC. The partner tutorial says adding items needs "a `UPC` returned from a
  product request". Its examples use 13-digit, zero-padded values such as `0001111041600`, which
  matches the Products API `productId` for the same milk [K8][K3]. The app's barcode is a
  printed UPC-A or EAN with its check digit. The example suggests Kroger's form drops the check
  digit and left-pads to 13 digits (`011110416001` → `0001111041600`), but that is inferred from
  one example: **unverified**. A safe proof of concept looks the product up first (`GET
  /v1/products?filter.term=...` or `filter.productId=...`) and sends the `upc` Kroger returns.
- **Mobile app / website.** Items go into the user's Kroger account cart. That the same cart shows
  in the Kroger app and on the banner's website is likely but **unverified**: no Kroger page read
  says so.
- **Terms.**
  - Registration is self-service and free: create an account, register an application, and get
    a client id and secret [K1]. No fee is mentioned on any page read.
  - Rate limits apply "equally across all clients": Cart 5,000 calls a day, Identity 5,000,
    Products 10,000, Locations 1,600 per endpoint [K2][K3][K7][K11]. Because the limit is shared
    per endpoint, not per client, a busy period for other apps could exhaust it [K7].
  - Testing the Cart API needs a real Kroger account in production, because the certification
    environment has no user accounts [K7].
  - Acceptable use [K5]:
    - Allowed: adding items and raising quantities, and caching cart data only while the user's
      session is open.
    - Prohibited: adding items "without their knowledge", "tracking, sharing, or storing data
      derived from items added to a customer's cart", comparing products or prices among other
      retailers, altering product data, and storing data about the customer's location.
  - Branding guidelines exist [K12] but could not be read in a useful form (the page is mostly
    embedded images).
- **Instacart coverage.** Not needed: Kroger has its own route. Whether Kroger banners are also
  on Instacart was not checked.

## Walmart

**Starting point: "Walmart affiliate add-to-cart URL". Verdict: does not hold (unverified).**

- **Route.** None found. No Walmart-owned page that could be read documents an add-to-cart URL or
  a cart API for third parties:
  - affiliates.walmart.com and its FAQ say nothing about cart links [W1][W2].
  - affiliates.walmart.com/apidocs returns 404 [W3].
  - walmart.io (where the Affiliate API docs live) renders only a JavaScript shell [W5].
  - developer.walmart.com lists Marketplace, supplier, carrier and advertising programs, with no
    cart or checkout API [W4].
  - The `affil.walmart.com/cart/addToCart?items=` pattern and an `addToCartUrl` field in Affiliate
    API responses appear only in third-party posts, so they do not count here.
- **What the user must do / store location / exact product / app or website.** Not applicable:
  there is no documented route.
- **Terms.**
  - The affiliate program runs on Impact ("Walmart.com uses Impact Radius as our Affiliate Service
    Provider"). Applications are reviewed "at our sole discretion", joining is free, and commission
    is "up to 4%" on eligible sales [W2].
  - Walmart's developer terms limit linking to API materials from anywhere but the registered
    developer application (section 4.4) [W6].
  - walmart.com's help center blocks automated reads ("Robot or human?"), so Walmart's own
    help pages were not read [W7].
- **Instacart coverage.** No Walmart store page on Instacart was checked. Walmart is assumed not to
  be on Instacart, but that is **unverified**.
- **To settle it.** A person signed in to walmart.io could read the Affiliate API reference and
  check whether its product responses include a documented cart URL and what the terms allow.

## Target

- **Route.** None found:
  - developer.target.com returns an empty page [T1].
  - partners.target.com is the Target Partners affiliate program. It runs on Impact and is free to
    join, with banners, widgets and links [T2]. No page read documents a cart link or cart API.
  - Target's own same-day delivery is linked from target.com ("Shop Same Day Delivery") [T3].
- **User / location / exact product / app or website.** Not applicable.
- **Terms.** Affiliate links only (Impact). The program terms sit inside Impact and were not read.
- **Instacart coverage.** **Unverified.** instacart.com/store/target returned only a title,
  "Target New Delivery Near Me | Instacart", with no storefront content [I15]. So whether the
  shopping list link can reach Target is not established.

## H-E-B

- **Route.** None found. heb.com is H-E-B's own curbside pickup and delivery site ("H-E-B |
  Curbside Pickup & Grocery Delivery | HEB.com"). It also lists Favor Delivery, another H-E-B
  business. No developer or affiliate page was found [H1].
- **User / location / exact product / app or website.** Not applicable.
- **Terms.** None to report: there is no third-party program.
- **Instacart coverage.** Not found: instacart.com/store/heb returns 404 [I14], and heb.com does
  not mention Instacart [H1]. Treat H-E-B as unreachable by any official route (**unverified**
  that it is absent from Instacart under another name).

## Costco

- **Route.** None of its own: costco.com/affiliate returns 404, and no Costco developer page was
  found [C1].
- **Instacart coverage.** Yes. Costco's own same-day page redirects to sameday.costco.com, which
  says "Costco Same-Day Powered by Instacart" [C2]. Instacart has a Costco store page ("Costco
  Delivery or Pickup") [I10]. Through the shopping list link, the user picks Costco on Instacart
  [I2].
- **User must.** Via Instacart: open the link, pick Costco, sign in to Instacart [I2].
- **Store location.** The user's Instacart store choice [I2].
- **Exact product.** Via Instacart: by UPC when sent, otherwise a name search [I1]. Costco's item
  numbers are not used ("SKU numbers are not a supported method") [I3].
- **Mobile app / website.** Via Instacart: app or web [I3].
- **Terms.** Instacart's apply (see [Instacart](#instacart)). Whether Instacart's Costco prices or
  membership rules differ from the warehouse is outside this card.
- **Regions.** US and Canada are the documented scope of Instacart retailer lookup [I2]. Costco's
  own page gives no coverage map [C2].

## Sam's Club

- **Route.** None found. samsclub.com blocks automated reads ("Let us know you're human"), so its
  own pages could not be checked [S1]. Treat Sam's Club's own route as **unverified**, not proven
  absent.
- **Instacart coverage.** Yes: Instacart has a "Sam's Club Delivery Near Me" store page with
  products [I11]. Through the shopping list link, the user can pick it [I2].
- **User must / location / exact product / app or website.** As for Costco, via Instacart.
- **Terms.** Instacart's apply. Whether the user needs a Sam's Club membership to order there on
  Instacart is **unverified**.

## Amazon / Whole Foods

**Starting point: "Amazon cart-add URL through Associates". Verdict: partly holds. The URL
form exists, but its current documentation is gone and the terms limit it.**

- **Route.**
  - The add-to-cart form posts to `https://www.amazon.com/gp/aws/cart/add.html`. It takes
    `ASIN.n` (or `OfferListingId.n`) with `Quantity.n`, numbered 1, 2, 3 for several items, plus
    `AssociateTag`. It also lists an `AWSAccessKeyId` field [A2]. That page is a 2009-era
    Associates developer guide still hosted on Amazon's image server.
  - The current PA-API 5 copy (webservices.amazon.com/paapi5/documentation/add-to-cart-form.html)
    now redirects to a notice that "PA-API 5 has been deprecated and is being replaced by the
    Creators API". PA-API 5 calls now get HTTP 403 [A1].
  - The Creators API migration guide does not mention an add-to-cart form [A3]. So whether Amazon
    still supports this form for Associates is **unverified**.
- **What the user must do.** Have, or sign in to, an Amazon account when the link opens. Amazon's
  page shows the items to add. Whether they land straight in a signed-in cart is **unverified**:
  the current page is gone.
- **Store location.** No location or delivery parameter is documented [A2].
- **Exact product.** By ASIN or OfferListingId only [A2]. The app stores neither, and Amazon does
  not document a UPC-to-cart path.
- **Mobile app / website.** amazon.com website. Associates policy bars Special Links "on or in
  connection with any client-side software application … on any device, including computers,
  mobile phones, tablets" other than Approved Mobile Applications [A4]. Meal Prep Pantry is a web
  app, not a client-side app, so this probably does not bar it, but that reading is
  **unverified**.
- **Terms.**
  - Associates is "free to join" [A6]. Links must carry the assigned Associates ID [A4].
  - The required disclosure, "As an Amazon Associate I earn from qualifying purchases", must
    appear [A7].
  - Prices and availability may be shown only if Amazon serves them or through Creators API or
    PA-API [A4].
  - Grocery and Amazon Fresh earn 1.00% [A5].
  - The sales rules seen in the starting matrix (3 qualifying sales within 180 days to keep the
    account; PA-API access needing sales) were not found on the pages read: **unverified** [A4][A5].
  - Creators API use needs Amazon's "express prior written approval" [A4].
- **Whole Foods.** No Amazon page read says whether Whole Foods Market items can be added through
  this form: **unverified**. Whole Foods has no Instacart store page under `whole-foods` [I16].
  Treat Whole Foods as unreachable by an official route until a source says otherwise.

## Albertsons family

Albertsons, Safeway, Vons, Jewel-Osco, Shaw's, ACME, Randalls, Haggen and the other banners.

- **Route.** None found. albertsonscompanies.com is an investor site with no developer, partner or
  API page [B1]. The Albertsons and Safeway apps and APIs for third parties are **unverified**
  (none found).
- **Instacart coverage.** Yes:
  - Instacart has store pages for Safeway [I12] and Vons [I13].
  - Instacart's own press release on the 2024 expansion covers the Albertsons Cos. banners [B2].
  - The Albertsons store page itself returned only a title [I17], so coverage for the Albertsons
    banner by name is shown only by the press release.
- **User must / location / exact product / app or website.** Via Instacart, as for Costco.
- **Terms.** Instacart's apply.

## Aldi

- **Route.** None of its own found. aldi.us pages render without readable text [D2], and no Aldi
  developer or affiliate page was found.
- **Instacart coverage.** Yes:
  - Instacart has an "ALDI Delivery or Pickup" store page with products [I9].
  - Aldi's own Instacart FAQ (aldi.us/en/about-aldi/faqs/instacart-faqs) covers its Instacart
    delivery [D1]. That page was found by search; its text was not read.
  - Aldi also delivers through DoorDash, according to the same search results. That is not an
    add-to-cart route.
- **User must / location / exact product / app or website.** Via Instacart, as for Costco.
- **Terms.** Instacart's apply.

## Publix

- **Route.** None of its own. publix.com's "Grocery Delivery" link says: "By clicking this link,
  you will leave publix.com and enter the Instacart site which they operate and control" [P1].
- **Instacart coverage.** Yes: publix.com hands delivery to Instacart [P1], and Instacart has a
  "Publix Delivery or Pickup" store page [I8].
- **User must / location / exact product / app or website.** Via Instacart, as for Costco.
- **Terms.** Instacart's apply.

## Instacart

**Starting point: "Instacart Developer Platform shopping list page link". Verdict: holds.**

- **Route.**
  - `POST https://connect.instacart.com/idp/v1/products/products_link` with a bearer API key. The
    development host is `https://connect.dev.instacart.tools` [I1].
  - The body has `title` (required), `line_items` (required), and optional `image_url`,
    `link_type` (`shopping_list` by default, or `recipe`), `expires_in` (up to 365 days),
    `instructions`, and `landing_page_configuration` with `partner_linkback_url` [I1].
  - The response is `products_link_url`, which the app opens or shows as a button [I1].
  - This is a hosted page on Instacart, not a direct write into the user's cart. The user reviews
    the list there and adds it to their cart [I2].
- **What the user must do.** Open the link and select "their preferred store". "If the user is
  already logged into Instacart, they can proceed to checkout. Otherwise, the user is prompted to
  log in or to create an account" [I2]. The app needs no per-user OAuth.
- **Store location.**
  - The user picks the store. "Currently, directing users to a specific merchant is not
    supported". A returning user sees their last selected retailer [I3].
  - `GET /idp/v1/retailers?postal_code=...&country_code=US|CA` lists nearby retailers [I18], but
    the docs give no way to pass the result into the link.
- **Exact product.**
  - Each line item needs a `name`, which "Instacart uses … as a search term". It may also carry
    `upcs` (array of strings) or `product_ids` (array of integers), which are mutually exclusive.
    "When a line_item includes a UPC, Instacart prioritizes UPC-based search" [I1].
  - Quantities go in `line_item_measurements` (`{quantity, unit}`). Item-level `quantity`/`unit`
    are deprecated [I1].
  - `filters.brand_filters` narrows a name search but is ignored when UPCs are given [I1].
  - **Conflict:** the FAQ says "For now, IDP partners are limited to sending Instacart the product
    name" [I3]. A proof of concept should send both name and UPC and check which one Instacart
    honours.
- **Mobile app / website.** "The URL returned opens the Instacart app. This is present in both iOS
  and Android applications". On iOS it "may open the web app rather than the Instacart app" [I3].
- **Terms.**
  - **Keys.** API keys are created in the Instacart dashboard as Development or Production [I4].
    "Your initial API key may only have access to one endpoint" [I3].
  - **Approval.** A production key stays "Pending approval" and "does not function" until
    Instacart approves it [I19]. The pre-launch checklist asks for a screen recording, and
    Instacart reaches out "within 5 business days to request your demo" [I20]. Approval needs
    "100% compliance with Instacart Developer Platform terms & conditions" [I19].
  - **Cost.** No API price is stated on any page read. The terms reserve the right to
    introduce "fees for previously free features" (4.2) and "additional terms and/or charges"
    beyond API limits (5.6) [I5].
  - **Affiliate.** Partners "can apply to join our affiliate program through Impact, which …
    pays commissions for the orders attributed to your integration". Rates are shared by email
    to active partners [I7]. This is optional; it is not a condition of the API.
  - **Prohibited** (3.5): displaying "priced items from multiple retailers on the same screen",
    moving items "from one retailer basket to another retailer basket", using "an alternative to
    Instacart Platform checkout", and scraping [I5].
  - **Branding.** Instacart marks only to say the app is compatible (5.1(b)), no press use without
    consent (16.9) [I5]. The call to action must read "Shop ingredients" or "Shop on Instacart".
    Do not call it a "partnership" or promise "Free Delivery" [I20].
  - **Caching.** "Cache the generated shopping list URL and reuse it" (best practice) [I1].
- **Regions.** "stores in multiple locations across North America" [I2]. Retailer lookup accepts
  `US` or `CA` only [I18].
- **Which stores it reaches.** Costco, Aldi, Publix, Safeway, Vons, Sam's Club, Wegmans and Sprouts
  have Instacart store pages [I8]–[I13][I21][I22]. Whether every Instacart retailer appears on a
  Developer Platform shopping list page is **unverified**: the docs say only that the user selects
  their preferred store [I2].

## Other stores (optional)

- **Wegmans.** No own route checked. On Instacart [I21].
- **Sprouts.** No own route checked. On Instacart [I22].
- **Meijer.** No own route checked. The Instacart store page returned only a title, so Instacart
  coverage is **unverified** [I23].
- **Trader Joe's.** No online ordering (starting matrix). Not checked here.

## The four starting points

| Starting point (from the 2026-12-20 matrix) | Verdict | Evidence |
|---|---|---|
| Kroger Cart API: OAuth, add to cart, checkout at Kroger | **Holds.** Add-only (no reading the cart) without a partner contract. 5,000 calls a day shared by all clients | [K2][K4][K5][K7][K9][K10] (developer.kroger.com) |
| Instacart Developer Platform shopping list page link | **Holds.** The user picks the store. Production key needs review. UPC support documented, but the FAQ contradicts it | [I1][I2][I3][I19] (docs.instacart.com) |
| Walmart affiliate add-to-cart URL | **Does not hold (unverified).** No Walmart page that could be read documents it. walmart.io docs are JavaScript-only | [W1][W2][W3][W4][W5] (affiliates.walmart.com, developer.walmart.com, walmart.io) |
| Amazon cart-add URL through Associates | **Partly holds.** The `gp/aws/cart/add.html` form is documented only on a 2009 Associates page. The current page redirects to the PA-API 5 deprecation notice. Matches by ASIN only | [A1][A2][A3][A4] (webservices.amazon.com, affiliate-program.amazon.com) |

## Excluded routes

These are named only so nobody adds them later. None is recommended.

- **Scraping** a store's site for product ids or prices. This is also explicitly prohibited by
  Kroger [K5] and Instacart [I5].
- **Browser automation** that drives the user's signed-in store session (Playwright, Puppeteer,
  extensions, hosted agents).
- **Unofficial or private APIs**: the store's own app or website endpoints called without a
  published developer program, including the Kroger Partner Carts API without a partner contract,
  and undocumented URL patterns like `affil.walmart.com/cart/addToCart`.
- **Paid third-party cart services** (cart-sharing and order-placing services): not free, and not
  the store's own route.
