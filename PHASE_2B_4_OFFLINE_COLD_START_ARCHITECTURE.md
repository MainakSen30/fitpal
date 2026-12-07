# FitPal Phase 2B.4 — Offline Cold-Start Recovery Architecture & Security Design

**Date:** December 7, 2026
**Repository:** `/Users/mainaksen/projects/fitpal`
**Branch:** `staging` (tracking `origin/staging`)
**HEAD:** `0ed3496`
**Phase type:** Architecture, security analysis and implementation planning only.
**Status:** No implementation file, dependency, storage schema, session, logout or navigation code was changed in this phase.

---

## 0. Preflight

### 0.1 Repository state

```
repository root : /Users/mainaksen/projects/fitpal
branch          : staging
HEAD            : 0ed3496  docs: update Phase 2A implementation report
upstream        : origin/staging
staged          : (none)
untracked       : (none)
unstaged        :
  M apps/mobile/app/(tabs)/workout.tsx
  M apps/mobile/src/lib/workout-draft-projection.test.ts
  M apps/mobile/src/lib/workout-draft-projection.ts
```

The three unstaged files are the Phase 2B.3.2.1 user-scoped draft discovery work. They are preserved untouched. They are the expected historically-referenced modifications, and the checkout matches the expected Phase 2B.3.2.1 state (branch `staging`, HEAD `0ed3496`, same three files).

No reset, clean, stash, discard, checkout, stage, commit, push, merge, rebase or deploy was run.

### 0.2 Files inspected

| Area | File |
|---|---|
| Session | `apps/mobile/src/lib/session.ts` |
| Session gate | `apps/mobile/src/components/SessionGate.tsx` |
| Root routing | `apps/mobile/app/_layout.tsx`, `apps/mobile/app/index.tsx`, `apps/mobile/app/(tabs)/_layout.tsx`, `apps/mobile/app/(auth)/_layout.tsx` |
| Draft owner | `apps/mobile/src/lib/workout-draft-owner.ts` |
| Draft storage | `apps/mobile/src/lib/workout-draft-storage.ts` |
| Projection / recovery | `apps/mobile/src/lib/workout-draft-projection.ts` |
| Coordinator | `apps/mobile/src/lib/workout-mutation-coordinator.ts` |
| HTTP client | `apps/mobile/src/lib/api.ts`, `apps/mobile/src/lib/api-url.ts`, `apps/mobile/src/lib/signup-storage.ts` |
| Logout | `apps/mobile/src/lib/logout.ts`, `apps/mobile/src/lib/profileLogout.ts` |
| Connectivity | `apps/mobile/src/lib/connectivity.ts` |
| UI | `apps/mobile/app/(tabs)/workout.tsx` |
| Platform | `apps/mobile/package.json`, `apps/mobile/app.json` |

### 0.3 Diagnostics executed

- Read-only source inspection (`cat`, `sed`, `grep`) and line-number mapping.
- No test suite was run for this phase because no code changed; the last recorded suite state is 625 passing mobile tests, clean typecheck and clean lint on the same tree.
- No dependency was installed and no network request was made.

---

## 1. Executive summary

The app currently cannot recover an already-started workout after a cold start without connectivity. The blocker is **not** the workout draft storage — that layer is user-scoped, validated, durable and already capable of being discovered without a server-provided workout id. The blocker is the **session gate**: `SessionGate` calls `session.restore()`, which requires a successful `/auth/me` validation, and an offline validation produces `{ status: 'error', errorReason: 'network' }`, which renders a full-screen blocking error before any authenticated route (including the workout screen) can mount.

The correct fix is **not** to loosen session restoration. `session.user.id` must remain a server-resolved identity, and the stored token must remain non-authoritative.

This report recommends a **restricted, opt-in, time-boxed, device-bound offline workout authorization** (**Option C — hybrid**):

1. After a successful, server-validated session, the app writes a small **offline workout authorization record** into `expo-secure-store` with `requireAuthentication: true`, so the OS protects the record with biometrics/device credential.
2. The record contains only `{ schemaVersion, userId, workoutId, issuedAt, expiresAt }`. It contains no token, no credential and no draft payload.
3. On an offline cold start, `SessionGate` may offer a separate **"Unlock saved workout"** path. Reading the record requires the OS local-authentication prompt.
4. Unlocking produces a **new, independent `LocalOfflineAuthorization` state**. It never sets `session.status = 'authenticated'`, never fabricates `session.user`, never enables any API query, and never replays pending operations.
5. Only the persisted draft for the authorized `userId` is exposed, in a dedicated restricted screen that reuses the existing workout presentation but none of the server queries.
6. When connectivity returns, the app performs normal `/auth/me` validation. Only a fresh server-authenticated session may resume the full app or replay anything.

This is a design proposal. **Five decisions require explicit approval before any code is written** (see §14), notably: whether to build it at all, whether biometrics may be required, the expiry window, re-lock-on-background behavior, and whether logout must clear the offline record.

---

## 2. Current architecture and verified code references

### 2.1 Session lifecycle (`session.ts`)

`SessionSnapshot` is `{ status, user, errorReason? }` with `SessionStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error'` (`session.ts:18-25`). `SessionUser.id` is the only identity used to enable protected queries.

Verified behavior:

- The token lives in SecureStore under `auth_token` (`secureSessionStorage`, `session.ts:46-50`; key defined in `signup-storage.ts:4`).
- `validateSessionToken(token)` calls `GET /auth/me` with `Authorization: Bearer <token>` and classifies the result (`session.ts:68-77`). `{ user: null }` means no session; 401 means unauthorized; no HTTP status means `network`; anything else is `server`.
- `restore()` (`session.ts:337-411`) reads the stored token, publishes `loading`, validates it, and then:
  - `authenticated` → `recordLocalWorkoutDraftOwner(result.user.id)` and publish `authenticated(user)` (`session.ts:379-384`);
  - `network` → publish `failed('network')` (`session.ts:383-390`);
  - `server` → publish `failed('server')`;
  - `no-session` / `401` → `invalidate(stored)`, deleting the token.
