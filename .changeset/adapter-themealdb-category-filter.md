---
"@swipeline/adapter-themealdb": minor
---

The adapter declares `category` and `area` filters, publishing the values the API documents so the routes refuse a typo with a 400. With no query, one filter is browsed through TheMealDB's `filter.php` — the endpoint that takes one and answers without a query (its rows are the short form: name, photo, id) — and two filters are two calls whose ids are intersected. Either beside a query stays on `search.php`, whose rows carry `strCategory` and `strArea`, and is applied to them, so the cards keep their cuisine, tags and instructions.
