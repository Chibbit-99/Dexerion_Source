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
