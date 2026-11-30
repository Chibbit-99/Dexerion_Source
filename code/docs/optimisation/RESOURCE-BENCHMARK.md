# Dexerion paired resource benchmark

The **Dexerion paired resource benchmark** Actions workflow checks out the
pre-parity revision `716a4529b601f26f81b91448c74f0707c5fe46a5` and the candidate.
On each runner it uses the same package version and packaging generator for
both revisions. The artifacts are benchmark data only; it does not publish.

- **Startup:** a fresh profile each time, from the test harness starting the
  packaged executable to the first request for a loopback fixture passed on the
  command line. This includes normal packaged initialization, plus harness launch
  overhead. It is not system cold boot or time to first paint. A second launch
  uses the same warmed profile and a fresh local URL; OS caches are not reset,
  so this is a warmed restart, not an isolated measurement of Chromium caches.
- **Memory:** at one and ten loaded tabs, after a fixed 2.5-second settling
  interval, and again after 20 seconds of inactivity with ten tabs open. The
  workload uses ten distinct loopback hostnames and mixes rendered article
  cards, styled charts and a table/form view without external traffic.
  The idle checkpoint is not assumed to cross Dexerion's longer tab-sleep
  threshold. Linux sums PSS (shared pages are apportioned); Windows sums working
  set and reports private bytes in a separate column. Compare within each OS,
  not across OSes.
- **Sleeping tabs:** after the recent-tab measurement, age the same ten tabs by
  one synthetic hour and invoke the existing memory/idle sweeps. The harness
  verifies nine background documents really lost their native WebContents,
  samples memory, and times the first wake until the replacement document is
  loaded in a visible native view. The active tab must stay awake, and the
  eight unrelated sleepers must stay asleep. This measures teardown and wake
  on a deterministic fixture, not elapsed idle scheduling, first-pixel paint,
  or a generic RAM saving for real sites.
- **Recent tab switch:** time from the harness's selection command to an
  attached, visible native view whose local document is ready. This includes
  automation overhead and is not time to the first visible pixel.
- **Storage:** compressed package size, unpacked application file bytes
  (excluding filesystem overhead, shortcuts and installer bookkeeping), and
  throwaway profile bytes after the trial. These are separate measurements.
- **Repeatability:** three trials per revision with alternating order. Read the
  raw values in the job artifacts and compare the per-build medians alongside
  the alternating raw pairs. Treat small
  changes within the trial spread as noise; don't extrapolate from synthetic CI
  pages to arbitrary websites or real desktop workloads.

The benchmark runs on Windows and Ubuntu runners. It is separate from the
Debian installer smoke test, and does not establish GNOME/KDE behavior
or general browser performance on its own.

## First measured baseline

[CI run 46112423370](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46112423370)
compares the pre-parity revision to candidate merge tree
`98bfb624771c048d74531d00d9cad06307bab049`.
Memory is Linux PSS or Windows working set unless marked private.
Windows working set can count shared pages more than once. All trial values
shown below are medians of three runs per build; package sizes are single
builds.

| Runner | Metric | Before | Candidate | Delta |
| --- | --- | ---: | ---: | ---: |
| Ubuntu 24.04 | First local request (ms) | 230 | 365 | +135 |
| Ubuntu 24.04 | 1 tab memory (KiB) | 359,600 | 363,784 | +4,184 |
| Ubuntu 24.04 | 10 tab memory (KiB) | 737,622 | 745,878 | +8,256 |
| Ubuntu 24.04 | Profile bytes | 2,780,581 | 2,780,698 | +117 |
| Ubuntu 24.04 | Unpacked app bytes | 359,235,909 | 359,294,944 | +59,035 |
| Ubuntu 24.04 | deb package bytes | 117,076,184 | 117,089,140 | +12,956 |
| Ubuntu 24.04 | AppImage package bytes | 148,242,439 | 148,258,461 | +16,022 |
| Windows | First local request (ms) | 1,602 | 1,656 | +54 |
| Windows | 1 tab memory (KiB) | 475,016 | 487,244 | +12,228 |
| Windows | 10 tab memory (KiB) | 1,606,844 | 1,622,044 | +15,200 |
| Windows | Profile bytes | 3,823,824 | 3,823,928 | +104 |
| Windows | 1 tab private memory (KiB) | 194,196 | 194,216 | +20 |
| Windows | 10 tab private memory (KiB) | 661,124 | 659,796 | -1,328 |
| Windows | Unpacked app bytes | 448,409,033 | 448,469,101 | +60,068 |
| Windows | exe package bytes | 130,922,018 | 130,936,900 | +14,882 |

