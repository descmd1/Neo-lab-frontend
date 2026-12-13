# Device test script: two low-end Android phones (FE-21.5)

**Status: script only. Not run.** These checks are **external**: they need real phones, real networks and real
people. Nothing here is claimed from the automated browser tests, which run on mobile Chromium emulation on a laptop
or in CI (see `FRONTEND_PLAN.md`). Record each run in the results table at the end and keep it with the release
evidence.

## What this script covers

The checks the plan keeps external (`FRONTEND_REMEDIATION_PLAN.md` §8, "Never claimed from local runs"), as far as
they need a phone:
- installation and use on **two low-end Android phones**;
- real-network **3G** timing (Lighthouse only simulated it);
- timed tasks with a person: sign-up < 2 min, 30 products < 20 min, a sale < 5 s, a delivery < 30 s, the units editor
  without help;
- push notifications delivered on Android Chrome (needs the real backend, BE-18).

Real-backend integration (IT-01…IT-20) is a separate script; where a step below needs the real backend it says so.

## Phones and set-up

| | Phone A | Phone B |
|---|---|---|
| Target | Android 9 or newer, **2 GB RAM or less** | a different maker, 2–3 GB RAM |
| Browser | Chrome (current), no other browser installed as default | Chrome (current) |
| Storage | at least 500 MB free | at least 500 MB free |
| Network | a SIM on a 3G/4G network; also tested on Wi-Fi | same |

Before starting, for each phone write down: maker and model, Android version, RAM, Chrome version, network operator.

- **Build under test:** the production build deployed on the staging address, built with the real backend's
  `NEXT_PUBLIC_API_URL` (never the demo build: the demo backend is not a server). Write down the commit.
- **Accounts:** one new business per run (registration code from the backend operator), plus one attendant invited
  during the run.
- **Clock:** both phones set to automatic time.
- **Timing:** a stopwatch, or a screen recording with the clock visible. Times are from the tap that starts the task
  to the screen that confirms it.

## Steps

Run every step on Phone A. Run the steps marked **(A + B)** with both phones. "Pass" is what must happen.

### 1. Install and first open
1. Open the staging address in Chrome on the phone's mobile network. Time until the welcome screen is usable.
   **Pass:** the welcome screen shows and responds; write down the time (the target is under 3 s on 3G; Lighthouse
   simulated ~1.5 s to the main content and ~4 s until interactive).
2. Chrome menu → *Install app* (or *Add to Home screen*). Open it from the home-screen icon.
   **Pass:** it opens full-screen (no address bar), with the app's icon and name.
3. Turn on aeroplane mode, close the app, open it again. **Pass:** it opens (offline page or the app, never Chrome's
   "no internet" dinosaur).

### 2. Sign-up and set-up (real backend)
1. With a person who has not used the app: create a business (registration code, shop name, currency, owner's
   details). **Pass:** done in **under 2 minutes** without help.
2. From *Products → Common items*, add 30 products and give them prices. **Pass:** **30 products in under 20
   minutes**. (The catalogue is the proposed one, pending product-owner approval.)
3. Ask the person to set up a product sold by the bag, the kg and the cup in the units editor, without help.
   **Pass:** done without help; the preview reads like "1 bag = 50 kg = 200 cup".

### 3. Daily use
1. Record a delivery of one product with an expiry date. **Pass:** **under 30 s**.
2. Make a sale from the Sell screen. **Pass:** **under 5 s**, two taps for a favourite.
3. Turn on aeroplane mode. Make 3 sales and a stock count of 5 items. Force-close the app and reopen it (still
   offline). **Pass:** the sales and the count are still there; the sync pill says they are waiting on the phone.
4. Turn aeroplane mode off. **Pass:** everything is sent once; the Sync screen says "All up to date"; the Activity
   screen lists the sales and the count under the right person.

### 4. Two phones, one shop (A + B)
1. Sign in as the owner on A and as an invited attendant on B (join with the 6-digit code).
2. Both phones offline: sell the last units of the same product on both. Both online again.
   **Pass:** both sales are kept; the owner sees a stock problem to sort out; both phones show the same stock
   afterwards.
3. On B (attendant), open every screen. **Pass:** no cost, profit or stock value anywhere; no delete or stock-fix
   controls; no Reports figures.

### 5. Shared phone
1. On A, sign in as the attendant, make a sale offline, sign out choosing **keep**. Sign in as the owner.
   **Pass:** the banner says 1 change from the attendant is waiting; the owner's sync never sends it; Activity shows
   it under the attendant, "Held until … signs in".
2. As the owner, throw it away (two steps). **Pass:** the change is gone; Activity shows the record under the owner,
   naming whose change it was.

### 6. Notifications (real backend and push, BE-18)
1. As the owner, turn notifications on (allow in Chrome). Make a product run low from Phone B.
   **Pass:** Phone A gets a notification for that product within the backend's stated time, with the app closed.
2. Sign out on A. **Pass:** no further notifications for that person on A.

### 7. Low memory and storage
1. Open 5 other apps, then return to the app mid-sale. **Pass:** the app resumes; no sale is lost or doubled.
2. In Chrome's site settings, check the app's storage. **Pass:** under 50 MB after the steps above.

## Results

Fill one row per step and phone. Anything other than "pass" needs a note and, if it is a defect, a new entry in the
remediation evidence (the original audit documents are not edited).

| Step | Phone | Date | Build (commit) | Network | Time | Result (pass / fail / not run) | Notes |
|---|---|---|---|---|---|---|---|
| 1.1 | A | | | | | | |
| 1.1 | B | | | | | | |
| … | | | | | | | |
