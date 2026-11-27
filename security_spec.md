# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Normal Trust Wallet DApp users authenticate silently via Firebase Anonymous Auth (`isSignedIn()`), binding their Firestore profile and records to `request.auth.uid` and their connected `walletAddress` without requiring Gmail login.
2. Admin access (`isAdmin()`) strictly requires `request.auth.token.email_verified == true && request.auth.token.email == 'Say.mdtechgroup@gmail.com'`. Anonymous users can NEVER escalate to admin.
3. A document under `/users/{userId}` can ONLY be read (`get`) by the owner (`request.auth.uid == userId`) or `isAdmin()`. `allow list` on `/users` is strictly restricted to `isAdmin()` so normal users cannot scrape other investors' profiles or emails.
4. A document under `/users/{userId}/sellPlans/{planId}` requires its parent `/users/{userId}` document to exist via `exists()` (or `existsAfter()` on batch create), enforces `sellLive <= tokensHeld * 0.10 + 0.0001`, keeps `ownerId` immutable, validates Hybrid Pro fields (`packageTier` in `['starter', 'community', 'premium', 'elite']`, optional non-negative `sellPhase4` & `directSoldPhase4`, non-negative `bonusTokensLocked`, `buybackRoyaltyEarnedUSD`, `communityPoolContributedUSD`, `withdrawalFeesPaidUSD`), and enforces `isSellPlanLockRespected()` so once `planLocked == true`, users cannot unlock or manually edit phase allocations (`sellLive`, `sellPhase2`, `sellPhase3`, `sellPhase4`, `sellListing`).
5. Documents under `/directSales/{saleId}` (`phaseId` `0..3`) and `/transactions/{txId}` (`phaseId` `0..4`) are immutable audit records created by authenticated owners (`ownerId == request.auth.uid`) and readable only by the owner or `isAdmin()`.
6. Documents under `/mlmReferrals/{referralId}` enforce `allow get, list` strictly where `resource.data.ownerId == request.auth.uid || isAdmin()`. Users can only transition `claimed: false -> true` on their own referral entries.
7. Documents under `/config/{docId}` (e.g., `config/presale`) are publicly readable (`allow get`) so all DApp visitors read the active phase (`curPhase` `0..4`), contracts, and dual-wallet config (`depositWallet`, `withdrawalWallet`, `voucherSigner`), while `create/update/delete` is strictly locked to `isAdmin()`.
8. All timestamps (`createdAt`, `updatedAt`) MUST equal `request.time`. All document IDs MUST match `^[a-zA-Z0-9_\-]+$` with length <= 128.

## 2. Adversarial Test Payloads ("Dirty Dozen" Blocked by Rules)
1. **Unauthenticated read/write on `/users/{uid}`** -> DENIED (`request.auth == null`).
2. **Non-admin list scraping on `/users`** -> DENIED (`allow list: if isAdmin()`).
3. **Anonymous user spoofing Admin email/role** -> DENIED (`isAdmin()` requires `email_verified == true` and exact email).
4. **Cross-user read on `/users/victimUid`** -> DENIED (`request.auth.uid != victimUid`).
5. **Ghost field injection** (`isAdmin: true`) on `/users/{uid}` or `/transactions/{id}` -> DENIED (`hasOnly` check).
6. **Non-admin editing `/config/presale` phase** -> DENIED (`allow create, update: if isAdmin()`).
7. **Unlocking or editing a locked Sell Plan** (`planLocked: false` after lock) -> DENIED (`isSellPlanLockRespected()`).
8. **Live Sale Over-Allocation (>10%)** on `/users/{uid}/sellPlans/current` (`tokensHeld: 100, sellLive: 50`) -> DENIED (`sellLive <= tokensHeld * 0.10 + 0.0001`).
9. **Spoofed ownerId** on `/transactions/{id}` create (`ownerId: 'victim'`) -> DENIED (`ownerId == request.auth.uid`).
10. **Client-backdated timestamp** (`createdAt: Timestamp(2020-01-01)`) -> DENIED (`createdAt == request.time`).
11. **Oversized string DoS** (`displayName` 5000 chars or `txHash` 500 chars) -> DENIED (`size()` limits).
12. **Malicious document ID** (`../../etc/passwd` or 500 chars) -> DENIED (`isValidId` regex & length).