The candidate retains the same runtime dependency set. Package and unpacked
file differences are small relative to the Chromium bundle. Startup had large
outliers: Ubuntu baseline trials were 2474/230/223 ms and candidate trials
349/366/365 ms; Windows was 1643/1602/1480 vs 1550/1656/3096 ms. One Ubuntu
baseline trial also reported fewer live processes at the one-tab sample.
Treat these as initial observations, not release-wide speed claims or
regression thresholds. Rebenchmark several runs before diagnosing the startup
delta or claiming a memory improvement. This older table is the plain-page
workload and is not directly comparable with the mixed-workload benchmark
above.

## Mixed-tab runs, with idle and warm restarts

[CI run 46133391310](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46133391310)
compares the same pre-parity baseline with the browser as of PRs #42 and #43.
The benchmark-only candidate commit is `9b17e7ef3e6a4032065b8f4c36c981594972ecdf`.
Each entry is the median of three paired-run observations on the same runner.

| Runner | Metric | Before | Candidate | Delta |
| --- | --- | ---: | ---: | ---: |
| Ubuntu 24.04 | Fresh profile, first local request (ms) | 253 | 386 | +133 |
| Ubuntu 24.04 | Warmed profile restart (ms) | 247 | 377 | +130 |
| Ubuntu 24.04 | Recent tab activation (ms) | 17 | 18 | +1 |
| Ubuntu 24.04 | 1 tab memory, PSS (KiB) | 369,792 | 373,449 | +3,657 |
| Ubuntu 24.04 | 10 tab memory, PSS (KiB) | 789,078 | 806,570 | +17,492 |
| Ubuntu 24.04 | 10 tabs after 20 seconds idle, PSS (KiB) | 787,970 | 801,843 | +13,873 |
| Ubuntu 24.04 | Profile bytes | 1,888,866 | 1,889,403 | +537 |
| Windows | Fresh profile, first local request (ms) | 1,386 | 1,653 | +267 |
| Windows | Warmed profile restart (ms) | 800 | 937 | +137 |
| Windows | Recent tab activation (ms) | 26 | 25 | −1 |
| Windows | 1 tab working set (KiB) | 482,728 | 494,212 | +11,484 |
| Windows | 10 tab working set (KiB) | 1,662,560 | 1,671,100 | +8,540 |
| Windows | 10 tabs after 20 seconds idle, working set (KiB) | 1,638,048 | 1,640,476 | +2,428 |
| Windows | 10 tabs after 20 seconds idle, private bytes (KiB) | 657,148 | 659,248 | +2,100 |
| Windows | Profile bytes | 4,872,330 | 4,872,858 | +528 |

All three warmed restarts were slower for the candidate on both runners.
The baseline/candidate warm ranges were 246–268 / 362–381 ms on Ubuntu and
798–832 / 931–948 ms on Windows. Fresh-profile timings overlapped and had
more spread: Ubuntu's first baseline trial was 716 ms and had one fewer
process at the one-tab memory checkpoint; Windows fresh results also varied.
These are local hosted-runner measurements, not an isolated engine cold start
or evidence of what made startup slower. Prioritize diagnosing warm startup;
repeat with more pairs and compare milestones inside startup before changing
runtime settings or setting a regression budget. Noise in the activation
check does not justify a tab-switch speed claim.

### Startup phase probe

The same resource workflow now instruments only its two disposable package
checkouts, before building with `--publish never`. Shipped builds have no
probe code. Schema 3 adds per-run milestones and separate fresh/warm phase
medians to the downloadable artifact. Report files hold only timings, are
written after the measurement, and are removed before counting profile bytes.

