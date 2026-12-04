# SecondServe demo script (2:30)

**Hard stop:** 3:00. This run sheet targets 2:30 and uses the self-running guided demo, which has eight 16-second scenes (at least 2:08 total, plus page loading).

## Before recording

1. Open the live demo early so the free host has time to wake.
2. On the Home page, use the footer’s **Reset demo data** button and confirm. Wait for the “Demo data reset to the sample starting state.” notice. Do this before the take; the reset has a 30-second per-process cooldown.
3. Start at Home. Keep the sample label and acting-as identity visible where possible. Do not start the tour until the opening narration is ready; it advances automatically.

## Timeline and narration

| Time | Click path and on-screen action | Narration |
|---|---|---|
| 0:00–0:10 | Home. Introduce the problem and live sample counters. Click **Run 2-minute guided demo** when ready. | “SecondServe demonstrates how a campus canteen and a nearby NGO could coordinate a food pickup. This walkthrough uses sample data.” |
| 0:10–0:42 | The tour opens **Listings**. Scenes 1–2 show the new **Guided demo: canteen lunch trays (sample)** card and its likelihood estimate. | “A sample donor posts 12.5 kg of cooked meals. The listing gives the food type, quantity, pickup location, and deadline. Its claim-likelihood bar comes from synthetic training data, so it is an estimate—not a real-world prediction.” |
| 0:42–1:14 | The tour selects the sample NGO and opens **My activity**. Scenes 3–4 show the claim and CLAIMED status. | “The app checks the acting organization’s NGO role and that the listing is still open. It records one claim for the listing, so another organization cannot claim it at the same time.” |
| 1:14–1:30 | The tour switches back to the listing’s owning donor through the acting identity, then shows the My activity page update to PICKED_UP. | “Only the donor that owns the listing can confirm pickup. The app records the pickup status and time.” |
| 1:30–2:02 | The tour opens **Dashboard**. Scenes 6–7 show picked-up kilograms and metric definitions. | “The dashboard includes the tour’s 12.5 kg in its sample pickup total. Rescue rate compares picked-up kilograms with listings that reached a final outcome. Meals equivalent is an assumption, not a measurement.” |
| 2:02–2:15 | Scene 8 explains the sample-data and synthetic-model limits. | “A U.S. university survey reported labor and liability barriers to donation; that is context, not local validation. This prototype uses sample records and a synthetic predictor.” |
| 2:15–2:30 | When **Walkthrough complete** appears, click the red **X**. End on Home after it cleans up the temporary listing and restores the previous acting identity. | “Similar listing platforms already exist. SecondServe focuses on traceable claim-to-pickup outcomes; it does not claim measured impact or to be first.” |

If a tour is abandoned before the red **X** is used, **Reset demo data** removes its listing and claim. Starting a new tour also removes an abandoned tour from that browser and any tour data older than 30 minutes; an older tour page cannot act on the replacement tour.

## If the host is waking

The hosted free service may take about a minute on first load. Wait for it to respond and keep the opening narration/title card on screen. If it still has not loaded after about a minute, do not imitate a live interaction or substitute invented figures; stop the take and retry when the demo is available. If a route transition takes longer than the remaining recording time, let the tour finish and record a new take rather than speeding through the captions.
