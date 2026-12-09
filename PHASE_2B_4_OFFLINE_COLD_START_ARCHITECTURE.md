# FitPal Phase 2B.4 — Offline Cold-Start Recovery Architecture & Security Design

**Date:** December 7, 2026
**Repository:** `/Users/mainaksen/projects/fitpal`
**Branch:** `staging` (tracking `origin/staging`)
**HEAD at revision:** `7ea5f5e` (`docs: add Phase 2B.4 offline cold-start architecture`)
**Phase type:** Architecture, security analysis and implementation planning only.
**Status:** Documentation-only correction pass. No application source, test, dependency, manifest, lockfile, configuration, session, logout, navigation, coordinator or storage code was changed.

---

## Claim-status legend

Every material claim below is marked:

| Tag | Meaning |
|---|---|
| `[C]` | **Verified in current code** (file/line inspected in this repository) |
| `[D]` | **Verified against official platform documentation** (Expo SDK 58 docs fetched on 2026-12-07, and installed package typings) |
| `[P]` | **Proposed design** (not implemented, requires approval) |
| `[U]` | **Unverified; requires physical-device testing** |
| `[O]` | **Open decision** requiring explicit product/security approval |

Where platform documentation could not settle a behavior, it is marked `[U]` rather than guessed.

## Revision history

| Revision | Date | Change |
|---|---|---|
| v1 | 2026-12-07 | Initial architecture report (commit `7ea5f5e`). |
| v2 | 2026-12-07 | Correction pass. Fixed the offline-record key (fixed, not user-scoped); replaced the unverified device-credential fallback claim with verified biometric-only SecureStore behavior; documented the coordinator's owner-only local-persistence gap and added a capability-based boundary; separated product expiry from clock-tamper security; resolved the completed-workout recovery contradiction; added opt-in lifecycle, error taxonomy, race/generation rules, and protected-record deletion/ logout handling; revised the implementation sequence and Phase 2C gates. |
| v3 | 2026-12-07 | 2B.4.3 implementation notes: sanctioned opt-in provisioning workflow, live-session identity requirement, independent owner/draft reads, biometric availability, typed provisioning outcomes, deterministic replacement, single-flight/supersession, capability never issued during provisioning, Workout-screen opt-in surface, durable-revocation limitation and plan, §12.2 expiry boundary reconciled to the code (`now >= expiresAt`). |
| v4 | 2026-12-08 | 2B.4.3.2 hardening: one zero-argument production entry (`enableOfflineWorkoutAuthorization`), module-private DI workflow and dependency types, production wiring isolated in a non-caller-controlled module, module-private FIFO queue serializing protected writes and clears with in-queue staleness/identity rechecks, newest-attempt-wins ordering, typed clear failure with immediate in-memory invalidation, export-boundary and deferred-promise race tests. Documented provisioning-sequence / authorization-generation / queue-order distinction and the unchanged durable-revocation limitation. |
| v5 | 2026-12-08 | 2B.4.4 implementation notes: network-only restricted offline gate view, dedicated `app/offline-workout.tsx` route shell, zero-argument production unlock entry, in-memory capability controller with generation-based late-result rejection, immediate `inactive`/`background` re-lock, no session/token mutation, M1 stale-record caveat carried into route authorization, and the remaining coordinator/container/revocation/device gates. |
| v6 | 2026-12-08 | 2B.4.4.2 route-boundary remediation: removed the unused/ungated `offline-workout` Expo Router route and Stack registration. Offline recovery is rendered only by `SessionGate` on the exact `error(network)` session state; no independently registered Expo Router route exists. Added regression coverage for the boundary. |
| v7 | 2026-12-08 | 2B.4.5 coordinator-level local authorization enforcement: `mutate()` no longer accepts the local owner record as authorization. Server-authenticated operations keep the existing queue and send rules; the no-session path requires a live in-memory capability bound to the owner and workout, exposes only `readRestrictedDraft`, and rejects every mutation without persisting, queuing or calling the API. Added capability/expiry/invalidation/race/API-isolation tests. |
| v8 | 2026-12-08 | 2B.4.6 restricted offline container/read-only UI: `OfflineWorkoutScreen` wires the live recovery-session capability into a coordinator `getRestrictedCapability` provider (null when not unlocked), reads only through `readRestrictedDraft`, renders persisted workout snapshot read-only, and clears on lock/background/unmount/stale read. No mutation controls, no API/session/replay. |
| v9 | 2026-12-08 | 2B.4.7 durable per-user revocation: explicit logout now durably revokes offline workout authorization for the target user before remote session revocation. A per-user non-protected epoch marker (`fitpal.offline-workout-auth-epoch.v1.<encoded userId>`, schemaVersion 1, active/revoked, epoch number, UUID generation, updatedAt) is the durable authority gate; v2 protected auth records carry `authorizationEpoch` + `authorizationGeneration` and are fail-closed on missing/unreadable/invalid/revoked/mismatched markers. Legacy v1 protected records (no epoch binding) are fail-closed. Provisioning writes/advances an active marker before writing a new protected record and rolls marker back to revoked on stale/race/write failure. Logout invalidates in-memory capability, writes verified revoked marker, clears owner only when proven same-user, then attempts user-scoped protected-record deletion only when record owner can be inspected and matches target; deletion failure is non-fatal only after verified revocation. Drafts are never deleted. Physical SecureStore/biometric/device behavior remains unverified. |
| v10 | 2026-12-09 | 2B.4.7.2 global protected-key isolation and lifecycle race remediation: one in-process FIFO critical section now serializes every read/write/delete of the fixed protected key; revocation and the clear helper perform ownership inspection and conditional deletion inside that section (never a blind delete, never another user's record); unlock keeps the authenticated read outside the queue but gates issuance on a protected-key mutation version plus lifecycle barriers; provisioning uses a pending→protected-write(+read-back)→active marker protocol with verified read-backs and fail-closed rollbacks; the owner key gained its own FIFO so compare-and-clear cannot race newer owner writes; provisioning results are revalidated against lifecycle state before reporting success; epoch overflow fails closed. All serialization is in-process only — no cross-process or cross-runtime atomicity is claimed. |
| v11 | 2026-12-09 | 2B.4.7.4 failure semantics and race-test completion: ambiguous activation and late supersession now revoke this attempt's exact marker generation and tombstone only its protected record inside the global critical section, verify both boundaries, and return the distinct `cleanup-failed` outcome when neither can be proven non-authorizing; provisioning supersession is per-user (a revocation for A no longer reports B's successful attempt as `superseded` or silently supersedes it); post-revocation owner mismatch is non-fatal because durable revocation is already verified; lock-order documentation corrected (per-user lifecycle queue → protected-key queue, sequential under lifecycle, never nested); adapter-level cross-user/logout, unlock-final-gate FIFO and unlock-vs-unlock supersession tests added. No multi-key atomicity is claimed. |
---

## 0. Preflight

```
repository root : /Users/mainaksen/projects/fitpal
branch          : staging (tracking origin/staging)
HEAD            : 7ea5f5e  docs: add Phase 2B.4 offline cold-start architecture
staged          : (none)
unstaged        :
  M apps/mobile/app/(tabs)/workout.tsx
  M apps/mobile/src/lib/workout-draft-projection.test.ts
  M apps/mobile/src/lib/workout-draft-projection.ts
untracked       : (none)
```

- The three unstaged files are the pre-existing Phase 2B.3.2.1 work; they are preserved unchanged. `[C]`
- The architecture report is tracked and was committed in `7ea5f5e`. `[C]`
- No reset, clean, stash, discard, overwrite, stage, commit, push, merge, rebase or deploy was run.

### 0.1 Files inspected in this pass

| Area | File |
|---|---|
| Session | `apps/mobile/src/lib/session.ts` |
| Session gate | `apps/mobile/src/components/SessionGate.tsx` |
| Owner | `apps/mobile/src/lib/workout-draft-owner.ts` |
| Draft storage | `apps/mobile/src/lib/workout-draft-storage.ts` |
| Projection / recovery | `apps/mobile/src/lib/workout-draft-projection.ts` |
| Coordinator + tests | `apps/mobile/src/lib/workout-mutation-coordinator.ts`, `.test.ts` |
| HTTP / key | `apps/mobile/src/lib/api.ts`, `apps/mobile/src/lib/signup-storage.ts` |
| Logout | `apps/mobile/src/lib/logout.ts`, `apps/mobile/src/lib/profileLogout.ts` |
| UI | `apps/mobile/app/(tabs)/workout.tsx` |
| Platform | `apps/mobile/package.json`, `apps/mobile/app.json`, `apps/mobile/node_modules/expo-secure-store/build/SecureStore.d.ts` |

### 0.2 Diagnostics executed

- Read-only source inspection and line mapping.
- Installed package inspection: `expo-secure-store 58.0.2`; `expo-local-authentication` **absent**.
- Official Expo SDK 58 documentation fetched for `SecureStore` and `LocalAuthentication`.
- No application tests were run because no code changed. No dependency was installed.

---

## 1. Executive summary

The app cannot recover an already-started workout after a cold start without connectivity. The blocker is the session gate, not the draft layer: `SessionGate` calls `session.restore()`, an offline `/auth/me` produces `error(network)`, and the gate renders a full-screen connection error before any route mounts. `[C]`

This revision recommends a **restricted, opt-in, opt-out-able, device-bound offline workout authorization**:

1. After a server-validated session with a matching owner and a recoverable draft, write a small record into `expo-secure-store` with `requireAuthentication: true`.
2. Use a **single fixed key** `fitpal.offline-workout-auth.v1` — a user-scoped key cannot be constructed during an offline cold start because `session.user.id` is unavailable.
3. The record contains `{ schemaVersion, userId, workoutId, issuedAt, expiresAt }`; the `userId` is untrusted until owner/draft validation succeeds.
4. On an offline cold start, the protected read itself is the unlock operation (OS biometric prompt). Do **not** treat a separate `LocalAuthentication.authenticateAsync()` success as authorization for the SecureStore read.
5. Unlock produces an independent `LocalOfflineAuthorization` capability, never `session.status = 'authenticated'`, never `session.user`, never an API path.
6. The capability is validated **inside the mutation coordinator**, not only in the UI, because the coordinator currently allows local persistence with only the owner record when the server session is unauthenticated. That is a real boundary gap for this feature. `[C]`
7. Only the authorized `userId`/`workoutId` draft is exposed, in a dedicated restricted route. `in_progress` drafts may continue locally; `completed` drafts with unresolved operations are read-only; `completed` drafts with no operations are not recovered.
8. On reconnect, normal `/auth/me` authentication is required before the full app or any replay.

### 1.1 Critical corrections established by this pass

| # | Correction | Status |
|---|---|---|
| 1 | Offline record key must be **fixed**, not user-scoped. | `[P]` design fix, derived from `[C]` cold-start identity unavailability |
| 2 | `requireAuthentication: true` maps to iOS `biometryCurrentSet` (biometric-only) and Android `setUserAuthenticationRequired(true)`; **device-credential fallback is not provided by this API**. | `[D]` |
| 3 | A separate `LocalAuthentication.authenticateAsync()` success does **not** authorize a protected SecureStore read; the protected read prompts on its own. | `[D]` |
| 4 | The coordinator's `resolveOwnerForLocalPersist()` allows owner-only local mutation when `isServerAuthenticated()` is false; the test suite asserts this. | `[C]` — closed at coordinator level in 2B.4.5 |
| 5 | Seven-day expiry is a **product policy**, not a security guarantee; a local wall clock is mutable. | `[P]` + `[U]` |
| 6 | Completed-with-unresolved-operations must be recoverable **read-only**, not as a mutable active workout; the authority table in v1 contradicted `recoverableDraftWorkout()`. | `[C]` inconsistency, `[P]` policy |
| 7 | Deleting a `requireAuthentication` item may require authentication (notably Android "all operations"); logout cannot assume silent deletion. | `[D]` + `[U]` |
| 8 | `expo-local-authentication` is **not required** for the core mechanism; `SecureStore.canUseBiometricAuthentication()` exists. It is only needed for finer UX distinctions. | `[D]` |