- **Harness start → main entry → Electron ready:** separates launch/early
  module work from browser bootstrap. The initial interval still includes
  harness process-launch overhead, not a bare Chromium cold start.
- **Ready → profile, browser and extensions:** separates the pre-profile
  work (including packaged Windows registration), profile read, browser
  construction and extension restoration.
- **Session restore → shell DOM and load → restored tabs:** distinguishes
  renderer startup from executable startup and tab/view reconstruction.
- **First CLI URL dispatch → loopback request:** isolates the tail after
  `loadURL` begins. `restoredTabsToUrlDispatch` is deliberately signed:
  the older browser can dispatch the URL before the shell finishes restoring.

Probe timestamps use each Node process's monotonic performance clock mapped
to an epoch. Compare the signed ordering and phase differences on the same
runner, not single-digit milliseconds across machines, and do not treat the
first request or shell load event as visible paint. This is a diagnosis for
external-link startup, not a measurement of a launch from the app icon.

[The first completed phase run](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46134920393)
measured the candidate **before Workspaces**. Each entry again represents the
median over three paired observations, in milliseconds:

| Warmed phase | Ubuntu baseline → candidate | Windows baseline → candidate |
| --- | ---: | ---: |
| Harness start → first local request | 349 → 534 | 849 → 969 |
| Harness start → CLI URL dispatch | 266.5 → 477.3 | 487.2 → 646.1 |
| CLI URL dispatch relative to restored tabs | −290.3 → +2.2 | −228.8 → +1.2 |
| CLI URL dispatch → first local request | 86.2 → 49.7 | 346.9 → 341.4 |
| Shell load start → DOM ready | 264.7 → 185.7 | 224.2 → 148.2 |
| Electron ready → profile read starts | 3.2 → 0.0 | 283.4 → 266.5 |

The added wait was before URL dispatch, not a slower measured shell DOM or
post-dispatch request. The old browser requested the target during shell
startup; the newer one waits for the session-safe launch sequence.
This supports investigating the dispatch dependency without reverting that
correctness fix. The Windows pre-profile startup budget is substantial on
both versions and is a separate opportunity. These are medians per phase,
so adding them need not reproduce the median of the full observation.

### Check after Workspaces

[CI run 46135701109](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46135701109)
compared the same baseline with the Workspaces runtime, using the same phase
definitions and three run pairs per runner. Warmed medians (ms):

| Phase | Ubuntu baseline → candidate | Windows baseline → candidate |
| --- | ---: | ---: |
| Harness start → first local request | 281 → 417 | 954 → 1,146 |
| Harness start → CLI URL dispatch | 218.5 → 382.7 | 591.1 → 813.7 |
| CLI URL dispatch relative to restored tabs | −246.1 → +1.4 | −289.1 → +1.6 |
| CLI URL dispatch → first local request | 66.0 → 33.9 | 362.8 → 334.1 |
| Shell load start → DOM ready | 218.4 → 156.6 | 279.0 → 219.2 |
| Electron ready → profile read starts | 5.1 → 0.0 | 337.8 → 342.5 |

The dispatch-order difference persists. The shell itself was faster and the
post-dispatch path did not get slower. The Windows pre-profile figures vary
across hosted runners, so judge a registration-only change in a separate
same-run comparison of otherwise identical packages. This remains a CLI
first-request measurement, not a visible-paint benchmark.

### Same-runtime Windows registration comparison

[CI run 46138072082](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46138072082)
measured PR #53 at `80f4d2659d135afc5519d10e9e93168b9f72f56b` against its base
`a0d27dc232770775f47e13f78245f29c43329afc` on the same Windows runner. The
runtime difference was batching 16 per-user browser registration writes into
one import, with the original sequential writes preserved as fallback. It did
not change link dispatch order, association values, or the default app.

| Median of three paired observations | Sequential writes | Batched import |
| --- | ---: | ---: |
| Warmed restart → first loopback request (ms) | 1,131 | 861 |
| Warmed Electron ready → profile read (ms) | 334.5 | 60.8 |
| Warmed launch → CLI URL dispatch (ms) | 799.9 | 530.3 |
| Warmed CLI URL dispatch → loopback request (ms) | 327.9 | 330.4 |
| Recent tab activation (ms) | 33 | 33 |
| Fresh profile → first loopback request (ms) | 1,959 | 1,357 |

