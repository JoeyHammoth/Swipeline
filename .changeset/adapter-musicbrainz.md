---
"@swipeline/adapter-musicbrainz": minor
---

New `@swipeline/adapter-musicbrainz`: MusicBrainz releases as cards, with artist credits joined by their joinphrase, release date, country, status, track count and release-group types as tags, and a link to the release page. Search pages by offset and stops when `offset + releases.length` reaches `count`; requests carry a required `User-Agent`, are spaced at least one second apart and retry 429/5xx with `Retry-After`. Only CC0 core fields are read, not the non-commercial supplementary tags and ratings.
