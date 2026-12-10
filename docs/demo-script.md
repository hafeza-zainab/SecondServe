# SecondServe demo script (2:30)

**Hard stop:** 3:00. Use the guided demo's record mode, which plays 7 captioned steps by itself: 150 seconds of captions plus page loading. In local Chromium runs it took 2:32 to 2:33 from Space to **Walkthrough complete**. Each step's timer starts only after its page has loaded, so a slow host makes the run longer but never cuts a caption short.

The captions explain each step on screen, so the recording needs no live presenting. Read them as the voice-over, or say them in your own words; each is at most two sentences.

## Before recording

1. Open the live demo early so the free host has time to wake (the first load can take about a minute).
2. Set the browser window to the size you will record. The demo was checked in Chromium at 1280×800 (desktop) and 360×800 (phone). From 640 px wide the caption panel sits at the bottom of the screen; below 640 px it sits at the top.
3. Start from clean sample data: use **Reset demo data** in the footer, or **Reset demo** inside the tour (see Retakes). Both ask for confirmation and share a 30-second cooldown.

## Click path for recording

1. Open `/?record=1` (live: <https://secondserve-i4r1.onrender.com/?record=1>). The tour opens on Home, paused on step 1: the panel's top line starts with **Step 1 of 7** and ends with **Paused**, and the key help is shown below the caption.
2. Start the screen recorder.
3. Press **Space**. Do not click the page from here on. The navigation links reload the page, which ends the tour.
4. Let it play. The tour posts the sample listing, claims it and confirms pickup by itself, and opens each page in turn (see the timeline below).
5. When the panel shows **Walkthrough complete**, stop the recorder.
6. Press **Esc**. The tour removes only its sample listing and claim, restores the acting identity it started with, and returns to Home.

Keys work only in record mode: **Space** pauses or resumes, **→** and **←** go forward or back one view, and **Esc** ends the tour at any point. Keys are ignored while a form field has focus, and Space on a focused button presses that button.

Audio narration starts after the tour receives a user action. Use **Mute** or **Unmute** in the panel header; muted or unavailable clips do not change the target timing.

## Retakes

- Press **Space** to pause. The panel then shows **Reset demo** and **×**.
- **Reset demo** asks for confirmation and restores the sample data. The tour then starts again on step 1, paused. If it was used less than 30 seconds earlier, it shows the remaining wait instead.
- Or press **Esc** and open `/?record=1` again.

## Timeline and captions

The times assume a responsive host; page loading adds a second or two per step. The panel shows the step counter (**Step N of 7**) and a progress bar for the whole tour.

| Time | Step | Page and what happens | Caption |
|---|---|---|---|
| 0:00–0:15 | 1 of 7 · Good food gets thrown away | **Home** | Campus canteens and hostel messes can be left with surplus food that ends up in the bin. SecondServe helps them pass it to nearby NGOs before it goes to waste. |
| 0:15–0:40 | 2 of 7 · A donor posts surplus food | **Donate**, as Greenfield Canteen (sample). The tour posts **Guided demo: canteen lunch trays (sample)**, 12.5 kg of cooked meals; the panel shows it as OPEN. | Here a donor enters what the food is, how much there is and when it can be collected. The tour has just posted a sample listing as the donor, shown in this panel. |
| 0:40–1:05 | 3 of 7 · An NGO claims it | **My activity** as Community Food Link (sample). The tour claims the listing, which shows CLAIMED. | Acting as a sample NGO, the tour claims the listing. The app checks it is still open and records the claim in one all-or-nothing step, so two NGOs can never claim the same food. |
| 1:05–1:15 | 4 of 7 · Pickup and expired listings | **My activity** as the donor. The tour confirms pickup; the listing shows PICKED_UP. | Back as the donor, the tour confirms the food was collected, and the listing now shows PICKED_UP. |
| 1:15–1:25 | 4 of 7 (continued) | **Listings**, scrolled to the two EXPIRED sample listings at the end. | On the listings page, food whose pickup time has passed is marked EXPIRED and sorted last, after food that can still be claimed. |
| 1:25–1:50 | 5 of 7 · The dashboard counts rescued food | **Dashboard**. At 1280×800 “kg picked up” and “kg claimed, awaiting pickup” are both on screen; at 639 px and narrower only “kg picked up” is, because the second card is four cards further down. | “kg picked up” is the food actually rescued, and it now includes this tour’s listing. “kg claimed, awaiting pickup” is food an NGO has claimed but not collected, so it is not counted yet. |
| 1:50–2:10 | 6 of 7 · A claim-likelihood estimate | **Model**, scrolled to the accuracy, baseline and synthetic-data note. The page rounds the figures to 64.2% and 55.2%. | A small model estimates how likely a listing is to be claimed: 64.17% correct on held-out rows, against a 55.21% majority-class baseline. It was trained only on synthetic data, so it makes no real-world accuracy claim. |
| 2:10–2:30 | 7 of 7 · How it was built and tested | **About**, scrolled to the AI disclosure. | SecondServe is built with Next.js and Prisma, and its test runs are logged in TESTING.md. Codex and Kiro generated code in small reviewed steps and Claude helped with review and docs, as the AI disclosure on this page says. |
| 2:30 | Walkthrough complete | The panel stays on About. Stop recording, then press Esc. | Press Esc to remove only its sample listing and claim and return to Home. |

The captions come from `lib/guided-demo-steps.ts`, and the model figures from `lib/model.json`; if either changes, update this table.

## Screenshots

Each step's first view, captured from record mode on the local production build:

| Step | 1280×800 | 360×800 |
|---|---|---|
| 1 | [tour-1-1280.png](screenshots/tour-1-1280.png) | [tour-1-360.png](screenshots/tour-1-360.png) |
| 2 | [tour-2-1280.png](screenshots/tour-2-1280.png) | [tour-2-360.png](screenshots/tour-2-360.png) |
| 3 | [tour-3-1280.png](screenshots/tour-3-1280.png) | [tour-3-360.png](screenshots/tour-3-360.png) |
| 4 | [tour-4-1280.png](screenshots/tour-4-1280.png) | [tour-4-360.png](screenshots/tour-4-360.png) |
| 5 | [tour-5-1280.png](screenshots/tour-5-1280.png) | [tour-5-360.png](screenshots/tour-5-360.png) |
| 6 | [tour-6-1280.png](screenshots/tour-6-1280.png) | [tour-6-360.png](screenshots/tour-6-360.png) |
| 7 | [tour-7-1280.png](screenshots/tour-7-1280.png) | [tour-7-360.png](screenshots/tour-7-360.png) |

## Manual mode

For live presenting or checking, select **Start guided demo** on Home. The same 7 steps move only with **Back** and **Next** (step 4 has two views), and **Finish** after step 7 leads to **Walkthrough complete**. Going back switches the acting identity where needed but does not undo the claim or pickup. **×** ends the tour at any step, and **Reset demo** is always shown.

If a tour is abandoned without Esc or ×, **Reset demo data** removes its listing and claim. Starting a new tour also removes an abandoned tour from that browser and any tour data older than 30 minutes, and an older tour page cannot act on the replacement. A manual tour left open for more than 30 minutes can therefore be removed when someone else starts a tour on the shared demo.

## If the host is waking

Keep the recorder off until the panel shows step 1, paused. If the demo still has not loaded after about a minute, do not imitate a live interaction or substitute invented figures; stop the take and retry when the demo is available. A slow page only lengthens its step, because the timer waits for the page; if the run would pass 3:00, record a new take rather than skipping steps.

## Not checked

The tour was checked in headless Chromium (Playwright) on the local production build at 1280×800, 639×800, 412×915 and 360×800, with `npx tsx scripts/tour-check.ts`. It has not been checked on real phones, in Safari or Firefox, on the hosted demo, or in a real screen recording.