The warmed improvement is 270 ms (about 24%) in this fixture on this runner.
It appears before reading the profile, not in network dispatch or tab
activation. Fresh runs have more process, filesystem and shell-init noise;
do not extrapolate their difference or treat it as a first-paint result.

Both packaged revisions confirmed all 16 exact registry strings and
unchanged URL/HTML UserChoice values, then handed a URL and a spaced local
HTML file to their existing window in separate Windows launches. The
[installed package gates](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46138071900)
also passed on Windows, Ubuntu, and Debian 12. Earlier multi-target attempts
were invalid on Windows and were rejected equally before either app ran;
the verified checks use the existing one-target Windows association command.
These first valid pairs predate split view and two-step credentials.

The [current-runtime recheck](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46138925158)
compared PR #61 at `0e28d4523670ee08022f62ac40dbe6282c8f18f2` with its base
`1fc0dc1906d93bde398106cb073517a02d99c5ae`, on one Windows runner:

| Median of three paired observations | Sequential writes | Batched import |
| --- | ---: | ---: |
| Warmed restart → first loopback request (ms) | 1,151 | 862 |
| Warmed Electron ready → profile read (ms) | 337.0 | 57.0 |
| Warmed launch → CLI URL dispatch (ms) | 810.8 | 525.5 |
| Warmed CLI URL dispatch → loopback request (ms) | 337.9 | 337.7 |
| Recent tab activation (ms) | 31 | 32 |
| Fresh profile → first loopback request (ms) | 1,493 | 1,226 |

The warmed first request was 289 ms (about 25%) faster on this runner.
Both packages again retained the registry values and user default, and
correctly handled opening links on initial and subsequent launches.
[Current installers](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46138925152)
passed on Windows, Ubuntu and Debian 12. This does not speed up network
requests or address the later cross-platform external-link dispatch.

### Paired background tab sleep and wake

[CI run 46154014054](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46154014054)
used benchmark-only head `98051d801908d55e28e0513e99612f54e5cadc5a`.
Both packaged revisions, on all three trials per OS, discarded the nine
inactive native WebContents after one synthetic hour and successfully woke
one without reviving the other eight.

| Runner and revision | After 20 seconds (KiB) | After forced idle sweep (KiB) | One slept tab back to ready (ms) |
| --- | ---: | ---: | ---: |
| Ubuntu 24.04, pre-parity | 787,810 | 405,768 | 133 |
| Ubuntu 24.04, candidate | 804,300 | 417,019 | 135 |
| Windows, pre-parity | 1,637,376 | 498,040 | 177 |
| Windows, candidate | 1,650,072 | 509,572 | 184 |

Values are medians of three paired trials: PSS on Linux, working set on
Windows. Windows working set may count shared pages more than once. After
the forced sweep, Windows private memory was 207,188 KiB for the baseline
and 240,080 KiB for the candidate. The wake ranges overlapped: Ubuntu
127–139 vs 131–139 ms, Windows 177–213 vs 183–184 ms. This checks that
discard and wake still work; it is not an improvement claim. The synthetic
timing advances eligibility rather than waiting for the normal timer, and
the ready endpoint is not a measured desktop pixel.

## Current fork comparison (November 29)