- `establish(token, user)` (`session.ts:219-236`) only records a draft owner and publishes `authenticated` when a user object is supplied by a server-validated login/verification flow; otherwise it publishes `authenticated(null)` and starts a `/auth/me` identity bootstrap.
- Important nuance: in `restore()`, `token = stored` is assigned **before** validation. On a network failure the session status becomes `error`, but `session.currentToken()` can still return the stored token. This matters for the offline design: no offline path may mount a screen that issues API requests, because `api.ts:24-26` would attach that token.
- `resolveSessionGateView(state)` (`session.ts:456-470`) maps `loading → loading`, `error → blocking-error`, and `authenticated + no user + network/server → app with a retry banner`. There is no offline view.

### 2.2 Session gate and routing

- `SessionGate` calls `void session.restore()` once on mount (`SessionGate.tsx:40-43`).
- On `unauthenticated` it clears the whole React Query cache (`SessionGate.tsx:46-49`).
- On `resolveSessionGateView(...).kind === 'loading'` it renders a splash; on `blocking-error` it renders the full-screen "Connection lost / Sign-in check unavailable" card and nothing else (`SessionGate.tsx:58-105`).
- `app/_layout.tsx` wraps the entire navigation `Stack` in `SessionGate`, so an offline error blocks every route.
- `app/index.tsx` redirects based on `state.status === 'authenticated'` only.

Consequence: **an offline cold start never reaches `/(tabs)/workout`**, regardless of what is persisted on disk.

### 2.3 Local draft ownership (`workout-draft-owner.ts`)

- Owner record key: `fitpal.workout-draft-owner.v1` (`workout-draft-owner.ts:1`).
- Record shape is strictly `{ userId: string }`; unknown keys are rejected (`parseLocalWorkoutDraftOwner`).
- `recordLocalWorkoutDraftOwner(userId)` is called only after a server-resolved identity (`session.ts:163`, `session.ts:227`, `session.ts:383`) and is best-effort (`workout-draft-owner.ts:72-84`).
- `resolveLocalDraftAccess(serverUserId)` returns `allowed` only when a server user id exists, an owner record exists, and the two match; otherwise `no-owner` / `owner-mismatch` (fail closed) (`workout-draft-owner.ts:112-132`).
- `readLocalDraftOwnerForOfflineScope()` returns the owner id **for storage scoping only** and is explicitly documented as never authentication (`workout-draft-owner.ts:128-139`).
- `clearLocalWorkoutDraftOwner()` exists but is **not called from the logout flow**.

### 2.4 Draft storage (`workout-draft-storage.ts`)

- Versioned document, `schemaVersion = 1`, key prefix `fitpal.workout-draft.v1` (`workout-draft-storage.ts:3-4`).
- Key: `` `${prefix}.${encodeURIComponent(userId)}` `` (`workoutDraftStorageKey`, `workout-draft-storage.ts:290-295`).
- Document: `{ schemaVersion, userId, revision, savedAt, workoutSnapshot, pendingOperations }` (`workout-draft-storage.ts:77-90`).
- Operation states: `pending | ambiguous | server_rejected | confirmed_unfinalized` (`workout-draft-storage.ts:16-27`).
- Validation enforces schema version, positive revision, `userId === expectedUserId`, snapshot shape and operation shape (`workout-draft-storage.ts:312+`).
- The storage interface is AsyncStorage-like and **explicitly unencrypted** (`workout-draft-storage.ts:5-13`, `:75`). No credentials or secrets are allowed in the document.

### 2.5 Projection and recovery (`workout-draft-projection.ts`)

- Query keys are user-scoped: `['workout-draft-projection', userId, ...]`, including a single `draft` key that needs no workout id (`workout-draft-projection.ts:10-18`).
- `loadWorkoutDraftForProjection({ userId, workoutId?, storage })` requires `resolveLocalDraftAccess(userId)` to return `allowed`, then reads and validates storage (`workout-draft-projection.ts:33-52`).
- `recoverableDraftWorkout(draft)` returns the snapshot workout for `in_progress`, or a `completed` workout only while unresolved operations remain (`workout-draft-projection.ts:54-60`).
- `draftForWorkout(draft, workoutId)` scopes the draft to the displayed workout by snapshot id or operation workout id (`workout-draft-projection.ts:62-72`).
- `projectWorkoutDetail(serverDetail, draft)` returns `source: 'local'` while unresolved operations exist (or when there is no server detail), otherwise `source: 'server'` (`workout-draft-projection.ts:80-115`). The server query cache is never mutated with local data.

### 2.6 Mutation coordinator (`workout-mutation-coordinator.ts`)

- `resolveOwnerForLocalPersist()` (`:278-295`): if server-authenticated, requires a matching owner via `resolveLocalDraftAccess`; if **not** server-authenticated, it may use `readLocalDraftOwnerForOfflineScope` for local scoping only. This already permits local-only persistence without a server session.
- `canAttemptServer(userId)` (`:297-304`): requires `isServerAuthenticated()`, `getServerUserId() === userId`, and an `allowed` owner match. A local owner alone never authorizes a send.
- `canSendNow` (`:398-403`) additionally requires `connectivity === 'online'`, no blocking operation and no in-flight send.
- `createDefaultWorkoutMutationCoordinator` wires `getServerUserId`/`isServerAuthenticated` from `session.getSnapshot()`, requiring `status === 'authenticated' && !!user?.id` (`:643-680`).

So the coordinator **already has the correct split**: local persistence can proceed under local scope, while server sends/replay require a server-authenticated session. The gap is only that the UI cannot be reached offline to trigger local persistence.

### 2.7 Logout (`logout.ts`, `profileLogout.ts`)