---

## 2. Current architecture and verified code references

### 2.1 Session lifecycle (`session.ts`)

`SessionSnapshot` is `{ status, user, errorReason? }` with `SessionStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error'` (`session.ts:18-25`). `[C]`

- Token in SecureStore under `auth_token` (`session.ts:46-50`; `signup-storage.ts:4`). `[C]`
- `validateSessionToken(token)` calls `GET /auth/me` and classifies: `{user:null}` → `no-session`; 401 → `unauthorized`; **no HTTP status** → `network`; everything else (including 403 and 5xx) → `server` (`session.ts:68-77`). `[C]`
- `restore()` reads the token, publishes `loading`, validates, then:
  - `authenticated` → records the draft owner and publishes `authenticated(user)` (`session.ts:379-384`);
  - `network` → publishes `failed('network')` (`session.ts:388`);
  - `server` → `failed('server')`;
  - `no-session` / 401 → `invalidate(stored)`, deleting the token. `[C]`
- `restore()` assigns `token = stored` **before** validation, so on a network failure `session.currentToken()` can still return the stored token even though the session is `error`. `api.ts:24-26` attaches that token to requests. Therefore no offline path may mount an API-backed query. `[C]`
- `resolveSessionGateView` maps `error → blocking-error`; there is no offline view (`session.ts:456-470`). `[C]`

### 2.2 Session gate and routing

- `SessionGate` calls `session.restore()` on mount (`SessionGate.tsx:40-43`). `[C]`
- On `unauthenticated` it clears the React Query cache (`SessionGate.tsx:46-49`). `[C]`
- `blocking-error` renders only the connection error card (`SessionGate.tsx:58-105`). `[C]`
- `app/_layout.tsx` wraps the whole `Stack` in `SessionGate`; `app/index.tsx` redirects on `status === 'authenticated'` only. `[C]`

### 2.3 Local draft ownership (`workout-draft-owner.ts`)

- Key `fitpal.workout-draft-owner.v1`, strict `{ userId }` shape (`:1`, `:13-31`). `[C]`
- `recordLocalWorkoutDraftOwner(userId)` called only after a server-resolved identity (`session.ts:163`, `:227`, `:383`). `[C]`
- `resolveLocalDraftAccess(serverUserId)` requires a non-empty server user id, an owner record, and equality; otherwise `no-owner` / `owner-mismatch` (fail closed) (`:112-132`). `[C]`
- `readLocalDraftOwnerForOfflineScope()` returns the owner id for storage scoping only and is documented as never authentication (`:128-139`). `[C]`
- `clearLocalWorkoutDraftOwner()` exists but is **not called by logout**. `[C]`

### 2.4 Draft storage (`workout-draft-storage.ts`)

- Schema v1; prefix `fitpal.workout-draft.v1`; key `` `${prefix}.${encodeURIComponent(userId)}` `` (`:3-4`, `:290-295`). `[C]`
- Document `{ schemaVersion, userId, revision, savedAt, workoutSnapshot, pendingOperations }` (`:77-90`). `[C]`
- Status validation accepts `in_progress` and `completed` (`:217`). `[C]`
- Operation states `pending | ambiguous | server_rejected | confirmed_unfinalized` (`:16-27`). `[C]`
- Validation enforces schema version, positive revision, `userId === expectedUserId`, snapshot/operation shape (`:312+`). `[C]`
- Storage is AsyncStorage-like and **unencrypted**; no secrets allowed (`:5-13`, `:75`). `[C]`

### 2.5 Projection and recovery (`workout-draft-projection.ts`)

- User-scoped query keys; a single `draft` key needs no workout id (`:10-18`). `[C]`
- `loadWorkoutDraftForProjection` requires `resolveLocalDraftAccess(userId) === allowed` (`:33-52`). `[C]`
- `recoverableDraftWorkout(draft)` returns `in_progress` snapshots, **and any `completed` snapshot while `pendingOperations.length > 0`** (`:54-60`). `[C]`
- `draftForWorkout` scopes by snapshot id or operation workout id (`:62-72`). `[C]`
- `projectWorkoutDetail` returns `source: 'local'` while unresolved operations exist or when there is no server detail (`:80-115`). `[C]`

### 2.6 Mutation coordinator and the verified authority gap

- `resolveOwnerForLocalPersist()` (`:278-295`): if server-authenticated, requires a matching owner; **if not server-authenticated, it accepts `readLocalDraftOwnerForOfflineScope()` as local scope.** `[C]` *Superseded in 2B.4.5 by `resolveAuthenticatedOwner()`: the owner-only local-persist branch is gone.*
- `canAttemptServer(userId)` (`:297-304`) requires `isServerAuthenticated()`, `getServerUserId() === userId`, and an `allowed` owner match. `[C]`
- `canSendNow` also requires `connectivity === 'online'` (`:398-403`). `[C]`
- `createDefaultWorkoutMutationCoordinator` derives auth from `status === 'authenticated' && !!user?.id` (`:643-680`). `[C]`
- `hasBlockingOps` treats any recorded operation as blocking a direct send (`:239-242`). `[C]`
- **The test suite asserted the gap:** *"local owner can persist offline but cannot authorize server send"* (`workout-mutation-coordinator.test.ts:251-267`), and *"missing owner rejects safely"* (`:268-280`). `[C]` *The first test is now *"local owner alone cannot persist a mutation without restricted authorization"* and asserts rejection plus an untouched draft.*

**Conclusion (Finding 3):** If the restricted cold-start UI calls the coordinator while `isServerAuthenticated()` is false, the owner record alone is sufficient to persist draft mutations. Today the coordinator is unreachable offline because the screen is gated, so this is latent, not exploitable. Exposing the restricted screen without a coordinator-bound authorization check would turn it into a real vulnerability. `[C]` **Closed at coordinator level in 2B.4.5:** without a server session the coordinator now requires a live in-memory capability for the resolved owner and workout, permits only the restricted read, and rejects every mutation before any write, queue insertion or API call.

### 2.7 Logout (`logout.ts`, `profileLogout.ts`)

- Cleanup runs before server revocation; cleanup failure leaves the session intact (`logout.ts:78-95`). `[C]`
- The only registered cleanup is Rest Timer cleanup (`profileLogout.ts:13-30`). Logout does not delete the draft or owner. `[C]`
- `SessionGate` clears the query cache on `unauthenticated`. `[C]`

### 2.8 Platform and installed packages

| Item | Value | Status |
|---|---|---|
| Expo | `^58.0.22` | `[C]` |
| React Native | `0.88.1` | `[C]` |
| `expo-secure-store` | `58.0.2` (docs recommend `~58.0.3`) | `[C]` |
| `expo-local-authentication` | **not installed** | `[C]` |
| `app.json` SecureStore plugin | `"expo-secure-store"` with no `faceIDPermission` | `[C]` |
| Biometric usage in source | none | `[C]` |
| SecureStore on web | unavailable | `[D]` |
| Expo Go + `requireAuthentication` | unsupported when biometrics available (missing `NSFaceIDUsageDescription`) | `[D]` |
| Real device required for testing | yes; simulators do not enforce biometric retrieval | `[D]` |

---

## 3. Root cause of the offline cold-start limitation

1. Cold start → `SessionGate` → `session.restore()`. `[C]`
2. `/auth/me` with no network → `{ kind: 'network' }`. `[C]`
3. `restore()` publishes `error(network)`. `[C]`
4. `resolveSessionGateView` → `blocking-error`; only the error card renders. `[C]`
5. Even if the route mounted, the draft query is enabled only for `status === 'authenticated'` with `session.user.id` (`workout.tsx:79-108`), and the loader requires `resolveLocalDraftAccess(serverUserId) === allowed`. `[C]`

The data is present and valid; the app lacks an **authorization state independent of `SessionSnapshot`**, and the coordinator lacks a boundary that distinguishes "owner-scoped local write" from "authorized offline continuation". `[C]`

---

## 4. Security boundary definitions

### 4.1 Four concepts

| Concept | Definition | Where it lives | Authorizes |
|---|---|---|---|
| **A. Server authentication** | Server validated the session and returned an authoritative user identity. | In-memory `SessionSnapshot.user.id` after `/auth/me` or server-validated login. | Authenticated API requests; replay. |
| **B. Local draft ownership** | A previously recorded user id tied to a local draft. | SecureStore `fitpal.workout-draft-owner.v1` + draft key namespace. | Storage scoping / comparison only. Never authentication. |
| **C. Offline local authorization** | A separately established capability permitting access to one previously authorized local workout while the server is unreachable. | OS-authenticated SecureStore record + in-memory `LocalOfflineAuthorization` capability. | Reading/projecting one draft; persisting local mutations for an `in_progress` draft. Nothing else. |
| **D. Server authorization** | Server independently validates each request. | Server. | All server reads/writes. |

### 4.2 Allowed and forbidden transitions

```
A ──validated /auth/me or server login──► A
A ──401 / {user:null}───────────────────► unauthenticated (token deleted)
A ──network failure─────────────────────► error(network)

B ──recorded after A────────────────────► B
B ──mismatch / corrupt──────────────────► fail closed, never delete

C ──created only while A valid AND B matches AND recoverable draft exists AND opted in──► C (locked record)
C ──OS-protected read succeeds AND triple match AND not expired──► C (authorized capability)
C ──prompt cancel/fail / expiry / background / logout / online──► C absent/invalid

Forbidden:
C ──► A                      (never set status=authenticated or fabricate user)
C ──► D                      (never authorize API or replay)
stored token ──► A           (without server validation)
B alone ──► C or D           (owner record is not authorization)
B alone ──► local mutation   (this is the coordinator gap; must be closed)
```

### 4.3 Authority table (revised)

| Operation | Required authority |
|---|---|
| Display restricted local workout | Valid `LocalOfflineAuthorization` capability + record/owner/draft user-id triple match + matching workout id + recoverable draft (`in_progress`, or `completed` with unresolved ops **read-only**) |
| Persist a local workout mutation | Same, **plus** draft is `in_progress` |
| Fetch server workout | `A` only |
| Submit mutation to API | `A` + matching owner + connectivity online |
| Replay pending operation | `A` + owner match + explicit Phase 2C approval |
| Complete workout server-side | `D`; never `C` |
| Logout / clear offline authorization | Existing logout flow + approved protected-record/owner cleanup |

---

## 5. Strategy comparison (platform-corrected)

### 5.1 Verified platform facts

- `SecureStore.requireAuthentication` on **iOS** maps to Keychain access control `biometryCurrentSet`, i.e. **biometric-only**, and is invalidated when biometrics change. `[D]`
- On **Android** it maps to `KeyGenParameterSpec.setUserAuthenticationRequired(true)` (API 23), and *"user authentication is required for all operations."* `[D]`
- On iOS the prompt occurs when **reading or updating an existing value** (not on first create); on Android authentication is required for all operations. `[D]`
- `SecureStore.canUseBiometricAuthentication()` returns true only if the device supports biometrics and the enrolled method is sufficiently secure. `[D]`
- `getItemAsync` returns `null` for a missing or **invalidated** key, and **rejects** for prompt failures (cancel, no enrollment, hardware unavailable, lockout, timeout). Prompt rejection is an auth outcome, not corruption. `[D]`
- `deleteItemAsync` accepts the same options. Android's "all operations" wording implies deletion may require authentication; iOS deletion behavior is not documented. `[D]` + `[U]`
- **No device-credential fallback** is exposed for the protected read: iOS `biometryCurrentSet` excludes passcode; Android behavior depends on the key's user-authentication parameters and is not documented as credential-inclusive by Expo. `[D]` + `[U]`
- `LocalAuthentication.authenticateAsync()` has `disableDeviceFallback` defaulting to `false`, so it **can** fall back to device passcode; but it is a **separate** authentication and does **not** unlock a `requireAuthentication` SecureStore item. `[D]`

