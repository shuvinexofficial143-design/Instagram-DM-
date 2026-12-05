# Simple Project Catalog and AI DM Rules

## 1. Catalog structure

Keep the existing Catalogs page structure unchanged: a workspace can create multiple catalogs, and every catalog contains and manages its own separate products. Do not add a Project layer inside a catalog. A catalog name can represent a project or collection (for example, "Summer Collection", "Photo Frames", or "Project A").

Each catalog contains independent products. A product has:
- Product name (required)
- Price (optional; enter the currency and amount as customers should see it)
- Product information / description (optional)
- Product link (optional)
- Instagram Reel / Post link (optional; one exact link per product)
- Up to five product photos (JPG, PNG or WebP; up to 5 MB each)
- Active / hidden status

Do not create variants, style numbers, color/size SKU groups, customer-photo requirements, post photo-order mappings, or Meta Ad ID fields in the new catalog editor. An optional exact Instagram Reel/Post link may be saved on a product to identify that product when the customer shares that same link. If a product has two genuinely different items or designs, create two separate products. If the same product needs several views, upload up to five photos to that one product.

A catalog can be renamed, paused, or deleted. Products can be added, edited, hidden, or deleted. Select the catalog in the AI DM automation builder to make that catalog available to the automation.

## 2. What changed

Removed from the customer-facing catalog editor and new AI catalog context:
- Product variants and nested variant editors (including per-variant price, photos, color, size, availability and instructions)
- Style Number / FR-number identification and duplicate-style validation
- Legacy Reel/Post/Media ID mappings and manual post photo-order mappings (replaced by one optional exact Reel/Post URL on each product)
- Meta Ad ID fields and manual ad-to-product association
- Product-specific customer photo minimum/maximum
- Product-specific required-customer-fields and special question workflows
- Product-specific sales notes / custom AI instructions
- COD, delivery-time, availability and customization as separate structured catalog rules
- Catalog-level delivery-style selection (the existing default message presentation remains in place)

Catalog creation and selection remain exactly as they are today. Only the product editor is simplified: it keeps product name, price, short product information, optional product link, one optional exact Instagram Reel/Post link, active/hidden status and a maximum of five photos. The old database documents are not mass-deleted: older fields remain stored for backward recovery, but the new catalog runtime ignores legacy style numbers, post-position mappings, Meta Ad mappings and variants. The optional `reel_refs` list is the only social-media mapping read by the simplified runtime. Editing an old product through the simplified editor does not require the customer to maintain those fields.

## 3. How the AI DM uses the catalog

1. Create a catalog for a project or collection.
2. Add each product separately. Enter its exact name, price and short factual description. Add up to five photos.
3. Open Automations and create or edit a DM AI Conversation automation.
4. Select the required catalog in the builder's catalog selector. This is the important connection between the automation and the product library.
5. Put business-wide behavior, tone, delivery policy, returns, COD policy, business hours and handoff instructions in the System Prompt. Do not paste the whole product list into the prompt; the selected catalog is supplied as separate structured context.
6. Save and test with realistic customer messages: product name, price question, "show photo", unclear product, and a shared Reel.

The AI receives the selected catalog's current active products with their names, prices, descriptions, optional product links, exact Reel/Post links and available photo indexes. Product search expands common Hindi/Hinglish/English synonyms and tolerates small spelling mistakes, then ranks the matching product candidates. It must use saved catalog facts, not invent missing details.

## 4. Customer shares a Reel or Post in DM

No Reel needs to be attached to the catalog or copied into the System Prompt. The customer can share a Reel/Post in the Instagram DM as part of the conversation.

The webhook extracts supported Instagram share references from the incoming message, such as an Instagram Reel/Post URL or shared-media ID, and records that source context. This is metadata; it is not the full Reel video or a guaranteed transcript.

Important limitation: the AI does not download and watch the entire shared Reel or automatically understand every product shown inside it. The optional saved URL is only a reference lookup; it is not video recognition. Therefore:
- If the customer's text itself names the product, search the selected catalog by that name and answer from its saved details.
- The shared Reel/Post reference identifies a product only when its exact Instagram URL matches the optional Reel/Post link saved on exactly one active product. A numeric/opaque share ID that does not match a saved reference cannot be guessed.
- If the customer only shares a Reel and says "price?", "details?" or "I want this", ask which product they mean or ask them to send the product name / a clear screenshot.
- Never guess a product from the Reel URL, Reel ID, thumbnail, or a vague "this".
- If several catalog products could match, ask one short clarification.
- Do not claim that the Reel video was watched or analyzed.

A normal image attachment is a different case: the image URL may be passed to the vision-capable AI flow when available. It can compare the visible item with catalog photos, but if the match is uncertain it must ask for the product name or a clearer image. A Reel share reference is not equivalent to an image attachment.

## 5. System Prompt: copy-paste template

Use this as the base System Prompt, then add your own business policies. Keep product facts in the selected catalog.

