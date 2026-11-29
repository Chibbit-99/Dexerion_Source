# Branch history consolidation

This history-only integration preserves original branch commits whose tested implementation is already in `main`. It deliberately keeps the current browser, tests and workflows unchanged rather than replaying older implementations over them.

| Branch (under `dexerion/`) | Exact tip | Implementation already in main |
| --- | --- | --- |
| `autoplay` | `45face9a91c05167f3f099914838dddfeef1da72` | [39](https://github.com/Chibbit-99/Dexerion_Source/pull/39) |
| `background-paint-proof` | `fcee3ce1c323f6b4ed2c2f01219c3a1e3481e948` | [38](https://github.com/Chibbit-99/Dexerion_Source/pull/38) |
| `batch-windows-registration` | `80f4d2659d135afc5519d10e9e93168b9f72f56b` | [61](https://github.com/Chibbit-99/Dexerion_Source/pull/61) |
| `bookmark-html-hierarchy` | `3cf12c0b6de62ffc696ec19e3217a8e275d67ab5` | [54](https://github.com/Chibbit-99/Dexerion_Source/pull/54) |
| `download-folder` | `25b5d4fe7e39897558d2f5e1963cb7752102bf45` | [78](https://github.com/Chibbit-99/Dexerion_Source/pull/78) |
| `download-keywords-integration` | `291720e2421a880a4d990e58e5c40c73cd40e6ac` | [78](https://github.com/Chibbit-99/Dexerion_Source/pull/78) |
| `identifier-first` | `411551d338b9a23f84f697fcae07183f2155711e` | [59](https://github.com/Chibbit-99/Dexerion_Source/pull/59) |
| `json-view` | `c934ce40f4e4b73b97d0570a0d44d44abbc4f415` | [72](https://github.com/Chibbit-99/Dexerion_Source/pull/72) |
| `keyword-search` | `e447b2c7e419c1260d105b9efcaae7839ed10ae6` | [78](https://github.com/Chibbit-99/Dexerion_Source/pull/78) |
| `measured-idle-tab-wake` | `98051d801908d55e28e0513e99612f54e5cadc5a` | [80](https://github.com/Chibbit-99/Dexerion_Source/pull/80) |
| `nested-bookmark-folders` | `8cc89e36e527f1a3d24318bd18c1a5c52336dcb0` | [48](https://github.com/Chibbit-99/Dexerion_Source/pull/48) |
| `preview-installer-lifecycle` | `df061a33051568be2f3ed30562b77933b260fa02` | [74](https://github.com/Chibbit-99/Dexerion_Source/pull/74) |
| `private-windows` | `ff2727a5c620521392c5a4d9fdba49399992f0ec` | [39](https://github.com/Chibbit-99/Dexerion_Source/pull/39) |
| `profile-browser-startup` | `83d1b54b773f9501ece5014b935aef80b337794d` | [56](https://github.com/Chibbit-99/Dexerion_Source/pull/56) |
| `project-todo` | `e299c11cec0ee1b28c93a6df0318978afc55d1c6` | [5](https://github.com/Chibbit-99/Dexerion_Source/pull/5) (exact ancestor) |
| `reader-appearance` | `bf630b2ebfe21a29dfed74d2847e2cbe0f32ca55` | [72](https://github.com/Chibbit-99/Dexerion_Source/pull/72) |
| `sidebar-polish` | `d57f56ceff76c87509cf4665c6a866dd29bb4e61` | [3](https://github.com/Chibbit-99/Dexerion_Source/pull/3) (exact ancestor) |
| `site-privacy` | `cba8a38f71fdeedaa030735531e74f2b0b33a71c` | [65](https://github.com/Chibbit-99/Dexerion_Source/pull/65) |
| `sleep-no-content-docs` | `14d3a826c73367520ec904322ee62a239e82647a` | [82](https://github.com/Chibbit-99/Dexerion_Source/pull/82) |
| `split-view` | `c44343241f5049f075913c1a5294f7d1437cdd40` | [59](https://github.com/Chibbit-99/Dexerion_Source/pull/59) |
| `tab-multiselect` | `18e4046c0107141d9c3c88de8547dc8ede144268` | [65](https://github.com/Chibbit-99/Dexerion_Source/pull/65) |
| `verified-download-keyword-docs` | `7953c840b5399e921d9cdc8d2ffad3b6e8a3ca3d` | [79](https://github.com/Chibbit-99/Dexerion_Source/pull/79) |
| `workspace-management` | `d90d19a89deb4753a5a08d74d759d5bcef6e3f37` | [54](https://github.com/Chibbit-99/Dexerion_Source/pull/54) |
| `workspaces` | `da69565fc51c0215ca1b59d7bf1cf99c701fe86f` | [48](https://github.com/Chibbit-99/Dexerion_Source/pull/48) |

The branches below were not included. Their independent findings or fixes are tracked separately.

- [`desktop-paint-probe`](https://github.com/Chibbit-99/Dexerion_Source/pull/37): Older diagnostic; do not adopt its probe unchanged.
- [`electron-44-tab-paint`](https://github.com/Chibbit-99/Dexerion_Source/pull/83): Active engine update; requires its own exact-head checks.
- [`probe-no-document-refresh`](https://github.com/Chibbit-99/Dexerion_Source/pull/81): Active work for the separate first-load HTTP no-content bug.
- [`test-electron-linux-paint-ab`](https://github.com/Chibbit-99/Dexerion_Source/pull/84): Controlled comparison records evidence without changing the runtime.