### 5.2 Options

| Option | Security | UX | Complexity | Platform | Verdict |
|---|---|---|---|---|---|
| A — explicit `LocalAuthentication` gate over a plain SecureStore record | Medium; record extractable if not auth-bound | Prompt | Low | iOS/Android | Insufficient alone |
| B — device-bound record without `requireAuthentication` | Medium-low; silent read on stolen unlocked device | Seamless | Low | iOS/Android | Insufficient alone |
| **C — `requireAuthentication: true` record; protected read is the unlock** | **High within platform limits**; biometric-only | One biometric prompt | Medium | iOS/Android; web denied | **Recommended** |
| C′ — C plus a custom native `userPresence`/`DEVICE_CREDENTIAL` key | Higher UX coverage | Prompt with passcode fallback | High (custom native module) | iOS/Android | Out of scope |
| D — no offline access | Highest | No recovery | Zero | All | Safe fallback |

### 5.3 Recommendation change

v1 recommended biometrics **with device-credential fallback**. That is not achievable with the installed `expo-secure-store` API, whose iOS mapping is `biometryCurrentSet`. `[D]` The revised recommendation is:

- **Biometric-only protected record.** If `SecureStore.canUseBiometricAuthentication()` is false, offline recovery is unavailable and the app fails closed. `[P]`
- Device-credential fallback is an **open decision**: either accept biometric-only, add a custom native module (`[O]`, high cost), or adopt a weaker non-auth-bound record gated by `LocalAuthentication` (`[O]`, not recommended). `[O]`
- `expo-local-authentication` is **not required** for the core design. It may be added later only to distinguish "no hardware" vs "not enrolled" for better copy. `[P]`

---

## 6. Recommended architecture

### 6.1 Fixed record key (Finding 1)

**Decision:** use a single fixed key:

```
fitpal.offline-workout-auth.v1
```

Why the v1 user-scoped key was wrong: during an offline cold start `session.user.id` is unavailable, so the app cannot compute `fitpal.offline-workout-auth.v1.<encoded userId>` before reading. `[C]` A fixed key is required, and the record must carry its own `userId` and `workoutId`. `[P]`

The fixed key is consistent with the existing **one draft per user** and the screen's **one active workout** model. `[C]`

### 6.2 Record shape

```json
{
  "schemaVersion": 1,
  "userId": "<server-resolved user id>",
  "workoutId": "<started workout id>",
  "issuedAt": 1765000000000,
  "expiresAt": 1765604800000
}
```

- Stored with `requireAuthentication: true`, `authenticationPrompt: "Unlock your saved workout"`, and **no** `keychainService`. `[P]`
- No token, secret, credential or draft payload. `[P]`
- `userId` is **untrusted** until the triple match succeeds. `[P]`

### 6.3 Provisioning rules

Implemented in 2B.4.3 and hardened in 2B.4.3.2. The one production entry is `enableOfflineWorkoutAuthorization()` in `offline-workout-authorization-storage.ts`. It accepts **no arguments** and binds the real `session`, Expo SecureStore, `createWorkoutDraftStorage()`, `SecureStore.canUseBiometricAuthentication()` and `Date.now` itself through a module-private wiring module. The dependency-injected workflow (`runProvisioningWorkflow`), its dependency types and the raw `writeProtectedAuthorizationRecord` are module-private; the raw writer has exactly one production caller. This is an application-level consent boundary, not a same-runtime security boundary: TypeScript privacy does not stop code already running in the same JS runtime from importing internals. `[P]`

Write/refresh the record only when all hold. `[P]`

1. Consent is the deliberate confirmation that invokes the zero-argument entry (§9.2). The workflow accepts no `optedIn` flag and no caller-supplied session, owner, draft, record, store, clock or biometric values, so it cannot be driven by a persisted setting or an automatic lifecycle event in this phase.
2. `session.getSnapshot()` reports `status === 'authenticated'` **and** a non-empty `user.id`. `loading`, `unauthenticated`, `error`, network-failed resolution, and `authenticated` with `user: null` all deny. Token presence, JWT payloads, the local owner id and caller input are never identity sources. `[C]` for the snapshot shape.
3. `SecureStore.canUseBiometricAuthentication()` returns `true`; a throw is a distinct `biometric-check-failed` outcome. The probe is bound to the real platform module inside the entry; callers cannot supply a boolean or a probe.
4. The owner is re-read independently via `WORKOUT_DRAFT_OWNER_KEY` and parsed with `parseLocalWorkoutDraftOwner`; it must equal the live session user id. Caller-supplied owner values are never authoritative.
5. The draft is re-read independently via `WorkoutDraftStorageController.read(session.user.id)`; a `user-mismatch` read denies, and corrupt/missing drafts are never overwritten.
6. Pure eligibility and record construction run through `checkOfflineWorkoutProvisioningEligibility` / `createOfflineWorkoutAuthorizationRecord`: a recoverable single workout, `in_progress`, **or** `completed` with unresolved operations (provisioned so it can be inspected offline; remains read-only). Ambiguous multi-workout drafts and completed-finalized drafts deny. `[P]`
7. The entry claims a provisioning attempt synchronously, then resolves global attempt order per user and rechecks staleness (attempt order, global epoch, live session user, revocation barrier, per-user invalidation) before persistence and again after the protected write, **inside** the serialized mutation. A session change, a newer attempt for the same user, or an invalidation makes the attempt `superseded` and it never reports success.
8. Exactly one protected write to the fixed key with the existing schema and TTL per successful attempt. An existing record is replaced deterministically by the same single write; no read-modify-write and no expiry extension. A failed or rejected write never reports success and never deletes the prior record. `[P]`
9. No capability is minted or returned. Capability issuance remains exclusive to `unlockOfflineWorkoutAuthorization`. `[P]`
10. Protected writes and clears share one module-private FIFO queue. If attempt A is already writing when attempt B starts, B queues behind A and becomes the final stored record; A returns `superseded`, never success. If B fails before writing, A still returns `superseded` and no later write is revived. An attempt that reaches the queue after a newer attempt succeeded skips its write. **M1 caveat:** if B fails *after* A's native write has already landed, A's record remains persisted even though both the newer result and A's own result are failures. A failed or `superseded` provisioning result must never be read as "no record exists" (see §9.4).
11. `clearOfflineWorkoutAuthorizationRecord` invalidates in memory synchronously, then queues its protected delete behind any in-flight write. A provisioning attempt started after the clear queues behind that delete, so the clear cannot delete the newer record. A delete failure is a typed failure and is never reported as durable success.

Three orders are distinct and must not be conflated:

- **Provisioning attempt sequence** — claimed synchronously at entry, then resolved **per user** inside the workflow: only a newer attempt for the same user supersedes an older attempt. A revocation or clear for user A increments only A's provisioning invalidation, so A's activity cannot supersede B's attempt or misreport B's success. A global lifecycle invalidation (lock/account switch) still supersedes every in-flight attempt via the shared epoch.
- **Authorization generation** — bumped only by `invalidateOfflineWorkoutAuthorization` (and, later, lifecycle revocation); decides whether a minted capability is still valid. Provisioning does not bump it, so re-provisioning does not by itself revoke a capability from an unrelated successful unlock.
- **Protected mutation queue order** — FIFO order of actual native writes/deletes. It guarantees the last successful write reflects the newest attempt that reached the queue, and that clears and later provisioning runs are ordered around in-flight writes.

If any check fails: do not write, do not delete existing data. Outcomes are typed (`OfflineWorkoutProvisioningFailure`), not thrown, except where the caller itself throws (a probe that throws is caught and mapped). `[P]`

### 6.4 Unlock rules

On `error(network)` cold start only:

1. `SecureStore.getItemAsync(FIXED_KEY, { requireAuthentication: true, authenticationPrompt })`. **This call is the unlock.** `[P]` + `[D]`
2. `null` ⇒ missing/invalidated ⇒ no access (fail closed, keep data). `[D]`
3. Rejection ⇒ auth outcome (cancel/fail/unavailable/lockout) ⇒ stay locked; do not treat as corruption. `[D]`
4. Strict-parse the record; reject unknown keys, bad schema, non-finite/implausible timestamps. `[P]`
5. Require `record.userId === owner.userId === draft.userId`. `[P]`
6. Require `record.workoutId === draft.workoutSnapshot.workout.id` (or a pending-op workout id when there is no snapshot). `[P]`
7. Require `Date.now() >= record.issuedAt` and `Date.now() < record.expiresAt` (expiry is exclusive: `now >= expiresAt` is expired). `[P]`
8. Issue the in-memory capability only after all checks pass. `[P]`

### 6.5 Do not use a separate `LocalAuthentication` result

A successful `LocalAuthentication.authenticateAsync()` must **not** be treated as authorization for a protected SecureStore read. SecureStore triggers its own OS authentication; with `biometryCurrentSet` it is biometric-only and independent. `[D]` The protected read is authoritative. `[P]`

### 6.6 The authorization capability (Finding 3)

The design must be enforced at the **mutation boundary**, not by a UI flag. Proposed narrowly scoped capability:

```ts
// Proposed; not implemented in this phase.
type OfflineWorkoutAuthorization = Readonly<{
  schemaVersion: 1;
  userId: string;
  workoutId: string;
  issuedAt: number;
  expiresAt: number;
  generation: number;
}>;

// Module-private issuance. A plain object literal with the same fields is NOT valid.
const issuedAuthorizations = new WeakSet<object>();
let authorizationGeneration = 0;

function issueOfflineWorkoutAuthorization(input): OfflineWorkoutAuthorization {
  const auth = Object.freeze({ ...input, generation: authorizationGeneration });
  issuedAuthorizations.add(auth);
  return auth;
}

function isIssuedOfflineWorkoutAuthorization(value: unknown): value is OfflineWorkoutAuthorization {
  return typeof value === 'object' && value !== null && issuedAuthorizations.has(value);
}

function isValidOfflineWorkoutAuthorization(value: unknown, now: number): boolean {
  if (!isIssuedOfflineWorkoutAuthorization(value)) return false;
  return value.generation === authorizationGeneration && now >= value.issuedAt && now <= value.expiresAt;
}

function invalidateOfflineWorkoutAuthorization(): void {
  authorizationGeneration += 1;
}
```

Coordinator enforcement (proposed deps change):

```ts
type WorkoutMutationCoordinatorDeps = {
  // ...existing...
  getOfflineAuthorization: () => OfflineWorkoutAuthorization | null;
  isValidOfflineAuthorization: (value: unknown, now: number) => boolean;
};
```

`resolveOwnerForLocalPersist()` becomes:

- **Server-authenticated:** unchanged (server user + owner match). `[C]`
- **Not server-authenticated:** require an issued, non-expired capability; require
  `auth.userId === owner.userId`, `auth.userId === input.workoutId's draft.userId`,
  `auth.workoutId === input.workoutId`. Otherwise reject with `not-authorized` and write nothing. `[P]`
- The coordinator also rejects when the draft snapshot status is `completed`. `[P]`