- Cleanup runs before server revocation; if cleanup fails, the session is left intact and the user can retry (`logout.ts:78-95`).
- The only registered cleanup is Rest Timer cleanup (`profileLogout.ts:13-30`). **Logout does not delete the workout draft, the draft owner record, or any offline authorization record**, because no such record exists yet.
- `SessionGate` clears the React Query cache on `unauthenticated` (`SessionGate.tsx:46-49`).
- Account isolation for drafts is achieved by the user-scoped storage key, not by deleting the old draft.

### 2.8 Platform and storage capabilities

- Expo `^58.0.22`, React Native `0.88.1`, React `19.3.0`, `expo-secure-store ~58.0.2` (`package.json`).
- **No biometric/local-authentication usage anywhere** in `src/` or `app/` (grep for `LocalAuthentication`, `biometric`, `FaceID`, `requireAuthentication` returned nothing).
- `expo-local-authentication` is **not** installed.
- `app.json` declares the `expo-secure-store` config plugin with no options and no Face ID usage description.
- NetInfo maps to `online | offline | unknown` (`connectivity.ts`), defaulting to `unknown`.
- The app also targets web (`app.json` `web.output: static`); SecureStore and OS biometrics are not available on web. Any offline design must fail closed on web.

---

## 3. Root cause of the offline cold-start limitation

Verified chain:

1. Cold start → `SessionGate` mounts → `session.restore()` (`SessionGate.tsx:41`).
2. `restore()` reads the token and calls `/auth/me` (`session.ts:354-372`).
3. With no connectivity, `validateSessionToken` classifies the failure as `{ kind: 'network' }` (`session.ts:68-77`).
4. `restore()` publishes `failed('network')` (`session.ts:388`).
5. `resolveSessionGateView` maps `error` to `blocking-error` (`session.ts:456-463`).
6. `SessionGate` renders only the connection error card (`SessionGate.tsx:76-105`), so no route mounts.
7. Even if the workout route could mount, it enables its draft query only when `sessionState.status === 'authenticated'` and `session.user.id` exists (`workout.tsx:79-82`, `:96-108`), and `loadWorkoutDraftForProjection` requires `resolveLocalDraftAccess(userId)` → `allowed`, which requires a server user id.

The draft is present, valid and recoverable on disk; the app has no **authorization state** that permits reading it without a server-validated identity. That is the entire limitation.

---

## 4. Security boundary definitions

### 4.1 The four concepts

| Concept | Definition | Where it lives | Authorizes |
|---|---|---|---|
| **A. Server authentication** | The server validated the session and returned an authoritative user identity. | In-memory `SessionSnapshot.user.id`, only after `/auth/me` or a server-validated login. | Authenticated API requests; pending-operation replay. |
| **B. Local draft ownership** | A previously recorded user id associated with a local draft. | SecureStore `fitpal.workout-draft-owner.v1` + draft key namespace. | Storage scoping / owner comparison only. Never authentication. |
| **C. Offline local authorization** | A separately established capability that permits access to one previously authorized local workout while the server is unreachable. | A new, OS-authentication-bound SecureStore record **plus** an in-memory `LocalOfflineAuthorization` state. | Reading/projecting one user-scoped draft; persisting local mutations for that user. Nothing else. |
| **D. Server authorization** | The server independently validates each request and enforces ownership/permissions. | Server. | All server-side reads/writes, including completing a workout. |

### 4.2 Allowed and forbidden transitions

```
A (server auth) ──validated /auth/me──► A   (renewed, may change user)
A ──server-validated login──► A
A ──401 / {user:null}──► unauthenticated   (token deleted)

B ──record after A──► B
B ──owner mismatch──► fail closed (no access, no deletion)
B ──corruption──► fail closed (no access, no deletion)

C ──created only while A is valid AND B matches AND recoverable draft exists──► C (locked record)
C ──OS local auth success──► C (authorized, in memory)
C ──OS local auth fail/cancel──► C (locked) or absent per policy
C ──expiry / background timeout / logout──► C (absent)
C ──fresh server auth (A)──► C becomes unnecessary; refresh or clear per policy

Forbidden, always:
C ──► A            (offline authorization must never set status=authenticated or fabricate user)
C ──► D            (offline authorization must never authorize API calls or replay)
stored token ──► A (without server validation)
B alone ──► A or D
C + B ──► server send (still requires A)
```

### 4.3 Authority table

| Operation | Required authority |
|---|---|
| Display restricted local workout | Approved `LocalOfflineAuthorization` **and** validated draft ownership (`C` + `B`), with a recoverable `in_progress` draft |
| Persist a local workout mutation | Same (`C` + `B`); coordinator's local-scope path |
| Fetch server workout | `A` (server-authenticated session) only |
| Submit a workout mutation to the API | `A` **and** matching owner **and** connectivity online |
| Replay a pending operation | `A` + `session.user.id === draft owner` + explicit Phase 2C approval |
| Complete a workout server-side | `D`; never `C` |
| Logout / clear local auth | Existing logout flow plus approved offline-record cleanup |

---

## 5. Strategy comparison

### Option A — Device biometric / local-authentication gate

The user must unlock locally before accessing the previously authorized workout, but the authorization record itself is a plain SecureStore value.

- **Security:** Strong against a locked/borrowed device and casual access. Does **not** stop extraction on a compromised OS, and does not prove the account is still valid on the server. If the record is a plain `{userId}`, an attacker with app-container access and a jailbroken/rooted device may read it.
- **UX:** One prompt per unlock; can be annoying if required on every resume.
- **Complexity:** Low-to-medium; needs `expo-local-authentication` (new dependency) plus a record.
- **Platform:** Works on iOS/Android; no biometric hardware or no enrollment must fall back to device credential or deny.
- **Revocation:** None while offline; local-only.
- **Account isolation:** Depends entirely on the record's `userId` and owner comparison.
- **Verdict:** Necessary as an unlock UX, insufficient alone as the record protection.

### Option B — Previously established device-bound authorization

