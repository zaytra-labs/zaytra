---
name: zaytra-smoke-testing
description:
  "Verify a running Zaytra product through the admin gateway and public routes as real tenants:
  create tenants, add members with project roles, check every spec scenario, RBAC, tenant isolation,
  public routes, schedules, email and the admin UI. Use in the run-and-verify phase of a Zaytra
  project, instead of e2e suites. Only for customer projects, not for the Zaytra framework
  repository."
---

# Smoke-test a Zaytra product

A scripted check of every spec scenario against the running stack (`npx zaytra dev` +
`ZAYTRA_MODE=edge npx zaytra-runtime`). Last verified on `zaytra@0.1.0-beta.4` (51 checks for a
two-service status page product). Write it as one Python script with no dependencies (stdlib
`urllib`) under a scratch folder, not in the project; it is not an e2e suite. Never create or run
`e2e/` suites unless the user asked. When a detail here disagrees with the installed version, follow
`zaytra-saas-app/references/versioning.md`.

A smoke report does not set spec status. Review test results manually under `specs/AGENTS.md`. If
the user requests Playwright tests, put them in `e2e/**/*.spec.ts` and include the exact scenario ID
in the test title. Only `verified` requires a test link per own scenario.

## Scope: customer projects only

These skills are for projects built on Zaytra, never for the Zaytra framework itself. Before any
other step, check where you are:

- **Customer project** (go on): the root `package.json` lists `zaytra` in `dependencies` and the
  project has `zaytra.yml` and `specs/system/`.
- **Framework repository** (stop): the root `package.json` is `@zaytra/services` or has
  `workspaces`, or `packages/zaytra/package.json` exists. Do not apply this skill there; tell the
  user it only applies to customer projects and follow that repository's own `AGENTS.md`.

## 1. Client and tenant

```python
import http.cookiejar, json, secrets, time, urllib.request
ADMIN = "http://localhost:8080"
G = "http://localhost:4001/graphql"

def gql(query, variables=None, token=None, org=None, project=None):
    headers = {"content-type": "application/json"}
    if token: headers["authorization"] = f"Bearer {token}"
    if org: headers["x-organization-id"] = org
    if project: headers["x-project-name"] = project
    req = urllib.request.Request(G, json.dumps({"query": query, "variables": variables or {}}).encode(), headers)
    try:
        with urllib.request.urlopen(req) as r: return json.load(r)
    except urllib.error.HTTPError as e: return json.loads(e.read() or b"{}")

def signup(prefix):
    email = f"{prefix}-{time.time_ns()}@example.test"
    browser = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def post(path, body):
        req = urllib.request.Request(ADMIN + "/api/auth/" + path, json.dumps(body).encode(),
            {"Content-Type": "application/json", "Origin": ADMIN, "X-Zaytra-Auth": "1"})
        with browser.open(req) as response: return json.load(response)
    attempt = post("start", {"channel": "headless", "consent": True})
    login = post("step", {"attemptId": attempt["attemptId"], "step": {
        "kind": "password/sign-up", "email": email, "password": secrets.token_urlsafe(24)}})
    assert login["status"] == "completed"
    token = login["accessToken"]
    profile = gql("query SmokeProfile { currentUser { id } }", token=token)
    assert profile["data"]["currentUser"]["id"]
    return email, token, lambda: post("logout", {"loginId": login["loginId"]})

def tenant(prefix):
    email, token, logout = signup(prefix)
    org = gql("mutation SmokeOrganizationCreate($i: OrganizationCreateInput!){ organizationCreate(input:$i){ organization { id } } }",
              {"i": {"name": f"{prefix}-{time.time_ns()}", "displayName": prefix.title()}}, token
             )["data"]["organizationCreate"]["organization"]["id"]
    name = f"{prefix}-{time.time_ns()}"
    result = gql("mutation SmokeProjectCreate($i: ProjectCreateInput!){ projectCreate(input:$i){ userErrors { code } } }",
        {"i": {"organizationId": org, "name": name, "displayName": prefix.title()}}, token, org)
    assert not result.get("errors") and not result["data"]["projectCreate"]["userErrors"]
    return {"token": token, "org": org, "project": name, "email": email, "logout": logout}

def call(t, query, variables=None):
    return gql(query, variables, t["token"], t["org"], t["project"])
```

Use the configured Admin origin and an isolated local realm with immediate registration. The Next.js
server handles the authorization code exchange with PKCE. Keep credentials in memory. For a realm
requiring verification, complete the email step through the real Admin form. Poll for the row seeded
by your `projectCreated` handler before the first check. Call `a["logout"]()` for each created
tenant in cleanup.