Why a WeakSet: it prevents a caller (or a future refactor) from fabricating `{ userId, workoutId }` and bypassing the check. It is not a cryptographic boundary against arbitrary code in the same JS runtime, but it makes the boundary explicit and testable, which is the requirement. `[P]`

### 6.7 Offline draft loader

Do not relax `resolveLocalDraftAccess` for the online path. Add a separate loader:

```ts
loadWorkoutDraftForOfflineProjection({
  authorization, // capability
  storage,
  ownerStore,
}) // validates capability + triple match; never reads via session.user.id
```

`[P]`

### 6.8 What offline authorization may not do

Never set `session.status`, never populate `session.user`, never mount `workoutsQuery`/`detailQuery`, never call `api`, never replay, never access other tabs, never create a workout. `[P]`

---

## 7. State model and transitions

### 7.1 Independent state machines (unchanged shape, generation added)

```
ServerSessionState: loading | authenticated(user) | authenticatedUnresolved(reason)
                  | unauthenticated | error(network|server|storage-read|cleanup)

ConnectivityState: online | offline | unknown

LocalOwnerState: unknown | present(userId) | missing | unreadable

OfflineAuthState: absent | locked(record) | authorizing
                | authorized(capability, generation)
                | failed(denied|cancelled|unavailable|expired|corrupt|mismatch)

OfflineAccessState (derived): none | ready(draft, readOnly) | corruptDraft | noDraft
```

`authorizationGeneration` increments on: background, logout, account switch, any `session.restore()` start, connectivity becoming `online`, and explicit opt-out. Any async unlock result carrying an older generation is discarded and can never publish `authorized`. `[P]`

### 7.2 Transition diagram

```
launch
  |
  v
ServerSessionState
  |-- /auth/me ok -------------> authenticated(user) --> full app; API enabled; replay gated
  |
  |-- /auth/me network fail ---> error(network)
                                   |
                                   v
                          read fixed protected record
                           /                    \
                     null/invalid            success (biometric)
                        |                        |
                        v                        v
                   no offline access      strict parse + triple match
                                                 /        \
                                             mismatch     match
                                                |           |
                                                v           v
                                          fail closed   authorized(capability)
                                          (keep data)        |
                                                             v
                                              draft in_progress? -> ready(readOnly=false)
                                              completed + ops?  -> ready(readOnly=true)
                                              completed no ops? -> noDraft (do not recover)

reconnect
  |
  v
session.restore()/retry()
  |-- ok(user)  -> if auth.userId !== user.id: invalidate/clear; full app
  |-- 401       -> unauthenticated; clear offline auth; token deleted
  |-- network   -> remain error (no offline re-entry from authorized state without re-lock)
```

### 7.3 Transition table

| Trigger | From | To | Notes |
|---|---|---|---|
| Online `/auth/me` success | loading | authenticated | Unchanged `[C]` |
| Offline network fail | loading | error(network) | Unchanged `[C]` |
| Offline + record absent/invalidated | error | no access | `null` from SecureStore `[D]` |
| Offline + record present | error | locked | Requires biometric read `[P]` |
| Prompt success + triple match | locked | authorized | Issue capability `[P]` |
| Prompt cancel/fail/unavailable | locked | failed | No state change; keep data `[P]` |
| Record expired / clock invalid | locked | failed | Require reconnect `[P]` |
| Owner mismatch | locked | failed(mismatch) | Fail closed `[P]` |
| Background | authorized | locked | Invalidate generation `[P]` |
| Logout | any | unauthenticated | Invalidate + clear `[P]` |
| Account switch | authenticated(A) | authenticated(B) | Invalidate A; overwrite record `[P]` |
| Connectivity online | error/authorized | restore/session | Full app only after `/auth/me` `[P]` |
| 401 on restore | any | unauthenticated | Clear offline auth `[P]` |
| 5xx on restore | any | error(server) | Do **not** offer offline by default `[O]` |

---

## 8. Restricted offline UX (Finding 5 resolved)

### 8.1 Completed-workout recovery policy

v1's authority table said "recoverable `in_progress` draft", but `recoverableDraftWorkout()` returns a `completed` workout whenever any operation remains (`:54-60`). `[C]` That is a real inconsistency. Resolved policy:

| Draft state | Offline recovery | Local mutations |
|---|---|---|
| `in_progress` | Recover | Allowed via capability |
| `completed` with unresolved operations | Recover **read-only** for inspection | **Forbidden** |
| `completed` with no unresolved operations | Do not recover as active | Forbidden |
| Invalid / corrupt | Fail closed; preserve | Forbidden |

**Unresolved operations, defined precisely:** any entry in `pendingOperations`. Confirmed operations are removed from the array, so a non-empty array means unresolved. States: `pending` (awaiting execution), `ambiguous` (may have applied), `server_rejected` (definitively rejected), `confirmed_unfinalized` (server accepted, local finalize incomplete). All four block and all four must be preserved in order. `[C]` + `[P]`

Compatibility: the document schema already permits `completed` (`storage:217`) and the projection already renders a completed local snapshot while operations exist. `[C]` The implementation must add a mutability check (`status === 'in_progress'`) on top of `recoverableDraftWorkout`, because the current helper answers "displayable?", not "mutable?". `[P]`

Do not drop or reorder operations. `[C]` documents preserve order and `hasBlockingOps` blocks direct sends.

### 8.2 Route and gate

Implemented in 2B.4.4 (route shell and authorization lifecycle only; no container or mutation controls).

- No independently registered Expo Router route exists for offline recovery (2B.4.4.2 removed the unused `offline-workout` route/Stack registration). `SessionGate` renders `OfflineWorkoutScreen` directly, only for the exact `status === 'error' && errorReason === 'network'` state; no tabs, API queries, mutation controls or draft body are mounted. `[P]`
- Gate view: `SessionGate` renders the restricted offline screen in place of the blocking card only for `status === 'error' && errorReason === 'network'` (`canEnterOfflineRecovery`). `error(server)` (including non-network HTTP failures mapped to server), `storage-read`, `cleanup`, `loading`, `unauthenticated` and token-only `authenticated(user: null)` never offer offline entry. The normal navigator is not mounted while this view is shown, so tabs remain unreachable. `[P]`
- Entry call graph: `SessionGate` → `OfflineWorkoutScreen` → `createOfflineRecoverySession` → `unlockOfflineWorkoutAuthorizationFromStorage()` (zero-argument production wiring) → `unlockOfflineWorkoutAuthorization()` (sole capability issuer) → protected read + parse + owner draft + triple binding → capability. The screen and controller never import the server session module, never read or write the auth token, and never touch AsyncStorage. `[P]`
- Capability lifecycle: held only in the screen's in-memory controller. `unlockOfflineWorkoutAuthorization()` reads the protected record and issues the capability; the controller validates it against `Date.now()`, `record.userId` and `workoutId` before publishing `unlocked`. The capability is never persisted, serialized, put in route/query/navigation state or logged. `[P]`
- Background/inactive: one `AppState` subscription. `inactive` and `background` lock immediately with no grace period and invalidate the adapter generation; resume shows the locked screen and never auto-unlocks. Unmount also locks. A lock while the OS prompt is pending makes the late result fail closed, so it cannot reopen the route. `[P]`
- Exit / "Try Again": retry re-runs `session.restore()`; success rebuilds the normal tree, and an unauthenticated result follows the existing login redirect. `[P]`
- Errors are generic; no ids, keys, token fragments or payloads. `[P]`

Separation of concerns:

- The server session remains the only source of authenticated API identity. Offline unlock never calls `session.establish()`, never writes or deletes `AUTH_TOKEN_KEY`, does not change `SessionSnapshot`, and does not treat token presence or the local owner as authentication.
- Offline authorization is a local, biometric-gated path to one previously provisioned draft. It grants a capability only; it is not a server session and cannot authorize API calls.
- Route isolation and TypeScript privacy are application-level boundaries, not defenses against arbitrary same-runtime code. `[P]`

### 8.3 Scenario matrix (revised)

| Scenario | Behavior |
|---|---|
| Cold start online | Existing tabs, unchanged `[C]` |
| Offline + record exists | Offer "Unlock saved workout" `[P]` |
| Offline + no record | No protected data `[P]` |
| Unlock + `in_progress` draft | Recover, allow local continuation `[P]` |
| Unlock + `completed` + unresolved ops | Recover read-only `[P]` |
| Unlock + `completed` + no ops | Do not recover `[P]` |
| Unlock + corrupt draft | Safe error, preserve `[P]` |
| Unlock + no draft | Do not fabricate `[P]` |
| Prompt fail/cancel | Stay outside `[P]` |
| No biometric hardware/enrollment | Deny (biometric-only policy) `[P]` + `[O]` |
| Different account online | Invalidate/overwrite foreign record `[P]` |
| Connectivity returns | `/auth/me` before full app `[P]` |
| 401 / 403 | Not offline; normal auth failure `[P]` |
| Logout | Invalidate + cleanup per §9.3 `[P]` |
| Background | Re-lock `[P]` + `[O]` |
| Web | Deny `[D]` |

---

## 9. Account isolation, opt-in lifecycle, logout

### 9.1 Fixed-key account-switch and stale-record handling

- One active record at a time. On successful server auth as user B, overwrite the fixed key with B's record (or delete then write). `[P]`
- No need to read the old record to know its `userId`: overwrite is sufficient. If overwrite fails, old record remains, but the owner record is now B, so the triple match fails and A's record is unusable. `[P]`
- Note: iOS overwriting an existing protected item may prompt; Android prompts on all operations. Provisioning is expected during active authenticated use, so a prompt is acceptable but must be designed for. `[D]`
- Stale-record attack: even if an old record survives, it cannot pass `record.userId === owner.userId === draft.userId` unless the attacker can also read the protected record (biometric) and alter the owner/draft. `[P]`
- Never use the owner record alone to discover or authorize an account. `[P]`

### 9.2 Opt-in / opt-out lifecycle

| Event | Behavior |
|---|---|
| Where the user enables it | 2B.4.3 implementation: a small "Offline recovery" card on the Workout screen, rendered only when a recoverable draft exists and the screen is in its authenticated state. The card uses an explicit confirmation dialog; there is no auto-consent and no broad settings redesign. The earlier Profile → Preferences toggle is deferred. `[P]` |
| When provisioning happens | Only on the explicit "Enable offline recovery" confirmation, while the recovered draft and a live server-authenticated session exist. There is no automatic foreground refresh in 2B.4.3. `[P]` |
| What the copy must say | That device biometrics are required, that the workout draft stays on the device and is **not encrypted** by this setting, and that offline access is **not active** in this version. Success is shown only after the protected write succeeds. `[P]` |
| Duplicate submissions | The card disables its action while a save is in flight; concurrent attempts are sequenced so a newer attempt supersedes an older one, which then returns `superseded` and shows no success. `[P]` |
| Disable / opt-out | Not implemented in 2B.4.3. Deferred to the lifecycle phase (2B.4.7), which attempts protected deletion, invalidates the capability and clears/rotates the owner marker. `[P]` |
| No recoverable workout | No record and no card: the 2B.4.3 opt-in surface renders only when a recoverable draft exists. `[P]` |
| Different user signs in | Overwrite foreign record after new identity confirmed; never expose the old draft. `[P]` |
| Workout completed + all ops resolved | Delete record (best effort, deferred to lifecycle phase). `recoverableDraftWorkout` already returns null for completed-with-no-ops, so it is not recovered even if the record survives. `[P]` |
| Account-wide offline login | Explicitly **not** introduced. `[P]` |

### 9.3 Logout and protected-record deletion

Verified: logout currently clears only the Rest Timer and revokes the token; it does not clear the owner or draft. `[C]` Platform: `deleteItemAsync` accepts the auth options; Android requires authentication for all operations, iOS deletion behavior is undocumented. `[D]` + `[U]`