A capability established after a successful server-authenticated session and protected by the device keystore, without an explicit biometric prompt (e.g., SecureStore item not `requireAuthentication`).

- **Security:** Better than a plain owner record because it is a distinct authorization artifact, but if it can be read without OS user authentication, a stolen unlocked device or an app-container extraction gets access. "Storing `{userId}` in SecureStore" alone is **not** sufficient, exactly as the brief warns.
- **UX:** Seamless (no prompt).
- **Complexity:** Low.
- **Platform:** SecureStore is available on iOS/Android.
- **Revocation:** None while offline.
- **Account isolation:** Must still bind `userId` to owner and draft.
- **Verdict:** Not sufficient alone for a health/workout dataset on a shared or stolen device.

### Option C — Hybrid (recommended)

Device-bound authorization record written to SecureStore with `requireAuthentication: true` (OS-enforced biometric/device-credential access control), plus an explicit unlock state machine.

- **Security:** The record is encrypted at rest **and** cannot be read without OS user authentication. On supported platforms, enrollment changes invalidate the item (fail closed). It still is not server authentication and does not stop a fully compromised OS.
- **UX:** One OS prompt on unlock; can be configured to re-lock after background.
- **Complexity:** Medium. Requires one new dependency (`expo-local-authentication`) for availability/enrollment checks and prompt handling; `expo-secure-store` already supports `requireAuthentication`.
- **Platform:** iOS/Android. Web must be unsupported/fail closed. Devices without biometrics need a documented device-credential fallback or denial.
- **Revocation:** None while offline; bounded by expiry and re-validation on reconnect.
- **Account isolation:** Record carries `userId`; must equal the owner record and the draft document `userId`.
- **Verdict:** Best match for the stated invariants.

### Option D — No offline cold-start access (current behavior)

- **Security:** Strongest; no new local capability and no new dependency.
- **UX:** A user mid-workout in a gym basement loses the session on app restart. This is the current, explicit limitation.
- **Complexity:** Zero.
- **Platform:** Universal.
- **Revocation:** Trivially correct.
- **Verdict:** The safe fallback. It should remain an explicit product decision, not an accident. If the product does not need gym-basement recovery, option D is the correct answer and this report stops at §14 decision 1.

### 5.1 Comparison matrix

| Criterion | A: biometric gate only | B: device-bound record | C: hybrid | D: no access |
|---|---|---|---|---|
| Security | Medium | Medium-low | **High (within platform limits)** | **Highest** |
| UX | Prompt each unlock | Seamless | Prompt on unlock | No recovery |
| Complexity | Medium | Low | Medium | None |
| Platform | iOS/Android | iOS/Android | iOS/Android; web denied | All |
| Revocation while offline | None | None | None (expiry-bound) | N/A |
| Account isolation | Record-dependent | Record-dependent | Record + owner + draft triple-check | N/A |
| Recovery | Yes | Yes | Yes | No |
| Failure modes | Prompt cancel, no hardware | Silent read on stolen device | Prompt cancel, enrollment change, expiry | Total loss of offline session |
| New dependency | `expo-local-authentication` | None | `expo-local-authentication` | None |

---

## 6. Recommended architecture and rationale

### 6.1 Recommendation

Adopt **Option C**, opt-in, time-boxed, and strictly scoped to **one already-started workout** per user.

Rationale, grounded in the verified code:

- The draft layer is already correct and user-scoped; no schema change is needed.
- The coordinator already separates local persistence from server sends (`workout-mutation-coordinator.ts:278-304`, `:398-403`); no replay logic is added.
- The projection layer already renders a local snapshot without server detail (`workout-draft-projection.ts:80-115`) and already recovers a workout from the snapshot (`:54-60`).
- The only missing piece is an authorization state that is **independent of** `SessionSnapshot`.

### 6.2 The offline authorization record

Proposed SecureStore key:

```
fitpal.offline-workout-auth.v1.<encoded userId>
```

Proposed value (JSON, must remain ≤ 2048 bytes because SecureStore enforces that limit; this is far below it):

```json
{
  "schemaVersion": 1,
  "userId": "<server-resolved user id>",
  "workoutId": "<workout id of the started workout>",
  "issuedAt": 1765000000000,
  "expiresAt": 1765604800000
}
```

Stored with:

- `requireAuthentication: true`
- an explicit `authenticationPrompt` such as "Unlock your saved workout"
- `keychainAccessible` set to the platform default appropriate for after-first-unlock (final value is a §14 decision)

It contains **no** auth token, no refresh token, no password, no secret and no draft payload. It is a capability to read a local draft, not a credential.

### 6.3 Creation rules (all required)

Write the record only when **all** are true:

1. `session.status === 'authenticated'` and `session.user.id` is a server-resolved id.
2. `resolveLocalDraftAccess(session.user.id)` returns `allowed`.
3. A validated draft exists for that user with `recoverableDraftWorkout(draft) !== null`.
4. The user has opted in (or the approved policy auto-enables it).
5. The OS reports biometrics/device credential available (`SecureStore.canUseBiometricAuthentication()` / `expo-local-authentication` checks).

If any check fails, do not write and do not delete existing data.

### 6.4 Unlock rules (all required)

On an offline cold start:

1. `SessionGate` is in `error: 'network'` (or `error: 'server'` only if the approved policy includes it; recommended: network only).
2. Read the offline authorization record. This read triggers the OS prompt.
3. Verify `schemaVersion`, `userId`, `expiresAt > now`, and that the record's `workoutId` matches a validated draft snapshot.
4. Read the owner record and require `owner.userId === record.userId`.
5. Read the draft and require `draft.userId === record.userId`.
6. Read the React Query cache only for the local draft; never populate `workoutKeys.detail` with local data.
7. Transition `LocalOfflineAuthorization` to `authorized` with the verified `userId` and `workoutId`.

Any failure ⇒ stay locked/absent, show a generic message, **never delete** the draft.

### 6.5 What offline authorization may and may not do

