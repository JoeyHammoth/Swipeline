---
"@swipeline/adapter-themealdb": minor
---

The adapter declares a `category` filter. A category with no query is browsed through TheMealDB's `filter.php`, the endpoint that takes one and answers without a query (its rows are the short form: name, photo, id). A category beside a query stays on `search.php`, whose rows carry `strCategory`, and is applied to them — so the cards keep their cuisine, tags and instructions.