```text
You are the Instagram DM sales assistant for [BUSINESS NAME].

LANGUAGE AND TONE
- Reply in the customer's language. Use natural, short, friendly messages.
- Do not sound like a script or repeat the same greeting in every reply.
- Ask only one useful question at a time.

CATALOG
- Use only the currently selected catalog supplied to this automation.
- Search the catalog by the customer's words, product name and description. Understand common Hindi/Hinglish/English synonyms and minor spelling mistakes, but ask when results are ambiguous.
- Use the saved product name, price, description, product link and photos exactly as provided.
- Never invent a price, discount, stock status, delivery promise, COD availability, warranty, return policy or product feature.
- If a requested fact is missing, say it is not listed and ask the business / hand over when necessary. Active status does not prove stock; do not say in-stock unless inventory is verified.
- Treat each catalog product as a separate product. Do not invent variants, style numbers, colors or sizes.
- If the customer asks to see photos, send only photos belonging to the matched product, up to the five photos saved for that product.
- Do not send every product photo or the whole catalog unless the customer asks to browse.
- If the product match is uncertain or multiple products match, ask one short clarification before sending product details or photos.

REELS, POSTS AND CUSTOMER MEDIA
- The business may optionally save one exact Instagram Reel/Post URL on a product. This is a reference mapping, not video understanding.
- A customer-shared Reel/Post can match a product only when its exact URL matches that product’s saved optional Reel/Post link and the match is unique. Metadata is not the full video and does not prove what is shown.
- Do not claim to have watched or understood a Reel unless actual visual content was supplied to you.
- If the customer shares only a Reel and asks about "this", and the product is not identified by the message or reliable context, ask for the product name or a clear screenshot.
- If the customer sends a normal product image and image understanding is available, compare it with the selected catalog. If unsure, ask instead of guessing.

ORDER AND BUSINESS POLICIES
- Do not place or confirm an order unless the business's connected order flow explicitly supports it.
- Ask for name, phone, address, quantity or other details only when needed by the configured order process.
- Follow the business policies written below. Do not create new policies.
- If the customer asks for a human, has a complaint, requests an exception, or needs information absent from the prompt/catalog, hand over to the business.

BUSINESS INFORMATION AND POLICIES
[ADD BUSINESS NAME, HOURS, SHIPPING, COD, RETURNS, PAYMENT, WARRANTY, SERVICE AREA AND HUMAN-HANDOFF DETAILS HERE.]
```

## 6. What belongs where

| Information | Where to enter it |
|---|---|
| Project / collection name | Create a separate catalog (existing structure) |
| Product name | Product name |
| Product price | Product price |
| Product features / short explanation | Product information |
| Product photos (maximum five) | Product photos |
| Store-wide delivery, COD, return and payment rules | System Prompt |
| Brand voice, language, greeting and escalation rules | System Prompt |
| Which product library the automation can use | Catalog selector in Automation Builder |
| Reel/Post shared by the customer | Incoming Instagram DM; matched only against the exact optional link saved on a product |

## 7. Expected examples

- "Price?" after the customer names a product: find that product and reply with its saved price.
- "Show me photos": send up to five photos for the matched product.
- "Do you have [product name]?": search product names and descriptions; answer only from the selected catalog.
- Customer sends a Reel and says "price?": if no product is identifiable from message/source context, ask "Which product in the Reel are you asking about? Please send its name or a screenshot."
- "Show all products": offer a concise list or catalog browsing behavior supported by the automation.
- Two similar products match: ask which name/photo they mean.
- Price is blank: say the price is not listed; do not make one up.

## 8. Compatibility and verification notes

- Catalogs remain separate per workspace and catalog ID.
- The existing multiple-catalog structure and selected-catalog connection in Automation Builder remain unchanged.
- Existing catalog and product records are retained; this change does not issue a bulk database delete.
- Legacy advanced fields are ignored by the simplified AI catalog runtime.
- Product photo uploads are capped at five in the UI and in both selected-catalog and workspace-fallback runtime loading paths.
- Search supports common Hindi/Hinglish/English synonyms and minor spelling errors; generic intent words like “show photo” or “price” do not identify a product. It asks for clarification when multiple products remain plausible.
- A customer’s explicit product-name request takes precedence over a conflicting shared Reel mapping. A generic photo request must not cause an arbitrary product photo to be sent.
- The secondary Sales Reply AI now rewrites customer-facing text for natural tone only. It cannot change product names, prices, numbers, URLs or operational claims; unsafe rewrites fall back to the original draft.
- Price replies offer to show a photo only when the selected product actually has a saved image.
- Stock is not inferred from Active status. Without connected verified inventory, the AI must say stock is unconfirmed.
- Verify the branch build and catalog/DM regression tests before merging or deploying. A GitHub push by itself does not deploy Supabase Edge Functions; the shared webhook runtime must also be deployed for production behavior to change.