## 2. Roles for an invited member

A tenant owner can create a project without operator access. For a meaningful permission check,
invite a separate active platform account that has verified its current email and has no site
privileges. Email domains confer no privileges. When SMTP is unavailable, supply `viewer_email` and
`viewer_token` from an isolated verified test fixture.

```python
gql("mutation SmokeOrganizationUpdate($o: ID!, $ops: OrganizationUpdateInput!){ organizationUpdate(organizationId:$o, operations:$ops){ userErrors { code message } } }",
    {"o": a["org"], "ops": {"members": [{"action": "INVITE", "invite": {"email": viewer_email, "roles": [
        {"domain": "org", "role": "member"},
        {"domain": f"project:{project_uuid}", "role": "viewer"}]}}]}},
    a["token"], a["org"])
viewer = {"token": viewer_token, "org": a["org"], "project": a["project"]}
```

- `project_uuid` is the raw project UUID, not the project name or a global id: read it from any of
  your own rows (`select project_id from <schema>.<table> ...`).
- The invited user's existing token works right away.
- Check per resource: viewer reads but cannot write (the mutation answers
  `errors[0].extensions.code == "FORBIDDEN"` for a workflow policy denial and the list is
  unchanged), manager writes what the grants allow and nothing more, admin can do everything. A
  refused write that comes back as `INTERNAL_SERVER_ERROR` is a defect.
- Create a second project in the same organization. Use a non-admin member with a viewer grant only
  in the first project and no organization-wide grant for the resource. Seed distinct rows. Verify
  the first project's list succeeds. Select the second project with the same token and check that
  neither list nor by-id queries expose its rows. Assert the denial or empty result defined by the
  spec. Project selection itself can succeed.

## 3. What to check

For every scenario in the specs, at least:

| Area             | Check                                                                                                                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Happy path       | every command and query returns the expected data                                                                                                                                                                                    |
| User errors      | one invalid input per command returns the documented `code` and `field`                                                                                                                                                              |
| Tenant isolation | Tenant B's owner reads tenant A's ID and receives `null`. A non-member using A's `x-project-name` receives `ADMIN_CONTEXT_SCOPE_INVALID`. Use accounts without operator access privileges regardless of email domain.                |
| RBAC             | viewer and manager as above                                                                                                                                                                                                          |
| Public routes    | JSON fields exactly as the spec allows (assert absence of ids, private URLs, emails); 404 on unknown slug; 429 after the limit; `<b>xss</b>` in a title comes back escaped in HTML                                                   |
| Lists            | page with `first: 2`, follow `pageInfo.endCursor`, check `totalCount`; a garbage `after` and `first` above `maxLimit` return `errors[0].extensions.code == "BAD_USER_INPUT"`, not an internal error; DateTime fields are ISO strings |
| Events           | `select event_type, count(*) from public.domain_events group by 1` shows the expected types                                                                                                                                          |
| Schedules        | wait for the cron (1 minute ticks) and poll the effect; point checks at a local `python3 -m http.server` for UP and a closed port for DOWN (enable private networks in the service config for local runs)                            |
| Email            | see `zaytra-notifications`: delivery rows by key and the mail in Mailpit, follow its links                                                                                                                                           |
| Audit            | `select event_type, count(*) from audit.audit_entries group by 1` has a row per audited write; no `delivery failure` in the dev log                                                                                                  |

Print `PASS`/`FAIL` per check and a total; on `Internal server error` read the edge runtime log (it
carries the subgraph stack trace in development).

## 4. Admin UI in a real browser

When a Chrome or Chromium binary is installed, use `playwright-core` with it (no browser download;
set `executablePath` to that binary):

```ts
import { chromium } from "playwright-core";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
  args: ["--no-sandbox"],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on("console", (m) => m.type() === "error" && console.log("console error:", m.text()));
await page.goto("http://localhost:8080", { waitUntil: "networkidle" });
// sign in with the tenant owner, pick the organization and project, open the module's page.
// A user created through the API sees a "Complete your profile" step (first and last name)
// after the first sign-in: fill it in before looking for the organization.
await page.screenshot({ path: "admin-page.png", fullPage: true });
await browser.close();
```

Pass when the page shows the tenant's data and there are no console errors. Keep the screenshots for
the hand-over.

## 5. Report

List every check with its result, the defects found (framework or product), and what was not
verified and why. A failed delivery in the dev log (`Event handler reported delivery failure`) is a
finding, not noise.
