# Dexerion paired resource benchmark

The **Dexerion paired resource benchmark** Actions workflow checks out the
pre-parity revision `716a4529b601f26f81b91448c74f0707c5fe46a5` and the candidate.
On each runner it uses the same package version and packaging generator for
both revisions. The artifacts are benchmark data only; it does not publish.

- **Startup:** a fresh profile each time, from the test harness starting the
  packaged executable to the first request for a loopback fixture passed on the
  command line. This includes normal packaged initialization, plus harness launch
  overhead. It is not system cold boot or time to first paint.
- **Memory:** at one and ten loaded tabs, after a fixed 2.5-second settling
  interval. The workload uses ten distinct loopback hostnames and no outside
  traffic. Linux sums PSS (shared pages are apportioned); Windows sums working
  set and reports private bytes in a separate column. Compare within each OS,
  not across OSes.
- **Storage:** compressed package size, unpacked application file bytes
  (excluding filesystem overhead, shortcuts and installer bookkeeping), and
  throwaway profile bytes after the trial. These are separate measurements.
- **Repeatability:** three trials per revision with alternating order. Read the
  raw values in the job artifacts and compare paired medians. Treat small
  changes within the trial spread as noise; don't extrapolate from synthetic CI
  pages to arbitrary websites or real desktop workloads.

The benchmark runs on Windows and Ubuntu runners. It is separate from the
Debian installer smoke test, and does not establish GNOME/KDE behavior
or general browser performance on its own.
