---
"@swipeline/adapter-gutendex": minor
---

New `@swipeline/adapter-gutendex`: Project Gutenberg's catalogue from Gutendex as book cards, with authors, subjects and bookshelves as tags, cover images, download count, languages and a link to the ebook (the `text/html` format when present, otherwise the work's Gutenberg page). Pagination follows the API's `next` link as the cursor and ends on `null`; a record without an id or title returns `null`.
