# Proposed starter catalogue (FE-07.1, DEF-011)

**Status: proposed, pending product-owner approval.** The real catalogue is served by the backend
(`GET /catalogue/templates`, BE-08). This list is what the demo backend serves, and it is the frontend's proposal for that seed.

**What a catalogue item is:** a product name, a category, and its units. Each unit has a name, a size in the base unit,
and flags. It never contains prices: the shop sets its own prices when it adds the items.

**Measures to confirm:** local measures (cup, derica, paint bucket, basket, bag sizes) vary between markets. Every
size marked in the "To confirm" column is the frontend's estimate. The product owner should confirm it (or give the
right size) before this becomes the backend seed. Items without a note use exact units (kg, litre, piece, pack, tin).

## How this file is used

The table between the markers below is the **source** of the demo catalogue. `npm run catalogue` regenerates
`src/lib/api/mock/catalogue.generated.ts` from it, and `tests/catalogue.test.ts` fails if the two differ. So change
the table, then run the command.

**Units column format:** units separated by `;`, each written `name=size flags`:
- `size`: how many base units one of it holds (the base unit has size 1);
- `base`: the unit stock is counted in (exactly one per item);
- `sale`: the unit offered first on the Sell screen (exactly one per item);
- `frac`: fractions allowed (for example ½ kg).

<!-- catalogue:start -->
| Key | Name | Category | Units | To confirm |
|---|---|---|---|---|
| garri-white | Garri (white) | Grains & flour | kg=1 base frac; cup=0.25 sale; paint bucket=4; 50 kg bag=50 frac | cup ≈ 0.25 kg; paint bucket ≈ 4 kg |
| garri-yellow | Garri (yellow) | Grains & flour | kg=1 base frac; cup=0.25 sale; paint bucket=4; 50 kg bag=50 frac | cup ≈ 0.25 kg; paint bucket ≈ 4 kg |
| rice-local | Rice (local) | Grains & flour | kg=1 base frac; derica=0.5 sale; 50 kg bag=50 | derica ≈ 0.5 kg |
| rice-ofada | Ofada rice | Grains & flour | kg=1 base frac; derica=0.5 sale; 50 kg bag=50 | derica ≈ 0.5 kg |
| beans-honey | Honey beans (oloyin) | Grains & flour | kg=1 base frac; derica=0.5 sale; 50 kg bag=50 | derica ≈ 0.5 kg |
| beans-brown | Brown beans (drum) | Grains & flour | kg=1 base frac; derica=0.5 sale; 50 kg bag=50 | derica ≈ 0.5 kg |
| corn-dry | Dry corn (maize) | Grains & flour | kg=1 base frac; derica=0.5 sale; 50 kg bag=50 | derica ≈ 0.5 kg |
| yam-flour | Yam flour (elubo) | Grains & flour | kg=1 base frac; cup=0.2 sale | cup ≈ 0.2 kg |
| cassava-flour | Cassava flour (lafun) | Grains & flour | kg=1 base frac; cup=0.2 sale | cup ≈ 0.2 kg |
| egusi | Egusi (ground) | Soup ingredients | kg=1 base frac; cup=0.2 sale | cup ≈ 0.2 kg |
| ogbono | Ogbono (ground) | Soup ingredients | kg=1 base frac; cup=0.2 sale | cup ≈ 0.2 kg |
| crayfish | Crayfish (ground) | Soup ingredients | kg=1 base frac; cup=0.15 sale | cup ≈ 0.15 kg |
| pepper-dried | Dried pepper (ground) | Soup ingredients | kg=1 base frac; cup=0.15 sale | cup ≈ 0.15 kg |
| iru | Locust beans (iru) | Soup ingredients | wrap=1 base sale | |
| stockfish | Stockfish (medium) | Fish & meat | piece=1 base sale | |
| catfish-dried | Dried catfish | Fish & meat | piece=1 base sale | |
| smoked-fish | Smoked fish (titus) | Fish & meat | piece=1 base sale | |
| ponmo | Ponmo (cow skin) | Fish & meat | piece=1 base sale | |
| palm-oil | Palm oil | Oils | litre=1 base frac; 75 cl bottle=0.75 sale; 25 L keg=25 | |
| groundnut-oil | Groundnut oil | Oils | litre=1 base frac; 75 cl bottle=0.75 sale; 25 L keg=25 | |
| yam | Yam (tuber) | Fresh produce | tuber=1 base sale | |
| plantain | Plantain | Fresh produce | finger=1 base sale; bunch=20 | bunch ≈ 20 fingers |
| ugu | Ugu leaves | Fresh produce | bunch=1 base sale | |
| bitter-leaf | Bitter leaf (washed) | Fresh produce | bunch=1 base sale | |
| pepper-fresh | Fresh pepper (ata rodo) | Fresh produce | kg=1 base frac; cup=0.1 sale | cup ≈ 0.1 kg |
| tomato-fresh | Fresh tomatoes | Fresh produce | kg=1 base frac sale; basket=25 | basket ≈ 25 kg |
| onions | Onions | Fresh produce | kg=1 base frac sale; 25 kg bag=25 | |
| okra | Okra | Fresh produce | kg=1 base frac; cup=0.15 sale | cup ≈ 0.15 kg |
| kola-nut | Kola nut | Fresh produce | piece=1 base sale | |
| seasoning | Seasoning cubes | Packaged | cube=1 base; pack (100)=100 sale; carton (24 packs)=2400 | |
| noodles | Instant noodles 70 g | Packaged | pack=1 base sale; carton (40)=40 | |
| semolina | Semolina 1 kg | Packaged | pack=1 base sale | |
| tomato-paste | Tomato paste 210 g | Packaged | tin=1 base sale; carton (50)=50 | |
| evaporated-milk | Evaporated milk 160 g | Packaged | tin=1 base sale; carton (48)=48 | |
<!-- catalogue:end -->

34 items: the 18 of the original demo catalogue (unchanged, so the demo shop's products still match) and 16 added
common items. The original 18 include every item the PRD names (garri, egusi, ogbono, crayfish, stockfish, palm oil,
yam, plantain).