Proposed safe lifecycle (`[P]`, requires approval because it changes logout semantics):

1. Keep Rest Timer behavior unchanged. `[P]`
2. Attempt `deleteItemAsync(FIXED_KEY, { requireAuthentication: true, ... })`. If it prompts, that is expected on Android. `[D]`
3. **Regardless of deletion success, clear the non-protected owner record** (or rotate a non-protected authorization epoch) so a surviving protected record cannot pass the triple match. `[P]`
4. If both the protected delete and the owner clear fail, report `cleanup-failed` (do not claim a clean sign-out), matching the existing logout contract. `[C]` for the contract shape.
5. On logout while offline, deletion may be impossible; the owner clear still makes the record unusable. On next online launch, retry deletion. `[P]`
6. Do not delete the draft (preserves data and matches current behavior). `[C]`

This ensures a protected record cannot remain *usable* after logout merely because cleanup could not access it. `[P]`

### 9.3.1 Durable revocation (2B.4.7)

The 2B.4.3/2B.4.3.2 limitation is closed by a durable per-user epoch marker. `[C]` (code/tests in this pass; device behavior `[U]`)

- **Protected record (v2, fixed key `fitpal.offline-workout-auth.v1`):** schemaVersion 2, `userId`, `workoutId`, `issuedAt`, `expiresAt`, `authorizationEpoch` (positive int), `authorizationGeneration` (UUID). Legacy v1 records without epoch binding are rejected as `legacy-authorization-record`. `[C]`
- **Durable epoch marker (per-user key `fitpal.offline-workout-auth-epoch.v1.<encoded userId>`):** schemaVersion 1, `userId`, `epoch`, `authorizationGeneration` (UUID), `state` (`pending` | `active` | `revoked`), `updatedAt`. Read/parse is strict and fail-closed; `pending` markers never authorize (unlock denies them as invalid). malformed/unreadable/cross-user/missing marker blocks unlock. `[C]`
- **Provisioning (explicit authenticated opt-in only):** reads marker; if missing or revoked, creates next epoch with a fresh random UUID generation and writes marker as `pending` (write + read-back verification), then writes the protected v2 record bound to that epoch/generation with read-back verification, then transitions the marker to `active` (write + read-back verification). A stale/race, ambiguous write, read-back mismatch or activation failure attempts to revoke this exact generation and tombstone only this attempt's protected record; when both boundaries can be verified, it returns `superseded`/`write-failed`; when neither can be proven non-authorizing it returns `cleanup-failed` (indeterminate, never "inactive"). The record is never usable while the marker is `pending`. Missing marker is never treated as reusable implicit authority. See §9.3.2 and §9.3.3. `[C]`
- **Unlock/evaluation:** requires active marker for record user; requires `authorizationEpoch` and `authorizationGeneration` equality; missing/unreadable/invalid/revoked/mismatch => denied fail-closed. No API/session mutation. `[C]`
- **Explicit logout / durable revoke (`revokeOfflineWorkoutAuthorizationForUser`):** invalidates in-memory capability first; sets per-user revocation-in-progress barrier and supersedes only that user's in-flight provisioning; writes verified `revoked` epoch marker (fresh generation, epoch advanced when prior marker exists); clears local draft owner only when stored owner is absent or proven same-user (mismatch/unreadable/invalid owner => no cross-user clear/delete). An owner mismatch after the revoked marker is verified is **non-fatal** and no longer blocks sign-out: offline authority is already non-authorizing, and another user's owner data is never deleted. It then attempts protected-record deletion only when the fixed-key record can be inspected and parsed userId matches target (missing/already absent = complete; malformed/uninspectable/other-user => no blind delete). Protected-record delete failure is non-fatal only after verified revocation marker write. Drafts are never deleted. `[C]`
- **`clearOfflineWorkoutAuthorizationRecord()`** requires a target `userId` and performs in-memory invalidation plus a user-scoped compare-and-delete inside the global protected-key critical section; it is not the logout durability contract. Superseded by §9.3.2. `[C]`
- **Remaining limits:** physical SecureStore/biometric prompt/delete behavior and real restart behavior are unverified `[U]`. If protected record cannot be inspected because SecureStore read requires unavailable biometric auth, durable revocation still holds (marker revoked) but physical protected-record deletion may remain until a later inspectable path; this does not reactivate authority. No multi-record index; fixed protected key still means one protected record slot globally, but marker binding prevents cross-user/same-user stale reuse. `[U]`

### 9.3.2 Global protected-key isolation and lifecycle races (2B.4.7.2)

The fixed protected key `fitpal.offline-workout-auth.v1` is a single global slot, so every access to it is serialized in-process. `[C]` (code/tests in this pass; device behavior `[U]`)

- **One critical section:** `protectedMutationTail` is a module-private FIFO. `enqueueProtectedMutation` covers every protected-record write, delete, revocation inspection+conditional delete, and the legacy clear helper's compare-and-delete; `enqueueProtectedRead` gives unlock's post-read consistency checks the same ordering without bumping the mutation version. Every queued mutation bumps `protectedKeyVersion` when it starts. Rejections are contained so one failure cannot poison the queue. `[C]`
- **Ownership-checked deletion:** revocation and `clearOfflineWorkoutAuthorizationRecord(ForUser)` read the record, strictly parse it, and delete only when `record.userId` equals the target user — all inside the same critical section. Absent → already complete; malformed/unreadable/legacy/other-user → preserved, never blindly deleted. `clearOfflineWorkoutAuthorizationRecord` now requires a `userId` and delegates to the scoped variant; there is no unscoped production delete. `[C]`
- **Unlock consistency:** the OS-authenticated SecureStore read cannot sit inside the queue (it may block on a biometric prompt), so unlock captures `protectedKeyVersion` before the prompt and re-checks it inside `enqueueProtectedRead` after the read and again before capability issuance. Any queued mutation during the prompted read fails the attempt closed (`superseded`). Between the final check and issuance there is no `await`, so issuance is linearized against the queue: a mutation enqueued later runs strictly after issuance, and any revocation that already began is caught by `unlockSequence`, the lifecycle barriers, and a re-read epoch marker. This is an in-process guard, not cross-process atomicity. `[C]` + `[U]`
- **Provisioning protocol:** inside one per-user lifecycle slot and one protected-key critical section, provisioning writes a `pending` epoch marker (verified by read-back), writes the protected record with read-back verification of every bound field, then transitions the marker to `active` (verified). The record is never usable while the marker is `pending` — unlock denies `pending` as invalid. Any stale/lifecycle change, write failure, ambiguous write, read-back mismatch, or activation failure triggers **attempt-scoped recovery**: revoke the marker only when it still belongs to this attempt's generation (never a newer generation), tombstone only the protected record whose parsed userId and generation match this attempt (never another user's or a newer generation's record), then read back both boundaries. When either boundary is provably non-authorizing the result is `superseded`/`write-failed`; when neither can be proven, the result is the distinct `cleanup-failed`, meaning offline authority may still be live and the user must not be told it is inactive. There is no claim of multi-key atomicity: a marker revocation and a protected-record delete are two independent writes, and the read-back is a best-effort verification of each. Epoch advance past `Number.MAX_SAFE_INTEGER` fails closed (`write-failed`); epochs are never reused. `[C]`
- **Result consistency:** after the protected mutation resolves, provisioning re-checks its per-user attempt order, global epoch, live session user, revocation barrier and per-user invalidation before reporting `ok`; a revocation raised at any point during the attempt yields `superseded` only after this attempt's auth is revoked and tombstoned and that cleanup is verified, otherwise `cleanup-failed`, never a false success claim. A later independent logout after a genuine success revokes normally. `[C]`
- **Per-user lifecycle gates:** `userLifecycleTails` serializes same-user provisioning/revocation; tokenized `revocationBarrierTokens`/`provisioningBarrierTokens` prevent an old `finally` from releasing a newer operation's barrier. `beginRevocationBarrier` synchronously invalidates issued capabilities for every user and bumps only the revoked user's provisioning invalidation, so an in-flight unlock fails closed while another user's provisioning is not misreported as superseded. `[C]`
- **Owner-key serialization:** `workout-draft-owner.ts` has its own FIFO (`ownerMutationTail`) covering owner writes and `clearLocalWorkoutDraftOwnerForUser` compare-and-clear, so a stale clear cannot delete a newer owner write and a clear for user A can never remove user B's record. Malformed owner data is never treated as proof of ownership. `[C]`
- **Lock ordering:** provisioning first acquires the per-user lifecycle queue, releases it only after the queued workflow finishes, and inside that workflow acquires the global protected-key queue; the owner-key queue is acquired earlier in the read phase and is a leaf. The order is therefore per-user lifecycle → global protected-key **sequentially**, plus an independent owner-key leaf; it is never a nested `protected → owner` or `protected → lifecycle` acquisition. Unlock acquires queues only at synchronous checkpoints and never holds one across an `await`. No path acquires the global queue and then waits on a per-user queue. `[C]`
- **Cross-user effect:** a revocation for user A invalidates issued capabilities globally (conservative) but supersedes only A's in-flight provisioning. A's protected-key section can never delete B's record because ownership and generation are checked inside the section; a protected delete after A's revocation therefore leaves B's active record and B's unlock intact. `[C]`
- **Remaining limits:** all queues are in-process JavaScript FIFO — they provide no atomicity across processes, workers, or app restarts. SecureStore itself is the only cross-restart durable boundary, guarded by the epoch marker protocol. Physical biometric prompt dismissal, keychain access-control behavior on real devices, and cross-process SecureStore contention remain `[U]`.

### 9.3.3 Failure semantics (2B.4.7.4)

Provisioning spans two independent durable keys (per-user epoch marker, fixed protected record) and in-memory lifecycle state; there is **no multi-key atomicity**. The contract is per-boundary and explicitly includes an indeterminate outcome. `[C]`

- **Guaranteed:** a record is never usable while its marker is `pending`; unlock requires an `active` marker matching the record's user, epoch and generation; ambiguous or failed activation never reports `ok`; recovery never deletes another user's record or a newer generation's record; a revoked attempt's marker cannot be silently reactivated.
- **Best-effort:** after ambiguous activation or late supersession, the attempt revokes its own marker generation and deletes only its own protected record, then reads both back. Both writes are separate operations, so a crash between them can leave one boundary changed and the other not.
- **Indeterminate (`cleanup-failed`):** returned only when neither the marker nor the protected record can be proven non-authorizing after recovery. It truthfully means offline authority may still be usable; callers must treat it like a failure that requires the user to retry/confirm cleanup, never as "offline recovery is off". Logout maps any non-`ok` revocation result to `failed`, preserving cleanup-before-remote-revocation ordering without claiming durable success.
- **Same-user re-provision:** an already-issued in-memory capability is not invalidated by re-provisioning; it remains valid until its expiry, an explicit lock/background invalidation, or a revocation. This is deliberate: provisioning does not mint or revoke capabilities.

### 9.4 Race and generation rules

