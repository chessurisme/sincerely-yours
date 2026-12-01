# Case study: what makes one card feel related to another?

Researched and applied on 11 November 2026. The goal is a connection through
**content, mood, colors and overall feeling**, even across different card types
and without shared tags.

## A concrete example

Start with a saved photo of a rainy window, tea and a softly lit reading nook.
Its content concerns quiet time at home. Its palette is muted green and beige;
its saved vibe words are calm and cozy.

| Another card | Why it can belong nearby | What would be a weak match |
| --- | --- | --- |
| A soft piano recording | A peaceful, intimate atmosphere, even though it is music rather than a photo | Merely being another recording |
| A minimalist reading nook | Similar subject, soft composition, warm palette and calm feeling | Merely being an interior photo |
| A personal reading journal | Similar ideas and a reflective mood, despite having no picture | Merely containing the word “reading” |
| A blue business infographic | Color may be related in the Color lens | Blue alone should not dominate Mix |
| An invoice saved the same afternoon | No meaningful connection is established | Matching the save date |

The aim is several kinds of connection, rather than one universal definition
of similarity. **Mix** combines them; **Meaning**, **Look**, **Color** and
**Feeling** let the person emphasize a particular quality.
Opening from a photo emphasizes Look and defaults to **Only photos**. The
**Connect to** filter can broaden it to All cards or target notes, articles,
music, albums, playlists, recordings, videos, PDFs, books, carousels, canvases
and the other card types. This chooses *what* to connect; the lens chooses
*how* to compare them. To explore the photo-to-music example, select Music or
All cards. Photo results include photo galleries and exclude carousels.

## What the research supports

- [mymind's Same Vibe announcement](https://mymind.com/new-same-vibe-on-mobile)
  describes analyzing saved images for a similar “look and feel,” producing
  an automatic moodboard. It does not publish its model or ranking formula.
  Matching its experience is a design goal, not a claim that this app uses
  the same algorithm.
- [Sentence Transformers' retrieve-and-rerank guide](https://www.sbert.net/examples/sentence_transformer/applications/retrieve_rerank/README.html)
  separates broad candidate retrieval from final relevance ranking. A
  reranker cannot recover a relevant card that the candidate stage omitted.
  This app applies that principle with its existing embeddings and a small
  local scoring function, without adding a cross-encoder download.
- [Obsidian's graph documentation](https://help.obsidian.md/plugins/graph)
  describes node repulsion, center attraction and spring-like link forces,
  plus connection highlighting, dragging and zooming. These guide the new
  constellation interaction. Its similarity edges are recommendations;
  they do not imply that the user created a wiki link.
- [GSAP's ticker documentation](https://gsap.com/docs/v3/GSAP/gsap.ticker/)
  supports a shared animation clock, elapsed-time updates and removing
  listeners. The graph uses it for its simulation, with GSAP entrance and
  detail animations. The graph stops simulating once settled, while hidden,
  and when closed.

## Gaps found in the existing implementation

1. **Mood was buried in a single text embedding.** A card's topic could
   overwhelm its calm, nostalgic or playful feeling. Cards with different
   subjects had no independent atmosphere signal.
2. **The lens only reordered a mixed shortlist.** A visual match outside
   the 32 cached mixed candidates could never appear in Look results.
3. **Useful content was missing or truncated.** OCR PDF text, picture OCR
   and personal annotations were missing from the embedding description;
   tags after a long body could be cut off.
4. **Weak results filled the list.** Date-only or almost unrelated matches
   could appear just because the list had room for 24 cards.
5. **Intentional connections were diluted.** A direct link contributed
   only 5% in the previous mix, so lexical similarity could outrank it.

## Changes applied

The main mix now gives 82% of its base weight to content, appearance, palette
and mood: meaning 35%, look 20%, color 12%, mood 15%. The remaining 18% covers
tags, boxes, links and time. Missing signals are omitted from normalization.

The new mood signal uses **vibe words and feelings already kept on the card**.
It groups a small set of related descriptors, such as calm/peaceful/serene
and cozy/warm/comforting. Two shared atmosphere cues reinforce one another.
Missing mood is unknown. The system does not label the person's mental state
or infer a mood from a color alone. Text embeddings still contribute implicit
content and tone where explicit mood metadata is absent.
Generic filler such as “a feeling of” is ignored, and a negated cue such as
“not calm” is not treated as evidence of calmness.

Every lens searches the complete on-device vector index in the math worker.
Card-type filters are applied before taking the nearest candidates, so a song
outside the mixed shortlist can still appear when Music is selected.
Cached candidates appear first, then the fresh results replace them. This
reuses existing embeddings. Newly included OCR or annotations cause only
the affected card descriptions to be indexed again during idle work.

Direct links, shared tags and boxes support the base score rather than
competing for a tiny fixed contribution. The bounded support formula is
`1 - (1 - base) × (1 - link support) × (1 - tag support) × (1 - box support)`.
Each lens controls how much those supports count. Results below an internal
score of 18 are omitted instead of filling empty places with weak matches.
This threshold is a starting heuristic, not a calibrated probability.

The graph explains actual signals—“Similar ideas,” “Shared colors,” or a
shared “calm, gentle atmosphere”—instead of showing a percentage that could
be mistaken for certainty. Older seven-signal backups remain readable; new
entries can store the eighth mood signal.

## Controlled diagnostic comparison

These are **illustrative normalized signals**, not measured AI outputs or a
benchmark on the user's private collection. They isolate what ranking does
once the models and saved metadata supply the signals. Scores are internal
ranking values, not percentages of emotional agreement.

| Pair with the rainy reading photo | Previous mix | New mix | Result |
| --- | ---: | ---: | --- |
| Soft piano: some semantic and color overlap, strong shared mood | 31 | 44 | Included |
| Reading nook: strong visual, color and mood overlap | 48 | 62 | Included |
| Reading journal: strong meaning and some shared mood | 46 | 58 | Included |
| Blue infographic: color overlap, little else | 12 | 15 | Omitted from Mix; Color can find it |
| Same-day invoice: date alone | 9 | 6 | Omitted |
| Explicitly linked reflection with a shared mood | 30 | 84 | Authored connection stays strong |

Regression tests cover mood synonyms across card types, missing mood, a
visual match outside the mixed shortlist, authored links, weak date-only
matches, richer OCR descriptions, backup compatibility, collision handling
and a dragged circle pulling its neighbor.

## Interface and performance

The inline space bar is hidden. A dismissible **Orbit · See Connections · X**
control floats above the cards, like the reader's Details control. Filters
live inside the map. The map uses a quiet background, sparse neighbor edges,
labels on focus or zoom, and circles with mass, repulsion and link springs.

GSAP and the graph's stylesheet are loaded only when the map opens. Reduced
motion opens a still graph. The existing privacy boundary is preserved:
ranking and graph calculations run on the device; this change does not send
private notes to an AI service or enable the flagged feelings API.

## Limits and the next relevance check

The small English-oriented text model and optional picture model still
bound quality. Explicit mood matching cannot find feelings that were never
described; the cue dictionary is deliberately small and English-based.
Scores and the inclusion threshold need validation against real expected
and unexpected card pairs. Useful follow-up is a small labeled set covering
shared content/different mood, shared colors/different content, and similar
atmosphere across music, pictures and writing. Measure relevance in the first
eight results, rather than treating the controlled score table as accuracy.