May:

- Mount the restricted workout screen for the verified `userId`/`workoutId`.
- Read and project that one draft.
- Persist local mutations through the existing coordinator local-scope path (which already refuses to send when `isServerAuthenticated()` is false).

May not:

- Set `session.status = 'authenticated'`.
- Populate `session.user`.
- Enable `workoutsQuery`, `detailQuery`, or any API-backed query.
- Call `api` directly or allow the axios interceptor to attach the stored token for an offline action.
- Replay pending operations.
- Access any other authenticated tab or route.
- Create a new workout offline.

### 6.6 Why not simply cache the user id / weaken `/auth/me`

Caching `session.user` and treating it as authenticated would violate invariants 1–6 and 11, would allow the full tab navigator and all API calls after a cold start with a possibly revoked token, and would make the `api.ts` interceptor attach a stale bearer token. It is explicitly rejected.

---

## 7. State model and transitions

### 7.1 Independent state machines

Do **not** collapse these into one boolean.

```
ServerSessionState
  loading
  authenticated(user)
  authenticatedUnresolved(reason)   // token present, identity not resolved
  unauthenticated
  error(reason: network | server | storage-read | cleanup)

ConnectivityState
  online | offline | unknown

LocalOwnerState
  unknown | present(userId) | missing | unreadable

OfflineAuthState
  absent
  locked(record)        // record exists, OS prompt not yet passed
  authorizing
  authorized(record)    // in-memory only
  failed(reason)        // denied | cancelled | unavailable | expired | corrupt | mismatch
  expired

OfflineAccessState (derived, not stored)
  none | ready(draft) | corruptDraft | noDraft
```

### 7.2 Transition diagram

```
                     app launch
                         |
                         v
             +-----------------------+
             |  ServerSessionState   |
             +-----------+-----------+
                         |
        +----------------+----------------+
        |                                 |
   /auth/me ok                     /auth/me network fail
        |                                 |
        v                                 v
 authenticated(user)               error('network')
        |                                 |
        |                                 +--> OfflineAuthState?
        |                                        |
        |                          absent <------+------> locked(record)
        |                             |                      |
        |                             v                      v
        |                        no access            OS prompt
        |                                                    |
        |                          +-------------------------+-------------------------+
        |                          |                                                   |
        |                    success                                              cancel/fail
        |                          |                                                   |
        |                          v                                                   v
        |                 authorizing -> authorized(record)                     failed(reason)
        |                          |                                                   |
        |                          v                                                   v
        |              verify owner + draft (triple match)                      exit / retry
        |                    |              |
        |                 mismatch        match
        |                    |              |
        |                    v              v
        |              fail closed     OfflineAccessState.ready(draft)
        |              (keep data)     restricted workout screen
        |
        +--> full app (tabs), API enabled, replay gated by Phase 2C

  connectivity returns
        |
        v
  session.restore() / retry()
        |
   +----+---------------------+
   |                          |
 /auth/me ok            401 / {user:null}
   |                          |
   v                          v
 authenticated(user)     unauthenticated
   |                     (token deleted; offline auth cleared)
   v
 if authorized.userId !== new user.id -> clear offline auth, never expose old draft
 resume full app
```

### 7.3 Transition table

| Trigger | From | To | Notes |
|---|---|---|---|
| Online `/auth/me` success | loading | authenticated(user) | Existing behavior, unchanged |
| Offline `/auth/me` network fail | loading | error(network) | Existing behavior |
| Offline fail + record absent | error(network) | no access | Current UX; may offer "sign in" only |
| Offline fail + record present | error(network) | locked(record) | Show "Unlock saved workout" |
| User taps unlock | locked | authorizing | OS prompt |
| OS auth success + triple match | authorizing | authorized | Restricted screen |
| OS auth cancel/fail | authorizing | failed | Stay outside |
| Record expired | locked | expired | Offer reconnect; keep draft |
| Owner mismatch | authorizing | failed(mismatch) | Fail closed, no deletion |
| Draft corrupt | authorized | corruptDraft | Safe failure, no overwrite |
| Draft missing | authorized | noDraft | Do not fabricate |
| Background timeout | authorized | locked | Per §14 decision |
| Connectivity restored + `/auth/me` ok | error(network) | authenticated(user) | Full app |
| Connectivity restored + 401 | error(network) | unauthenticated | Token deleted |
| Account switch (new login) | any | authenticated(newUser) | Clear foreign offline record |
| Logout | authenticated | unauthenticated | Clear offline record (approval item) |

---

## 8. Restricted offline UX

### 8.1 Presentation

- **A dedicated route**, `app/offline-workout.tsx`, rendered in place of the authenticated stack when the session is in `error(network)` and an offline record exists. Do not mount `(tabs)`.
- `SessionGate` gains a new view kind (e.g. `offline-recovery`) produced by `resolveSessionGateView`, or the root layout conditionally renders the route. Either way, the restricted route is **outside** the tab navigator so no other authenticated screen is reachable.
- The route reuses the existing presentation component in `workout.tsx` (the inner component around `:376-500` that takes `exercises`, `busyWithSets`, `completing`, `pendingSetId`, `pendingAddExerciseId`, `onToggleSet`, `onAddSet`, `onFinish`). The container supplies only persisted-draft data and **no** server queries. This preserves rendering without redesign.

### 8.2 Scenario matrix

| Scenario | Required behavior |
|---|---|
| Cold start online | Existing restore + tabs, unchanged |
| Cold start offline, record exists | Show restricted unlock entry; on success render draft only |
| Cold start offline, no record | No protected workout data; show connection error / sign-in |
| Unlock success, draft exists | Render the recovered workout; local mutations persist, none send |
| Unlock success, draft corrupt | Safe error; do not overwrite or delete |
| Unlock success, no draft | Do not fabricate; exit to error/sign-in |
| Biometric fails | Stay outside; generic message; retry allowed |
| User cancels | Stay outside; no state change |
| Device auth unavailable | Per §14 decision: deny (recommended) or device-credential fallback |
| Different account signs in online | Never expose prior draft; clear prior offline record |
| Connectivity returns | Normal `/auth/me`; only then full app |
| Server validates different account | Clear prior offline auth; do not expose |
| Server rejects/revokes | No offline/session operations; delete token per existing flow |
| Logout | Per approved policy; recommended clear offline record |
| Background/resume | Per §14 decision; recommended re-lock |
| Device restarts again | Record persists; same unlock flow |
| Web | Unsupported; fail closed |