| Race | Rule |
|---|---|
| Background during OS prompt | Increment generation; a late prompt success is discarded; remain locked. `[P]` |
| Background immediately after unlock | Invalidate capability immediately; require re-unlock. `[P]` + `[O]` |
| Logout during unlock | Increment generation and clear owner; late success discarded. `[P]` |
| Account switch during unlock | Increment generation; late result for old user discarded. `[P]` |
| Second `session.restore()` while unlock pending | `restore()` revision change invalidates the unlock generation. `[C]` supports revisions; `[P]` wiring |
| Connectivity returns during unlock | Abort unlock, invalidate, run `restore()`. `[P]` |
| Stale async unlock result | Compare generation; never publish `authorized`. `[P]` |
| Newer provisioning attempt while an older protected write is in flight | Older attempt returns `superseded`; the newer attempt queues behind it and, if its write succeeds, its record is final. If the newer attempt fails after the older write landed, the older protected record can remain; use the protected unlock, never a provisioning result, to decide access. `[P]` |
| Clear while a protected write is in flight | Invalidate issued capabilities immediately; the delete is queued behind the write; the older attempt revokes its own marker and returns `superseded` only when verified, otherwise `cleanup-failed`; delete failure is typed, never durable success. `[P]` |
| Provisioning attempt for user B while A logs out | A's revocation invalidates issued capabilities globally but supersedes only A's provisioning. B's attempt and B's durable marker/record are unaffected; A's protected delete never removes B's record. `[C]` |
| Revocation or clear observed at unlock's final read gate | The final serialized read is queued behind any mutation already enqueued, so a queued-but-not-yet-executing mutation runs first, bumps the protected-key version, and makes unlock fail closed with `superseded` without minting a capability. A revocation that already began is also caught by the lifecycle barrier. `[C]` |
| Same-user re-provision while a capability is already issued | Provisioning replaces the durable record without bumping the authorization generation, so an already-issued capability stays valid until its own expiry, an explicit lock/background invalidation, or a revocation. Re-provisioning is not itself a revocation. `[C]` |
| Provisioning after clear | Queued after the clear's delete, so the clear cannot remove the newer record. `[P]` |
| Background/inactive while the restricted route is open | Lock immediately, increment the controller generation and invalidate the capability; resume requires a fresh biometric unlock. `[P]` |
| Background during a pending biometric prompt | The lock invalidates the adapter generation; a late success is discarded and never reopens the restricted route. `[P]` |
| Superseded or failed provisioning observed before route entry | Never treated as proof that no record exists; route entry always runs the real protected unlock and triple binding. `[P]` |

The existing session controller already uses revision counters for restore/invalidate/identity (`session.ts:95-430`). `[C]` The offline capability must adopt the same pattern, not a global boolean. `[P]`

---

## 10. Threat model (revised)

| # | Threat | Impact | Existing mitigation | Proposed mitigation | Residual |
|---|---|---|---|---|---|
| 1 | Stolen unlocked device | Draft exposure | Session gate | Biometric-bound record; capability | Passcode-known attacker can unlock |
| 2 | Stolen locked device | Exposure | OS encryption | SecureStore protection | OS compromise |
| 3 | Local storage extraction | Draft plaintext | No secrets stored | Optional draft encryption `[O]` | Workout data readable |
| 4 | Shared device / account switch | Cross-account draft | User-scoped keys; owner mismatch | Fixed record overwrite + triple match | Data remains on disk by design |
| 5 | Biometric enrollment change | Old capability reuse | — | Key invalidation (`[D]`), owner/draft checks | Verify on device `[U]` |
| 6 | Rooted/jailbroken device | Bypass local gate | OS only | Expiry, capability, no secrets | Not preventable client-side |
| 7 | Remote logout while offline | Stale access | None until reconnect | Expiry + re-auth; no server ops | **Unavoidable until reconnect** |
| 8 | Owner-record-only mutation | Unauthorized local write | None offline | Coordinator capability check `[P]` | Must be tested |
| 9 | Clock rollback | Extend expiry | — | `now < issuedAt` fails closed `[P]` | Wall clock still mutable |
| 10 | Corrupt record | Unlock failure | Strict parse | Fail closed, keep data `[P]` | DoS on local access |
| 11 | Corrupt draft | Screen failure | Validation | Safe error, no overwrite `[P]` | Local access unavailable |
| 12 | Stale query cache | Cross-account leak | `queryClient.clear()` | Local-only keys; no server seed `[P]` | Present during error until cleared |
| 13 | Offline identity in API | Stale bearer request | Gate blocks today | Restricted route mounts no query; tests `[P]` | Future regression risk |
| 14 | Protected record survives logout | Post-logout access | — | Owner clear + tombstone/epoch `[P]` | Deletion may be unverifiable `[U]` |
| 15 | Authorization outlives intent | Stale access | — | Expiry + re-lock `[P]` + `[O]` | Window until expiry |
| 16 | Prompt replay / stale result | Wrong user authorized | — | Generation invalidation `[P]` | Race window tested |

Biometrics raise the cost of access on a locked/borrowed device and bind the record to current enrollment. They do not make local storage invulnerable and do not prove server authorization or revocation. `[D]` + `[P]`

---

## 11. Failure handling and error taxonomy

### 11.1 Error taxonomy

| Condition | Detection | Offline entry? | Behavior |
|---|---|---|---|
| Network failure | `/auth/me` no HTTP status `[C]` | **Yes**, if record exists | Offer unlock |
| Server 5xx | HTTP status present `[C]` | **No** by default `[O]` | Show server-unavailable; retry online |
| HTTP 401 | explicit `[C]` | No | Delete token; clear offline auth |
| HTTP 403 | classified `server` `[C]` | No | Treat as authorization failure |
| Local auth cancelled | prompt rejection `[D]` | n/a | Stay locked; generic message |
| Local auth failed / lockout | prompt rejection `[D]` | n/a | Stay locked; retry later |
| No biometric hardware | `canUseBiometricAuthentication() === false` `[D]` | n/a | Deny; explain |
| No enrolled biometrics | same `[D]` | n/a | Deny; explain |
| SecureStore auth failure | promise rejection `[D]` | n/a | Stay locked; not corruption |
| SecureStore item missing/invalidated | `null` `[D]` | n/a | No offline access |
| SecureStore storage failure | rejection other than auth / module error | n/a | Deny; retry |
| Corrupt record | strict parse `[P]` | n/a | Deny; keep |
| Owner mismatch | owner read `[C]` | n/a | Deny; keep |
| Draft missing | storage `missing` `[C]` | n/a | Deny; do not fabricate |
| Draft corrupt | storage `invalid` `[C]` | n/a | Deny; never overwrite |

Only a verified **network** failure exposes the offline entry point. 401/403 are never an ordinary outage. 5xx handling is an explicit open decision (§14). `[O]`

### 11.2 Failure behavior

| Failure | Behavior | Data |
|---|---|---|
| Record expired | Deny; require reconnect | Keep draft |
| `now < issuedAt` | Deny as clock anomaly | Keep |
| Non-finite / negative / overflow timestamp | Deny | Keep |
| `expiresAt <= issuedAt` | Deny | Keep |
| Bad schema / unknown keys | Deny | Keep |
| Completed + no ops | No recovery | Keep |
| Corrupt draft | Safe error | Never overwrite/delete |
| Logout cleanup fail | `cleanup-failed`; retry | Keep |

---

## 12. Expiry and device clock (Finding 4)

### 12.1 Product policy vs security guarantee

- **Product policy (`[P]`):** after seven days (or the approved window), require reconnection and fresh server authentication before offline recovery is offered again.
- **Security guarantee (`[U]`):** a purely local client **cannot** prove seven real-world days elapsed while offline using an ordinary mutable wall clock. `Date.now()` is user-settable; time-zone changes and manual changes shift it; monotonic clocks (`performance.now`, `SystemClock.elapsedRealtime`) reset on process/device restart and therefore cannot measure multi-day offline intervals. There is no trusted offline time source in the installed dependencies. `[C]` for availability, `[U]` for platform limits.
- Therefore the seven-day figure is an **expiry policy under normal clock assumptions**, not a tamper-proof bound. Clock tampering is documented residual risk. `[P]` + `[U]`

### 12.2 Fail-closed validation

Reject the record when any of: `issuedAt`/`expiresAt` not finite integers, `<= 0`, `> Number.MAX_SAFE_INTEGER`, `expiresAt <= issuedAt`, `expiresAt - issuedAt` implausibly large, `now < issuedAt` (rollback), or `now >= expiresAt` (expiry). The boundary is exclusive in code and in this document. `[P]`

### 12.3 Device restart / time zone

- Reboot does not change stored timestamps; the record remains subject to the wall clock. `[P]`
- Time-zone changes do not affect epoch milliseconds. `[P]`
- Manual clock changes can extend or trip expiry. Residual risk, not solvable locally. `[U]`

Do not invent a secure monotonic solution. None is available with current dependencies. `[U]`

---

## 13. Test and acceptance plan

### 13.1 Unit tests

- Capability issuance: only issued objects validate; forged literals fail. `[P]`
- Generation invalidation: background/logout/account-switch/online/opt-out. `[P]`
- Record parse: valid, unknown key, wrong schema, empty, oversized, non-JSON. `[P]`
- Timestamp fail-closed: rollback, expiry boundary, NaN/Infinity/overflow, `expiresAt <= issuedAt`. `[P]`
- Triple match: all record/owner/draft user-id combinations. `[P]`
- Workout-id match against snapshot and operation-only drafts. `[P]`
- Completed policy: `in_progress` mutable; `completed`+ops read-only; `completed` no ops absent. `[P]`

### 13.2 Integration tests

- Cold start offline + valid record → unlock → projection `source: 'local'`; no API call. `[P]`
- **Owner-only access cannot mutate**: coordinator called without a capability → `rejected: not-authorized`; storage unchanged; API not called. `[P]`
- Forged capability literal → rejected. `[P]`
- Capability for workout A mutating workout B → rejected. `[P]`
- Capability for user A with owner B → rejected. `[P]`
- Expired/invalidated capability → rejected. `[P]`
- Valid `in_progress` capability → `persisted-pending`; no server send. `[P]`
- `completed` draft + capability → mutation rejected. `[P]`
- Reconnect success → full app; reconnect 401 → unauthenticated and offline auth cleared. `[P]`
- Account switch clears/overwrites foreign record. `[P]`
- Logout during unlock discards late success. `[P]`
- Corrupt record/draft never deletes data. `[P]`

2B.4.4 route boundary (implemented): network-only gate entry; all unlock denials pass through fail-closed; capability validation failure/throw denies and invalidates; duplicate unlock is suppressed; background/`inactive` locks immediately; a pending-prompt late success is discarded; an older in-flight unlock cannot overwrite a newer authorized attempt; unmount locks; new files do not import the server session or token storage. Render-level navigation and physical `AppState` behavior remain device/QA checks. `[P]` + `[U]`

### 13.3 Real-device tests (`[U]`)

- Face ID / Touch ID / fingerprint success, cancel, failure, lockout.
- No hardware / no enrollment → deny.
- Enrollment change invalidates the record.
- Background → re-lock.
- Reboot offline → re-unlock.
- Expo Go limitation confirmed; release/dev build with `faceIDPermission`.
- Android deletion during logout: does it prompt? Does it succeed without auth? `[U]`
- iOS deletion without prompt? `[U]`
- Web: denied.

### 13.4 Regression

- Online restore, login, signup, logout, Rest Timer unchanged.
- Existing mobile test suite, typecheck, lint green.
- No local data written into `workoutKeys.detail`.

### 13.5 Acceptance criteria

- Cold start offline never sets `authenticated` or `user`.
- No API request in restricted mode (instrument axios in tests).
- No replay in restricted mode.
- Owner-only local mutation impossible during restricted recovery. Coordinator-enforced in 2B.4.5.
- Non-owner cannot recover.
- Corrupt/missing state fails closed without deletion.
- Completed drafts are read-only.
- Online behavior unchanged.

---

## 14. Revised implementation sequence

2B.4.1–2B.4.3 (including the 2B.4.3.2 hardening revision) are implemented; later phases remain unauthorized. Each phase is small, reviewable and revertible. `[P]`

### 2B.4.1 — Pure authorization model and strict record validation

