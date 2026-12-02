# First-release validation

Validation date is 2 December 2026. The candidate is `v0.1.0-alpha.3`, commit `ebb75b9286f495e3b9246a9c56799de5381fb968`, installed from a fresh GitHub clone.

The package lockfile SHA-256 is `d5cc8e7dac4bdc567e41d748f1b07e73b11a294e473b576f25f11e6537f2e2df`.

## Local checks

| Check | Result |
| --- | --- |
| Fresh `npm ci --ignore-scripts` | Passed |
| `npm test` on macOS arm64 with Node.js 22.23.5 | 41 passed, zero skipped |
| `npm test` on macOS arm64 with Node.js 26.5.0 | 41 passed, zero skipped |
| README `npm run demo` | Verified, HTML report and evidence produced |
| Five real CLI outcomes | Verified exits 0. Still failing, not reproduced, and regressed exit 1. Inconclusive exits 2 |
| Caller branch, uncommitted files, and worktree list | Preserved after all five comparisons |
| Default `init` workflow references | Both references pin `v0.1.0-alpha.3` |
| Browser recording and replay | Recorded a login-page interaction in Chromium. The exported relative navigation replayed successfully on both revisions |
| MCP default tools and saved report | Only the read tool is exposed. It returns the saved verified comparison |
| MCP opt-in execution | Started the external app comparison, rejected a concurrent request as busy, and returned verified evidence after polling |
| Production dependency audit | Zero reported vulnerabilities |

The live recorder also launched Microsoft Edge. Its separate browser instance could not be selected through the available native UI handle, so the completed interactive recording used bundled Chromium.

## External application

The [validation repository](https://github.com/zyw0815/ReproCue-realworld-validation) uses Angular RealWorld at upstream commit `c6aff3856a8d4ef4dc35e37f4564f40d5ff3c9a6`. The application fix is the editor component from [upstream PR 311](https://github.com/realworld-apps/angular-realworld-example-app/pull/311), commit `4dd3f46e3d4cfe8e81f0618a5e55b5b65517cf09`.

The same acceptance file runs on both revisions. It observes the browser sending POST before the fix and PUT after it. Playwright intercepts API requests using synthetic user and article data. The POST response is a validation error and PUT succeeds. This checks the application's actual request method and browser UI with a controlled backend.

The initial integration needed two test corrections. The error list prefixes the message with the field name, and remote font downloads could exceed the screenshot timeout. The scenario now waits for the complete message, blocks font downloads, and allows ten seconds for evidence capture. These changes are in the external acceptance test.

Repeat the comparison from the application repository using the recorded commits.

```sh
node /path/to/ReproCue/bin/reprocue.mjs init
node /path/to/ReproCue/bin/reprocue.mjs verify \
  --base 67255f2b174d7503ccc7188098b25a6202a7f814 \
  --head 2333ade6ae6b7389cee666134935c62324e77bc3 \
  --spec reprocue-tests/edit-article.spec.mjs
node /path/to/ReproCue/bin/reprocue.mjs record \
  http://127.0.0.1:4218/login \
  --spec reprocue-tests/recorded-login.spec.mjs \
  --expect-text 'Need an account?'
```

## GitHub checks

The unmodified released verification and publication workflow templates were installed in the external repository. [Verification run 46888596851](https://github.com/zyw0815/ReproCue-realworld-validation/actions/runs/46888596851) passed on Ubuntu with Node.js 24, uploaded both PNG screenshots and browser traces, and updated one bot comment on [PR 2](https://github.com/zyw0815/ReproCue-realworld-validation/pull/2#issuecomment-7346488125).

A deliberate approval referencing another repository's run was rejected before deployment. [Rejection run](https://github.com/zyw0815/ReproCue-realworld-validation/actions/runs/46887668862).

[Pages publication run 46889126878](https://github.com/zyw0815/ReproCue-realworld-validation/actions/runs/46889126878) passed. The [first public report](https://zyw0815.github.io/ReproCue-realworld-validation/reports/pr-2/1d38fb3738328ff41ffb307d0c8146eafda4a48f/46888596851-1/) returned HTTP 200 and contains both embedded screenshots. Its SHA-256 is `9ee3d1180bc9921953e077f1ef3469671e24bd53e0098a2ffed0a5b7262ad317`.

[Second verification 46889731945](https://github.com/zyw0815/ReproCue-realworld-validation/actions/runs/46889731945) and [publication 46890455736](https://github.com/zyw0815/ReproCue-realworld-validation/actions/runs/46890455736) also passed. The same bot comment removed the superseded approval link when the commit changed, then linked the [new report](https://zyw0815.github.io/ReproCue-realworld-validation/reports/pr-2/2333ade6ae6b7389cee666134935c62324e77bc3/46889731945-1/) after approval. Both report URLs returned HTTP 200 after the second deployment, and the first report's SHA-256 was unchanged. The second report's SHA-256 is `9a79f25614038b517380da952bbc703b3f3ce20929fd5dadc8f57144f891ab9f`.

The first PR link opened the report in the in-app browser, where both screenshots and the overlay slider were checked. The updated report loaded in Edge, and expanding the acceptance step showed the expected PUT versus observed POST failure and both step screenshots. The in-app browser encountered a connection-closed error on the updated URL. HTTP retries and Edge loaded it successfully.

The successful Pages runs include an upstream Node.js 20 deprecation warning for the official Pages actions. The runner executed them with Node.js 24.

These checks pass for the first release's macOS/Linux Playwright comparison, Chromium recording, MCP, PR evidence, and approved public-report workflow. The optional Edge recording path has the narrower coverage described above.

## Evidence

Local raw logs, JSON results, the fresh tool checkout, application checkout, and downloaded evidence are under `.reprocue/release-validation-20261202/`. The checked-in test suite and the linked GitHub runs provide repeatable public checks. This exercise was performed by the project maintainer using a fresh integration of an external application.