[Paired CI run 46309341044](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46309341044)
compared baseline `716a4529b601f26f81b91448c74f0707c5fe46a5` (Electron
44.4.5) with `932ba18c035f85462bc66dbb4855441ea9bd8fa9` (Electron
44.11.6), the tested merge of the benchmark-only [PR #93](https://github.com/Chibbit-99/Dexerion_Source/pull/93).
Its tree matches the final squash merge `e0b47aa62d3211b09ba05d0363d43d60c0893e6f`.
Each OS ran three alternating pairs with mixed local fixture tabs. Numbers
include both product and Electron changes, and are not a same-engine
comparison or a measure of users’ machines.

| Metric | Windows baseline → current | Ubuntu 24.04 baseline → current |
| --- | ---: | ---: |
| Fresh profile to first HTTP request (ms) | 1,404 → 1,202 | 240 → 404 |
| Warm profile to first HTTP request (ms) | 942 → 855 | 233 → 329 |
| Recent-tab switch (ms) | 36 → 30 | 20 → 21 |
| Discarded tab back to ready (ms) | 246 → 243 | 132 → 135 |
| One-tab memory (KiB) | 479,836 → 496,660 | 371,877 → 379,480 |
| Ten-tab memory (KiB) | 1,662,808 → 1,678,896 | 788,571 → 801,987 |
| After nine tabs were discarded (KiB) | 497,776 → 508,240 | 403,456 → 409,038 |
| Unpacked tree (bytes) | 448,399,593 → 449,081,110 | 359,238,491 → 360,157,430 |
| Installer (bytes) | EXE 130,923,292 → 131,046,773 | DEB 117,076,928 → 117,364,236 |
| AppImage (bytes) | n/a | 148,242,378 → 148,580,118 |
| Test-profile size (bytes) | 4,872,467 → 4,873,881 | 2,797,022 → 2,798,502 |

Memory is PSS on Ubuntu and summed working set on Windows; compare only
within the same OS. Disk figures are per build; timings and memory are
medians. No installer was published. Fresh Ubuntu dispatch moved from
185.7 ms to 350.6 ms, with dispatch-to-request effectively unchanged
(54.4 ms to 52.2 ms). The benchmark shows where to investigate, not which
feature or runtime change caused it. Compare same-engine pre-UI revision
`00ceab7faead162434502263911bda8d662651fa` separately and recheck native
tab painting before advancing dispatch in the product.

## Same-engine control (November 29)

[Paired CI run 46311539964](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46311539964)
used the same Electron 44.11.6 and electron-builder 26.15.3 in both
checkouts. The baseline was `00ceab7faead162434502263911bda8d662651fa`,
before the latest workspace UI and browser updates; the candidate was
`b012efcb938009e820c1ee2e220bd2f916690830`, the test merge of [draft #95](https://github.com/Chibbit-99/Dexerion_Source/pull/95).
Both artifacts were verified by SHA-256 and contained three alternating
pairs. The draft never changes the default baseline or ships an installer.

| Median | Windows pre-UI → current | Ubuntu 24.04 pre-UI → current |
| --- | ---: | ---: |
| Fresh profile to first HTTP request (ms) | 1,150 → 1,190 | 444 → 421 |
| Warm restart to first HTTP request (ms) | 868 → 883 | 398 → 377 |
| Recent tab switch (ms) | 36 → 37 | 23 → 23 |
| One discarded tab back to ready (ms) | 246 → 247 | 156 → 151 |
| Ten-tab memory (KiB) | 1,669,136 → 1,680,744 | 803,922 → 799,974 |
| Fresh run dispatch timing from launch (ms) | 618.9 → 668.8 | 382.7 → 362.7 |

The small Windows startup difference is within the observed per-run
spread (baseline 1,149–1,555 ms, candidate 1,168–1,260 ms). Ubuntu's
earlier large slowdown relative to pre-parity did not recur as a cost of
the newer work: both modern revisions launched their first URL after
the shell was ready, while pre-parity could dispatch it earlier. Compare
earlier historical revisions before assigning the delay to a specific
change. These are synthetic loopback measurements, not proof of a fix
for any native painting issue.

## Historical desktop-link handoff

[Paired CI run 46314225724](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46314225724)
compared the exact revisions before and after [PR #8](https://github.com/Chibbit-99/Dexerion_Source/pull/8):
`c93a7904d10f7c3d3cc03e24341b62cdbe416ac0` and
`36ad8b5b41efbf0b31ed6b6bda9b611a99a4655a`. Both used Electron
44.4.5 and the same separately checked-out benchmark harness. Both
artifact ZIP digests were verified and each contains three alternating
pairs. The test-only [draft #97](https://github.com/Chibbit-99/Dexerion_Source/pull/97)
was closed without merging.

| Median (ms) | Windows before → after | Ubuntu 24.04 before → after |
| --- | ---: | ---: |
| Fresh profile to first HTTP request | 1,280 → 1,266 | 237 → 373 |
| Warm profile restart to first HTTP request | 782 → 927 | 240 → 354 |
| Fresh launch to URL dispatch | 543.4 → 728.2 | 181.3 → 324.7 |
| Warm restart to URL dispatch | 451.1 → 603.9 | 185.6 → 331.1 |
| Fresh tab-restore-ready marker to URL dispatch | −222.5 → 1.7 | −194.1 → 1.4 |
| Warm tab-restore-ready marker to URL dispatch | −211.9 → 1.8 | −199.3 → 1.2 |

Negative intervals mean dispatch preceded the tab-restore-ready marker.
After #8 it followed the marker in every sample. Ubuntu fresh
dispatch-to-request did not get slower (56.1 → 45.1 ms); the shift is
before dispatch. One Ubuntu baseline fresh sample spent about 2.16 s
waiting for Electron readiness, well before dispatch; the other two
reached the first request in 236 and 237 ms. Windows fresh results
overlap; all three warm runs took longer after the change. These are
packaged CLI loopback timings, not native GIO delivery, desktop paint,
or an explanation for intermittent black tabs. Keep the queue that
protects early and multiple desktop links, and test any optimization
separately on native paths and painted content.

## Installer size: unused OCR assets

[PR #99](https://github.com/Chibbit-99/Dexerion_Source/pull/99) kept the unused
OCR files in the source tree but removed them from the packaged application.
The exact tested tree `80c31a9984c4a93018f8af264741132f6442d611` matches
the squash merge `e54316fb7e4201592195b2be28f7846ef1053c34`. The
[browser checks](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46336481299)
and [installer checks](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46336481288)
passed on Windows, Ubuntu and Debian. Windows and Ubuntu verified the real
application archive retained PDF.js, its worker and its license byte for byte.
Text and image-only PDF fixtures distinguish text extraction from OCR; no
release was published.

| Installer | Before (bytes) | After (bytes) | Reduction |
| --- | ---: | ---: | ---: |
| Windows EXE | 131,045,347 | 116,762,312 | 10.9% |
| Debian package | 117,363,584 | 104,270,448 | 11.2% |
| AppImage | 148,580,439 | 133,166,430 | 10.4% |

These are actual installer bytes from the hosted inventory steps, not ZIP
sizes. The [baseline run](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46234095127)
used the same package version (1.0.0-ci) and packaging inputs as the base
of #99; its tested revision differs from the base only in documentation
and the offline benchmark instrumenter. The two builds ran in separate
jobs. This comparison does not measure RAM or startup speed.

## Installer size: development-only dependencies

[PR #101](https://github.com/Chibbit-99/Dexerion_Source/pull/101) moved the
three build-time frontend packages to development dependencies, taking seven
npm package trees out of the application archive without changing locked
versions or vendored runtime assets. The Windows and Ubuntu archive checks
confirmed that `adm-zip` remained and exercised the extension ZIP extractor
and Dexi ZIP exporter with synthetic inputs and the packaged module.
[Source](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46346418261)
and [installed](https://github.com/Chibbit-99/Dexerion_Source/actions/runs/46346418255)
checks passed on Windows, Ubuntu and Debian. The merge `44fe2a662f3e9fa4002a7470ae5377fd4a498b24` has
the tested archive-input tree `20e55d9cd1c77eecb51e7e50710e66b6a09abf6e`.

| Installer | After #99 (bytes) | After #101 (bytes) | Further reduction |
| --- | ---: | ---: | ---: |
| Windows EXE | 116,762,312 | 113,690,601 | 2.6% |
| Debian package | 104,270,448 | 101,629,176 | 2.5% |
| AppImage | 133,166,430 | 128,164,304 | 3.8% |

Actual file sizes from the separate hosted installer runs at package version
1.0.0-ci, not artifact ZIP sizes. No release was published. The measurement
does not establish a change in startup time or RAM.