- **Scope:** new `offline-workout-authorization.ts`: record types, strict parse, timestamp validation, triple-match helper, capability issuance (WeakSet), generation invalidation. No SecureStore, no UI, no coordinator wiring.
- **Files:** new lib + tests.
- **Tests:** §13.1.
- **Acceptance:** pure tests green; no existing file changed.
- **Risks:** policy ambiguity; keep pure.
- **Rollback:** delete module/tests.

### 2B.4.2 — Protected record adapter and platform investigation

- **Scope:** SecureStore adapter with `requireAuthentication: true`; capability detection via `canUseBiometricAuthentication()`; classify `null` vs prompt rejection; deletion behavior probe.
- **Files:** new adapter module + tests; no app config change in this phase.
- **Dependencies:** none required; `expo-local-authentication` optional and not planned.
- **Tests:** mocked adapter; document real-device probes for §13.3.
- **Acceptance:** adapter never treats a rejection as corruption; missing/invalidated → absent.
- **Risks:** platform variance; biometric-only limitation.
- **Rollback:** delete adapter.

### 2B.4.3 — Opt-in and protected provisioning (implemented; hardened in 2B.4.3.2)

- **Scope:** one explicit opt-in surface, one zero-argument production provisioning entry, a module-private DI workflow, typed outcomes, deterministic replacement, FIFO serialization of protected writes/clears, newest-attempt-wins ordering, provisioning tests, and this document.
- **Files:** `offline-workout-authorization-storage.ts` (zero-argument entry + private workflow + private writer caller + module-private FIFO queue), `offline-workout-authorization-production-deps.ts` (non-caller-controlled wiring loaded only by the entry), `components/workout/OfflineRecoveryCard.tsx` (opt-in card), `app/(tabs)/workout.tsx` (contextual placement only), adapter/provisioning tests.
- **Boundary:** identity comes only from `session.getSnapshot()`; owner and draft are re-read through the existing storage modules; the entry accepts no identity, owner, draft, record, store, clock or biometric input, and the DI workflow/dependency types are not exported. Consent is the confirmation that calls the entry. No capability is issued. Failure never reports success.
- **Tests:** zero-argument export boundary (no public DI workflow, dependency types or raw writer; UI is the only production call site), all session statuses including `authenticated` with `user: null`, owner missing/mismatch/storage error, draft missing/corrupt/invalid/user-mismatch/storage error, ambiguous and completed-finalized drafts, completed-with-ops read-only success, biometric unavailability and probe failure, replacement of an existing record, protected-write failures without a blind prior delete, session change during owner read / draft read / write, invalidation in flight, newer-attempt-wins with a deferred native write, failed-newer-attempt-does-not-revive-an-older attempt, clear-during-write ordering, typed clear failure, new-provisioning-after-clear ordering, and confirmation cancel performing no write.
- **Acceptance:** no record without explicit confirmation + live server-authenticated user + matching owner + recoverable draft + biometric availability + successful protected write; a superseded older write never lands after a newer successful record.
- **Not enabled in this phase:** the offline route, SessionGate bypass, coordinator capability enforcement, replay/sync, draft encryption, automatic provisioning/refresh, opt-out/disable, logout/account-switch cleanup, durable revocation, PIN fallback, and any native config change.
- **Risks:** deletion can fail while the protected record survives (see §9.3.1); the card's copy and placement are a smallest-surface choice, not a final settings design; physical-device prompt/overwrite/deletion behavior is still unverified.
- **Rollback:** remove the card from `workout.tsx`, then delete the entry, wiring module, card and tests; the private writer returns to unused.

### 2B.4.4 — Restricted SessionGate and route (implemented)

- **Scope:** network-only `SessionGate` direct-render view, `unlockOfflineWorkoutAuthorizationFromStorage()`, in-memory route controller, no API queries, no mutation controls. No independent Expo Router offline route.
- **Files:** `src/components/offline/OfflineWorkoutScreen.tsx`, `src/lib/offline-recovery-session.ts` (+ tests), `src/components/SessionGate.tsx` (network-only direct render), `offline-workout-authorization-storage.ts` (zero-argument unlock entry). 2B.4.4.2 removed the unused `app/offline-workout.tsx` route and its root `Stack.Screen` registration.
- **Boundary:** entry is only `status === 'error' && errorReason === 'network'`. Server rejection (including 5xx), storage-read failure, cleanup failure, loading, unauthenticated and token-only sessions do not enter. The gate replaces the navigator with the offline screen, so tabs are not mounted. Unlock still requires the protected read, live-draft owner match, draft/user/workout binding and unexpired record; no capability is accepted from route code or route parameters.
- **Session:** no `session.establish()`, no token read/write, no `SessionSnapshot` change, no API call. Offline access is not a server session.
- **Lifecycle:** `inactive`/`background` lock immediately and invalidate; `active` never auto-unlocks; pending prompts are generation-invalidated; the listener is removed on unmount.
- **Tests:** controller/gate tests covering network-only entry, all unlock denials, capability validation/invalidation, success, retry, duplicate-unlock suppression, subscription transitions, background/inactive lock, pending-prompt background race, older-attempt-vs-newer-unlock race, unmount lock, source-level isolation from `session.ts`/token storage, and a 2B.4.4.2 regression asserting no `offline-workout` Expo Router route/registration exists while `SessionGate` directly renders `OfflineWorkoutScreen` only for `error(network)`.
- **Acceptance:** network-only entry; tabs unreachable; 401/403/5xx do not enter; protected unlock is the only authorization; background/inactive re-locks; no session mutation.
- **Not implemented here:** coordinator capability enforcement (2B.4.5), restricted container/completed read-only UI (2B.4.6), logout/account-switch durable cleanup (2B.4.7), physical-device validation (2B.4.8), replay/sync.
- **Risks:** physical `AppState`/biometric-prompt interplay is unverified; a protected record can survive a failed or superseded provisioning attempt (M1); durable revocation is still absent.
- **Rollback:** remove the `SessionGate` direct-render view and zero-argument unlock entry; the provisioning path and normal gate are unchanged. (No standalone route to remove after 2B.4.4.2.)

### 2B.4.5 — Coordinator-level local authorization enforcement (implemented)

- **Scope:** coordinator-level capability validation for restricted local access; an owner record alone no longer authorizes a mutation. No new routes, screens, dependencies or capability issuance.
- **Files:** `src/lib/workout-mutation-coordinator.ts`, `src/lib/workout-mutation-coordinator.test.ts` (owner-only test updated), new `src/lib/workout-mutation-coordinator-restricted.test.ts`.
- **Boundary:** `mutate()` resolves identity in two mutually exclusive ways. Server path: `status === 'authenticated'` with a non-empty user id plus an `allowed` local-owner match; the existing per-user queue, persistence-before-network ordering and direct-send rules then run unchanged. Restricted path: no server session, so caller-supplied identity is never used. The local owner record is the scope, and the in-memory capability from `getRestrictedCapability()` must pass `isValidOfflineWorkoutAuthorizationCapability()` for that owner and the requested workout at the point of use (generation, expiry, user and workout binding).
- **Restricted reads:** `readRestrictedDraft({ workoutId })` is the only restricted read. It reads under the owner-resolved user key, verifies `document.userId`, requires `workoutSnapshot.workout.id === workoutId`, and revalidates the capability after the async read. Missing/corrupt/storage-error/mismatch fail closed, and the caller cannot supply a user id.
- **Restricted mutations:** every supported mutation (`update-set`, `add-set`, `complete-workout`) is rejected in restricted mode. The coordinator validates the capability and bound draft first so denials are typed; a valid capability yields `restricted-read-only`. No storage write, queue insertion, replay or API call happens on any restricted path, so completed drafts are not mutable offline.
- **Absent/ambiguous:** missing capability (`offline-authorization-required`); invalidated/expired/wrong-user/wrong-workout capability (`offline-authorization-invalid`); owner mismatch, missing/corrupt draft, and `authenticated` without a user id all fail closed.
- **Concurrency:** restricted access is validated before and after the async draft read, so lock/background invalidation, expiry, owner change or a newer unlock mid-read fails closed. Restricted reads are not enqueued because they perform no writes; the authenticated per-user queue and its semantics are untouched.
- **API/session isolation:** restricted paths never call the API, `session.establish()`, token storage, replay or reconciliation; capability objects stay in memory and are never persisted or serialized.
- **Tests:** new `workout-mutation-coordinator-restricted.test.ts` (19 tests): valid restricted read; no capability; wrong workout; expired; invalidated; wrong user; stored-draft workout mismatch; missing draft; foreign draft unreachable through a supplied workout id; all three mutation types rejected without draft or API changes; missing draft; wrong-workout mutation; unauthenticated mutation without capability; mid-read invalidation, expiry, owner change, and stale capability after a newer unlock; authenticated persistence-before-network and capability-ignored-when-authenticated.
- **Acceptance:** no owner-only mutation path; restricted access requires a currently valid capability bound to the resolved owner and workout; restricted mutations never persist or call the API; authenticated behavior unchanged.
- **Not implemented here:** restricted container/completed read-only UI (2B.4.6), production UI wiring of the capability getter (the seam exists and defaults to deny), logout/durable revocation (2B.4.7), physical-device validation (2B.4.8), replay/sync.
- **Risks:** restricted reads take no per-user lock, so they can return the last complete persisted document while an authenticated write is in flight; capability validation is application-level, not a same-runtime sandbox; M1 and non-durable revocation remain.
- **Rollback:** remove the restricted branch, `readRestrictedDraft` and the `getRestrictedCapability` dep; the authenticated path and default deny remain.

### 2B.4.6 — Restricted container and completed read-only behavior (implemented)

- **Scope:** restricted read-only container in `OfflineWorkoutScreen`, wired to the live recovery capability and coordinator restricted read. No new route, no mutations, no replay/sync.
- **Files:** `src/components/offline/OfflineWorkoutScreen.tsx`, `src/lib/offline-recovery-read.ts` (+ test), doc.
- **Capability handoff/lifecycle:** the screen owns the existing `createOfflineRecoverySession()` controller. It constructs a local read-only coordinator whose `getRestrictedCapability` returns `session.getState().capability` only when state is `unlocked`; otherwise `null`. The capability is never minted/cloned/serialized/persisted by UI code. Lock/background/unmount call `session.lock()` (invalidating the capability) and cancel the read controller; the read controller also clears state on invalidation.
- **Read path:** UI reads only through `coordinator.readRestrictedDraft({ workoutId })` (coordinator resolves owner from trusted local owner store and revalidates capability/user/workout before and after the storage read). No direct draft-storage read from UI, no caller-supplied user id, no API client/session token use. The restricted coordinator is configured with no server auth (`isServerAuthenticated=false`, `getServerUserId=null`, `offline` connectivity) and throwing API stubs.
- **Rendered fields (persisted draft only):** workout name, status (in progress/completed), read-only label, saved-on-device timestamp (from `document.savedAt`), pending-operation count, rejected-operation labels (safe `describeRejectedOperations`), exercises in persisted order (position, name, set count), sets in persisted order (set number, reps/weightKg summary, completed/not completed). Missing snapshot shows a safe unavailable message.
- **Mutation controls excluded:** no add/remove exercise, no add/edit/complete set, no finish/save/discard/delete, no replay/retry-mutation controls, no inputs, no `coordinator.mutate()` call. Lock is available; "Try Again" clears local read state, locks, then calls the existing SessionGate retry flow.
- **Read consistency:** draft is a whole JSON document in AsyncStorage; `read` parses the complete string, so partial JSON writes are not observable. A restricted read may return the last complete persisted document while an authenticated write is in flight (known 2B.4.5 limitation); the UI labels content as "saved local copy / read-only / not synced while offline" and never claims server freshness. No replay/reconciliation.
- **Concurrency/lifecycle:** request generation + session-state check before publish; stale/late results after lock, background, unmount, newer read, or capability invalidation are discarded. Invalid-capability read errors trigger lock + clear.
- **Tests:** `src/lib/offline-recovery-read.test.ts` (6) covers live-capability-only read, locked/denied no-read, lock clears pending read, stale older read discarded after newer unlock/read, safe missing-draft error, invalidation during read locks/clears. Existing recovery/coordinator/auth/route-boundary suites remain green.
- **Not implemented here:** mutation/replay/reconciliation, logout/durable revocation (2B.4.7), physical-device validation (2B.4.8), Phase 2C.