### 8.3 Exit and errors

- "Exit" / "Sign in" returns to the existing connection error or login; it drops the in-memory authorization.
- Errors never include user ids, storage keys, token fragments or server payloads.
- Copy example: "This saved workout is locked. Unlock to continue. Your data stays on this device."
- A persistent, non-alarming banner while offline: "Offline — changes are saved on this device and will sync when you sign in again." (Sync itself remains Phase 2C.)

### 8.4 Scope guard

No offline dashboard, plan, logbook, profile or new-workout creation. If the draft's workout is `completed` and has no unresolved operations, `recoverableDraftWorkout` returns `null`, so the restricted screen does not resurrect a finished session.

---

## 9. Account isolation and logout behavior

### 9.1 Isolation rules

- Draft storage key is user-scoped (`workout-draft-storage.ts:290-295`).
- Owner record is a single "last server-validated user" marker; it is overwritten by `recordLocalWorkoutDraftOwner` on each successful server auth.
- Offline record carries its own `userId`; unlock requires `record.userId === owner.userId === draft.userId`. Any mismatch fails closed.
- On a successful online authentication as a **different** user, clear the previous offline record **after** the new identity is confirmed and **without** touching the previous user's draft.
- Query keys include the user id (`workout-draft-projection.ts:10-18`; `workout.tsx:88-108`), so no draft projection is shared across accounts.
- On `unauthenticated`, `SessionGate` already clears the query cache (`SessionGate.tsx:46-49`).

### 9.2 Logout

Current verified behavior: logout clears the Rest Timer and revokes the token; it does **not** touch the draft or owner (no offline record exists yet).

Recommended, and requiring explicit approval because it changes logout semantics:

1. Keep Rest Timer behavior exactly as-is.
2. During the existing pre-revocation cleanup, also delete the current user's offline authorization record (best effort, reported like the Rest Timer cleanup).
3. Do **not** delete the draft on logout (preserves data and matches current behavior); the next account cannot read it because the owner record and keys differ.
4. If offline-record deletion fails, treat it like `cleanup-failed`: do not claim a clean sign-out; allow retry.

Race rules:

- Logout during `authorizing`: invalidate the in-memory authorization generation so a late OS success cannot publish `authorized`.
- Logout after `authorized`: immediately drop in-memory authorization and clear the record.
- A new login during an old logout: the existing token-scoped `remoteRevoked` logic already prevents a stale 401 from erasing a newer session (`session.ts:255-327`); the offline cleanup must be generation-scoped the same way.

---

## 10. Threat model

| # | Threat | Scenario | Impact | Existing mitigation | Proposed mitigation | Residual risk |
|---|---|---|---|---|---|---|
| 1 | Stolen unlocked device | Attacker opens app; session restore fails offline; tries saved workout | Draft/workout data exposure | Session gate blocks; OS lock screen | OS auth-bound SecureStore record; prompt required | Attacker who knows device passcode can unlock |
| 2 | Stolen locked device | Device encrypted | Data exposure | OS disk encryption; SecureStore | Auth-bound record unreadable without unlock | OS-level compromise |
| 3 | Local storage extraction | Attacker dumps app container | Draft is plaintext AsyncStorage | No secrets stored; key scoped | Optional draft encryption (approval item); keep no secrets | Workout data readable if device compromised |
| 4 | Shared device / account switch | User B signs in after A | B sees A's draft | User-scoped keys; owner mismatch | Triple match; clear foreign offline record on login | Data remains on disk (by design) |
| 5 | Biometric enrollment change | New fingerprint/face added | Prior capability should die | None | SecureStore auth-bound item invalidation (verify per platform); owner/draft checks | Platform-specific behavior must be device-tested |
| 6 | Rooted/jailbroken device | Hooks/reads memory | Bypass local gate | OS protections only | Expiry, triple match, no secrets in draft | Not preventable client-side |
| 7 | Remote logout while offline | Server revoked; device offline | App may show stale local workout | None until reconnect | Expiry + re-auth on reconnect; clear on 401 | **Unavoidable** until reconnect; document in UX |
| 8 | Expired/revoked server session | Same as 7 | Same | `/auth/me` on reconnect | No server operations until fresh auth | Same |
| 9 | Corrupt offline record | Truncated/tampered JSON | Unlock failure | Strict parse, unknown-key rejection | Fail closed; never delete draft | DoS on local access |
| 10 | Corrupt draft | Bad JSON/shape | Screen failure | `validateWorkoutDraftDocument`; read returns invalid | Show safe error; never overwrite | Local access unavailable |
| 11 | Concurrent restore + unlock | Slow `/auth/me` while user unlocks | Stale authorization | Revisions in session controller | Generation token on offline auth; discard on session change | Small race window; tested |
| 12 | Logout race | Logout while unlocking | Authorization survives | Token-scoped logout markers | Generation invalidation; clear record | Requires careful tests |
| 13 | Stale React Query cache | Previous account data in cache | Cross-account leak | `queryClient.clear()` on unauthenticated | Use local-only keys; never seed server keys | Cache present during error state until cleared |
| 14 | Offline identity used in API | Screen mounts a query while offline | Request with stale bearer token | Session gate currently blocks | Restricted route issues no API; coordinator blocks sends | Future code could regress; add tests |
| 15 | Authorization outlives intent | User stops using app | Stale local access | None | Absolute expiry + background re-lock | Window until expiry |

Explicit statement: **biometric authentication does not make local storage invulnerable.** It raises the cost of access on a locked/borrowed device and binds the record to the device's current enrollment. It does not protect against a compromised OS, and it says nothing about server-side authorization or revocation.

---

## 11. Failure handling

| Failure | Detection | Behavior | Data handling |
|---|---|---|---|
| No biometric hardware | capability check | Deny offline access; offer sign-in/retry | Keep record and draft |
| Biometrics not enrolled | capability check | Deny; explain how to enroll | Keep |
| Prompt cancelled | OS result | Return to locked; no error detail | Keep |
| Prompt failed repeatedly | OS result | Remain locked; optional cooldown | Keep |
| Record missing | read returns null | No offline access | Keep draft |
| Record expired | `expiresAt <= now` | Deny; require reconnect | Keep draft; optionally clear record |
| Record corrupt | strict parse fails | Deny | Keep; do not delete |
| Owner mismatch | owner read | Deny | Keep both |
| Draft corrupt | storage read `invalid` | Deny with safe message | Never overwrite/delete |
| Draft missing | storage `missing` | Deny; do not fabricate | — |
| Storage read error | `storage-error` | Deny; retry | Keep |
| Connectivity returns mid-unlock | NetInfo | Abort unlock; run `session.restore()` | Keep |
| Session 401 on reconnect | `/auth/me` | Delete token; clear offline auth | Keep draft (current logout policy) |
| Logout cleanup fails | LogoutResult | Surface retry; do not claim sign-out | Keep |

---

## 12. Test and acceptance plan

### 12.1 Pure unit tests

- `LocalOfflineAuthorization` state machine: every transition in §7.3, including stale-generation discard.
- Record parse/serialize: valid, unknown keys, wrong schema, empty/oversized, non-JSON.
- Expiry boundary: `now == expiresAt`, `now < expiresAt`, `now > expiresAt`.
- Triple-match: record/owner/draft user ids all combinations.
- `resolveOfflineAccess` returns `none` for corrupted owner, missing owner, mismatched workout id.
- Session boundary: assert offline authorization cannot mutate `SessionSnapshot`.

### 12.2 Integration tests (no device)

- Cold start offline + valid record → unlock → `recoverableDraftWorkout` returns the workout → projection `source: 'local'`.
- Offline mutations persist and `canAttemptServer` is false (coordinator test with `isServerAuthenticated: () => false`).
- Assert no API call is made in restricted mode (mock `api` and `WebSocket`-free).
- Reconnect → `session.restore()` success → full app; offline record ignored.
- Reconnect → 401 → unauthenticated; offline record cleared.
- Account switch: user B login clears user A's offline record and never reads A's draft.
- Logout during `authorizing` does not publish `authorized`.
- Corrupt draft/record never deletes data.

### 12.3 Real-device tests (iOS + Android)

- Face ID / Touch ID / fingerprint success.
- Cancel and failure.
- Device with no biometrics; device credential fallback (per decision).
- Enrollment change invalidates the record (verify platform behavior).
- Background → resume re-lock (per decision).
- Device reboot offline → unlock again.
- Web build: offline path denied.

### 12.4 Regression tests

- Existing online restore, login, signup, logout, Rest Timer persistence.
- Existing 625-test mobile suite, typecheck and lint stay green.
- No change to `workoutKeys.detail` cache contents from local projection.

### 12.5 Acceptance criteria

- A cold start with no connectivity never sets `session.status = 'authenticated'`.
- No API request is attempted while in restricted mode (instrument the axios client in tests).
- No pending operation is replayed in restricted mode.
- A non-owner account cannot recover the draft.
- Corrupt/missing state fails closed without deletion.
- Online behavior is byte-for-byte unchanged for existing flows.

---

## 13. Implementation phases

Each phase is small, independently reviewable and revertible. **None is authorized yet.**

### 2B.4.1 — Offline authorization module (no UI)

- **Scope:** New `offline-workout-authorization.ts` with record types, strict parse, SecureStore adapter (`requireAuthentication: true`), pure state machine, expiry and triple-match helpers. No session or UI changes.
- **Files:** new lib module + new tests; `app.json` may need Face ID usage text (approval item).
- **Dependencies:** `expo-local-authentication` (approval item) for capability checks; `expo-secure-store` already present.
- **Tests:** §12.1.
- **Acceptance:** pure module tests green; no existing file changed.
- **Risks:** platform behavior of `requireAuthentication` varies; verify early on devices.
- **Rollback:** delete new module/tests.

### 2B.4.2 — Record lifecycle on server auth

- **Scope:** After a verified `authenticated(user)` in `session.ts`/screen layer, write/refresh the record when a recoverable draft exists; clear a foreign record on account change.
- **Files:** `session.ts` or a small coordinator wrapper; tests.
- **Tests:** creation preconditions, account-change clearing, best-effort failure.
- **Acceptance:** online flows unchanged; no record without a matching owner + draft.
- **Risks:** touching `session.ts`; keep changes additive and behind a helper.
- **Rollback:** remove the helper call.

### 2B.4.3 — Restricted route + SessionGate view

- **Scope:** New `offline-recovery` gate view, dedicated `app/offline-workout.tsx`, no API queries.
- **Files:** `session.ts` (`resolveSessionGateView`), `SessionGate.tsx`, new route, `_layout.tsx`.
- **Tests:** §12.2 offline/reconnect.
- **Acceptance:** offline cold start with no record still shows the current error; with a record offers unlock; tabs unreachable.
- **Risks:** navigation regressions; cover with tests and manual QA.
- **Rollback:** remove the view kind and route.

### 2B.4.4 — Restricted workout container

- **Scope:** Reuse the existing presentation component; wire local draft read + coordinator local persistence only.
- **Files:** `app/offline-workout.tsx`, possibly a shared presentational extraction from `workout.tsx`.
- **Tests:** local persistence, no send, corrupt/missing draft.
- **Acceptance:** pixel-identical presentation for the same data; no server call.
- **Risks:** accidental query mounting; assert in tests.
- **Rollback:** revert container.