### 2B.4.7 — Logout and account-switch cleanup (implemented 2026-12-08)

- **Scope implemented:** durable per-user offline-auth revocation on explicit profile logout, user-scoped owner clear, user-scoped protected-record delete attempt, cleanup-failed reporting, generation/race-safe in-memory invalidation. No draft deletion, no session/auth/token semantic changes, no 2B.4.8/2C.
- **Files:** `offline-workout-authorization.ts`, `offline-workout-authorization-storage.ts`, `workout-draft-owner.ts`, `profileLogout.ts`, `useProfileData.ts` (copy), focused tests.
- **Mechanism:** `profileLogout.ts` runs `revokeOfflineWorkoutAuthorizationForUser(currentUserId)` before remote revocation and before/with existing Rest Timer cleanup ordering preserved by `logout.ts` cleanup-before-remote-revocation contract. Revocation writes a verified revoked epoch marker for the target user, invalidates in-memory capabilities, clears same-user owner only, then best-effort deletes the fixed protected record only when its parsed owner matches the target user.
- **Tests:** model/storage/provisioning/logout wiring/regression suites updated (v2 epoch-bound records, legacy-v1 fail-closed, missing/revoked/mismatched marker fail-closed, same-user re-login no-reactivation, different-user isolation, protected-delete user-scope, revocation-in-progress/race guard). Full mobile tests, typecheck, Biome/lint run in this pass (see final report).
- **Acceptance (code/test):** surviving protected record is unusable after logout because revoked epoch marker is durable and required; old record cannot be reactivated by same-user login/owner recreation; draft remains stored. `[C]` (physical device behavior `[U]`).
- **Risks/limits:** physical SecureStore delete/auth prompt behavior unverified; protected record may remain physically present when unreadable/uninspectable but is durably revoked by marker; no tombstone index beyond per-user marker.

### 2B.4.7.4 — Failure semantics and race-test completion (implemented 2026-12-09)

- **F1 ambiguous activation:** activation failure is no longer reported as a definite `write-failed` without checking durable state. Recovery revokes this attempt's exact marker generation and tombstones only the protected record whose parsed userId + generation match, verifies both read-backs, and returns `cleanup-failed` when neither boundary can be proven non-authorizing. The UI copy tells the user cleanup could not be confirmed; logout maps it to `failed`.
- **F2 per-user supersession:** the global provisioning sequence was split into a global attempt counter resolved per user plus a per-user invalidation counter; global invalidation keeps its own epoch. A's revocation no longer supersedes or misreports B's provisioning. A post-activation supersession revokes/tombstones that exact attempt before returning `superseded`, or returns `cleanup-failed`.
- **F3/F5 docs/behavior:** lock ordering corrected to per-user lifecycle → global protected-key sequential (owner-key is an independent leaf); owner mismatch after verified durable revocation is non-fatal and never deletes another user's owner; same-user re-provision leaves already-issued capabilities to expiry/lock/revocation.
- **F4:** no change to provisioning replacement semantics; documented above.
- **F6/F7/F8 tests:** adapter-level cross-user logout/provisioning races (including a logout paused inside the protected section), queued-but-not-executing mutation at unlock's final gate, direct unlock-vs-unlock supersession without invalidating the newer capability, and biometric/unknown SecureStore classification.
- **Acceptance:** full mobile suite, `tsc --noEmit`, and Biome run clean in this pass (see final report). No cross-process atomicity is claimed.
- **Remaining risk:** `cleanup-failed` is a real indeterminate state; it is surfaced truthfully, but recovery still depends on a later successful SecureStore write/delete or explicit user retry.

### 2B.4.8 — Physical-device validation

- **Scope:** full §13.3 matrix, copy review, expiry tuning, deletion semantics.
- **Acceptance:** §13.5 on iOS and Android.
- **Rollback:** feature flag / remove route.

Phase 2C remains out of scope.

---

## 15. Open decisions requiring approval

| # | Decision | Options | Recommendation | Status |
|---|---|---|---|---|
| 1 | Build offline cold-start recovery? | D vs C | C, opt-in | `[O]` |
| 2 | Unlock mechanism | Biometric-only vs device-credential fallback | **Biometric-only** with current APIs; fallback needs a custom native module | `[O]` |
| 3 | Expiry window | 1 h / 24 h / 7 d | 7 d as **product policy only** | `[O]` |
| 4 | Re-lock on background | Never / N minutes / immediate | Immediate | `[O]` |
| 5 | Enrollment mode | Auto vs opt-in | Opt-in | `[O]` |
| 6 | Logout cleanup | Keep vs clear owner + attempt delete | Clear owner + attempt delete + durable per-user revocation marker (implemented 2B.4.7; device validation pending) | `[C]` / `[U]` |
| 7 | Draft at-rest encryption | Plaintext vs encrypt | Decide later; no secrets today | `[O]` |
| 8 | Add `expo-local-authentication` | Yes/No | **No** for core; optional for UX only | `[O]` |
| 9 | 5xx handling | Deny vs separate policy | Deny offline by default | `[O]` |
| 10 | Restricted UI location | Separate route vs gate mode | Separate route | `[O]` |
| 11 | Completed-with-ops | Read-only vs recover-mutable | **Read-only** | `[O]` |
| 12 | Face ID config permission | Add `faceIDPermission` now vs later | Later, with device phase | `[O]` |

If decision 1 is "no", this report becomes the documented rationale for Option D and no implementation follows.

---

## 16. Risks and known limitations

- **Remote revocation is unknowable offline.** Expiry and re-validation bound but do not eliminate the window. `[U]`
- **Biometrics are a local gate, not server authorization.** `[P]`
- **A compromised OS defeats client controls.** `[P]`
- **Clock tampering is unsolvable locally.** Seven days is policy, not proof. `[U]`
- **No device-credential fallback** with the installed SecureStore API. Devices without biometrics cannot use offline recovery under the recommended design. `[D]` + `[O]`
- **Deletion semantics are not fully documented** (iOS) and may prompt (Android). Logout must rely on the owner-clear fail-safe, not on deletion success. `[D]` + `[U]`
- **2B.4.7 durable revocation (code/test).** Explicit logout writes a verified per-user revoked epoch marker before relying on protected-record deletion; unlock/provisioning fail closed on missing/revoked/mismatched markers and legacy v1 records. A physically surviving protected record should not reactivate authority after logout/restart. Physical SecureStore/biometric deletion/read behavior remains unverified. `[C]` + `[U]`
- **M1 stale-record persistence (carried into 2B.4.4).** An older provisioning write can land, then a newer attempt can fail; the older attempt returns `superseded` while its protected record remains. Route access never relies on provisioning results and always performs the real protected unlock, but copy or logic must not infer "no record" from a failed/superseded attempt. `[P]`
- **Restricted-route isolation is application-level.** It keeps tabs and API screens unmounted for this code path; it is not a sandbox against arbitrary same-runtime code. `[P]`
- **Coordinator enforcement and restricted read-only UI are wired (2B.4.5/2B.4.6).** The screen passes the live in-memory capability only while unlocked; the coordinator rejects restricted mutations and validates restricted reads. `createDefaultWorkoutMutationCoordinator` still omits `getRestrictedCapability` by default, so unrelated callers fail closed. The restricted UI renders no mutation controls and makes no API/session calls. `[P]`
- **Restricted container/read-only UI is implemented (2B.4.6) with known limits.** It shows a read-only local snapshot after unlock; it does not support editing, replay, reconciliation, or fresh server fetch. Completed drafts with unresolved operations are displayable read-only when authorized; finalized completed drafts remain non-recoverable by the existing authorization model. `[P]`
- **Physical lifecycle behavior is unverified.** Whether an OS biometric sheet emits `inactive` and how resume behaves must be validated on iOS/Android; tests cover the controller contract only. `[U]`
- **Draft is plaintext in AsyncStorage.** Encryption is a separate decision. `[C]` + `[O]`
- **Platform variance** must be tested on physical iOS/Android; simulators do not enforce biometric retrieval. `[D]`
- **Web is unsupported.** `[D]`
- **Single active workout** by design. `[C]`
- **No merge semantics** until Phase 2C. `[C]`
- **Owner-record write race after login** already exists; offline provisioning must not amplify it. `[C]`
- **No physical-device validation** has occurred in 2B.4.4; the route/controller logic is source- and test-verified only.

---

## 17. Explicit conditions for starting Phase 2C

Phase 2C must not begin until all hold:

1. Offline authorization is independently implemented and validated, or explicitly dropped (Option D).
2. No owner-only local mutation path can bypass the coordinator capability. `[C]` Coordinator-level gap closed and tested in 2B.4.5; end-to-end restricted UI wiring and device validation remain.
3. API requests and replay are impossible in restricted mode, proven by tests.
4. Account isolation passes tests.
5. Logout and stale-unlock race tests pass; a protected record is unusable after logout (2B.4.7 durable epoch marker implemented in code/tests; physical-device verification still required).
6. Device-specific SecureStore behavior (prompt, deletion, enrollment invalidation) is verified on iOS and Android.
7. iOS and Android device testing passes.
8. Online authentication, workout and Rest Timer behavior remain intact.
9. All existing and new tests, typecheck and lint pass.
10. Rejected/ambiguous/confirmed-unfinalized reconciliation UX is designed and approved separately.

Do not implement Phase 2C.

---

## Appendix A — Claim status table

| Claim | Tag |
|---|---|
| Offline cold start blocks before routes | `[C]` |
| `/auth/me` network failure → `error(network)` | `[C]` |
| Token may remain in memory during error state; axios attaches it | `[C]` |
| Draft is user-scoped, validated, recoverable | `[C]` |
| `recoverableDraftWorkout` returns completed-with-any-ops | `[C]` |
| Coordinator allows owner-only local persistence when unauthenticated | `[C]` (test `:251`; rejected since 2B.4.5) |
| Logout clears only Rest Timer | `[C]` |
| SecureStore `requireAuthentication` = iOS `biometryCurrentSet`, Android user-auth-required | `[D]` |
| Protected read prompts; prompt rejection is an auth outcome | `[D]` |
| Enrollment change invalidates the key | `[D]` |
| `canUseBiometricAuthentication()` exists | `[D]` |
| No device-credential fallback for protected read | `[D]` + `[U]` |
| `LocalAuthentication` success does not authorize SecureStore read | `[D]` |
| Deletion may require authentication (Android); iOS undocumented | `[D]` + `[U]` |
| Fixed key design | `[P]` |
| Capability/WeakSet coordinator boundary | `[P]` |
| Seven-day expiry as policy only | `[P]` + `[U]` |
| Completed read-only policy | `[P]` |
| Opt-in lifecycle, error taxonomy, races | `[P]` |
| All decisions in §15 | `[O]` |

## Appendix B — Explicit non-goals

No implementation in this phase; no session/auth change; no SecureStore/AsyncStorage schema change; no logout behavior change; no SessionGate/navigation change; no dependency install; no app config change; no backend change; no migration; no Phase 2C replay; no commit/push.