### 2B.4.5 — Logout/account cleanup

- **Scope:** Clear the offline record in the existing pre-revocation cleanup; generation-safe.
- **Files:** `profileLogout.ts`, `logout.ts` (optional action), tests.
- **Tests:** race tests, cleanup-failed path, Rest Timer regression.
- **Acceptance:** Rest Timer semantics unchanged; cleanup failures are not silent.
- **Risks:** logout is security-sensitive; require separate approval.
- **Rollback:** remove the added cleanup action.

### 2B.4.6 — Device validation and hardening

- **Scope:** Real-device matrix (§12.3), copy review, expiry tuning.
- **Acceptance:** all §12.5 criteria met.
- **Rollback:** feature flag / remove route.

**Phase 2C remains out of scope.** No replay, drain, retry, background sync or dead-letter UI is part of any 2B.4 phase.

---

## 14. Open decisions requiring explicit approval

| # | Decision | Options | Recommendation |
|---|---|---|---|
| 1 | Build offline cold-start recovery at all? | D (no) vs C (hybrid) | **C**, opt-in, only if the product needs gym-basement recovery |
| 2 | Unlock mechanism | Biometrics only vs biometrics + device credential fallback | Biometrics with **device-credential fallback** on supported devices; deny when neither |
| 3 | Expiry window | 1 h / 24 h / 7 d | **7 days**, then require reconnect |
| 4 | Re-lock on background | Never / after N minutes / immediately | **Immediately on background** (drop in-memory authorization; re-prompt on resume) |
| 5 | Enrollment mode | Auto vs user opt-in | **User opt-in** ("Keep this workout available offline") |
| 6 | Logout cleanup | Keep record vs clear record | **Clear** (requires approved logout change) |
| 7 | Draft-at-rest protection | Plaintext AsyncStorage vs encrypt | Consider encryption later; no secrets in draft today |
| 8 | `expo-local-authentication` dependency | Add vs avoid | Add (needed for capability/enrollment checks) |
| 9 | Scope of server errors | Network-only vs network+server | **Network-only**; a server 5xx is not a green light for offline |
| 10 | Where restricted UI lives | Separate route vs SessionGate mode | **Separate route** outside tabs |

If decision 1 is "no", this report should be treated as the documented rationale for Option D and no implementation follows.

---

## 15. Risks and known limitations

- **Remote revocation is unknowable offline.** If the account is disabled or the session revoked while the device is offline, the app cannot know until reconnect. Expiry and re-validation bound, but do not eliminate, this window. The UX must say so.
- **Biometrics are a local gate, not server authorization.** They do not prove the account is still valid.
- **A compromised OS defeats client-side controls.** No claim of invulnerability.
- **Draft is plaintext in AsyncStorage.** Workout contents are readable on a compromised device; the design adds no secrets to it, but encryption is a separate decision.
- **Platform variance.** `SecureStore.requireAuthentication` and biometric-enrollment invalidation must be verified on the exact iOS/Android versions supported; behavior differs.
- **Web is unsupported** for this mode and must fail closed.
- **Single draft per user** means offline recovery cannot choose among multiple workouts; that matches the current storage model.
- **No merge semantics.** While unresolved operations exist, the local snapshot wins; server changes are not merged until Phase 2C.
- **Logout change is a semantic change** and is therefore isolated as an approval item.
- **No implementation has been validated on device** in this phase; all platform claims are proposed, not measured.

---

## 16. Explicit conditions for starting Phase 2C

Phase 2C (replay / drain / retry / reconciliation) must not begin until **all** of the following hold:

1. Phase 2B.4 decisions 1–10 are approved and, if Option C is chosen, 2B.4.1–2B.4.6 are implemented and device-tested.
2. A freshly validated server session (`session.user.id`) exists at the moment of replay.
3. `session.user.id === draft.userId === offline authorization userId` (owner match).
4. Connectivity is `online` and the coordinator's `canAttemptServer` returns true.
5. The queue's blocking semantics are preserved: `ambiguous`, `server_rejected` and `confirmed_unfinalized` operations are never silently dropped, auto-retried or reordered.
6. Explicit user-visible reconciliation/decision UX is designed and approved for rejected operations.
7. No operation is replayed from a restricted offline session, ever.
8. The existing 625-test suite plus the new 2B.4 tests are green and typecheck/lint pass.

Until then, the current behavior stands: rejected/ambiguous operations block the queue, and offline access (if approved) is read/continue-only.

---

## Appendix A — Verified vs proposed

| Claim | Status |
|---|---|
| Offline cold start cannot reach the workout screen | **Verified** (`SessionGate` + `restore` + `resolveSessionGateView`) |
| Stored token is not validated offline | **Verified** (`/auth/me` failure → `error`) |
| Draft is user-scoped, validated, recoverable without server detail | **Verified** (`workout-draft-storage.ts`, `workout-draft-projection.ts`) |
| Coordinator already separates local persistence from server sends | **Verified** (`resolveOwnerForLocalPersist`, `canAttemptServer`, `canSendNow`) |
| Logout does not clear draft or owner | **Verified** (`profileLogout.ts`) |
| No biometrics/local-auth dependency or configuration exists | **Verified** (`package.json`, `app.json`, grep) |
| `SecureStore.requireAuthentication` provides OS-bound access and enrollment invalidation | **Proposed / to verify on device** |
| Expiry, re-lock, opt-in behavior | **Proposed** (approval items) |
| Restricted route reuse of the workout presentation | **Proposed** |

## Appendix B — Explicit non-goals

No implementation during Phase 2B.4; no authentication/session change; no SecureStore/AsyncStorage schema change; no logout behavior change; no SessionGate/navigation change; no biometric dependency install; no backend change; no migration; no Phase 2C replay; no commit/push.