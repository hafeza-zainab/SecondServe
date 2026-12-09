import "./helpers/require-test-db";
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { prisma } from "../lib/db";
import { resetDemoData } from "../lib/demo";
import { buildSeedData, seedDemoData } from "../prisma/seed";
import { resolveActingOrganization } from "../lib/acting-as-selection";
import { CLAIMED, EXPIRED, OPEN, PICKED_UP, ROLES, UNCOLLECTED } from "../lib/constants";
import { calculateImpactMetrics } from "../lib/metrics";
import {
  createGuidedDemoListing,
  finishGuidedDemo,
  GUIDED_DEMO_LOCATION,
  GUIDED_DEMO_TITLE,
  isCurrentGuidedDemoToken,
  removeGuidedDemoListing,
  startGuidedDemoListing
} from "../lib/services/guided-demo";
import {
  claimListing,
  clearListingCreationLimits,
  createListing as createListingService,
  expireOverdueListings,
  ListingServiceError,
  markPickedUp
} from "../lib/services/listings";

async function clearDatabase() {
  await prisma.claim.deleteMany();
  await prisma.listing.deleteMany();
  await prisma.organization.deleteMany();
}

async function createOrganization(role: string) {
  return prisma.organization.create({
    data: { name: `Service test ${role} (sample)`, role, area: "Test area" }
  });
}

async function createListing(
  donorId: string,
  status: string,
  pickupEnd = new Date(Date.now() + 60 * 60 * 1000)
) {
  return prisma.listing.create({
    data: {
      donorId,
      title: `Service test listing ${status} (sample)`,
      foodType: "Produce",
      quantityKg: 10,
      pickupStart: new Date(Date.now() + 15 * 60 * 1000),
      pickupEnd,
      locationText: "Service test location",
      status
    }
  });
}

function istLocalValue(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${value.year}-${value.month}-${value.day}T${value.hour}:${value.minute}`;
}

function createInput(overrides: Partial<Parameters<typeof createListingService>[0]> = {}) {
  const start = new Date(Date.now() + 30 * 60 * 1000);
  const end = new Date(Date.now() + 60 * 60 * 1000);
  return {
    title: "Limit test food (sample)",
    foodType: "Produce",
    quantityKg: "10",
    pickupStart: istLocalValue(start),
    pickupEnd: istLocalValue(end),
    locationText: "Limit test location (sample)",
    ...overrides
  };
}

async function rejectsWithCode(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof ListingServiceError);
    assert.equal(error.code, code);
    return true;
  });
}

beforeEach(clearDatabase);
beforeEach(clearListingCreationLimits);
after(async () => {
  await clearDatabase();
  await prisma.$disconnect();
});

test("createListing accepts an 80-character title and rejects 81 characters", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const accepted = await createListingService(
    createInput({ title: "t".repeat(80) }),
    donor.id
  );
  assert.equal(accepted.title.length, 80);
  await rejectsWithCode(
    createListingService(createInput({ title: "t".repeat(81) }), donor.id),
    "titleTooLong"
  );
});

test("createListing accepts a 120-character location and rejects 121 characters", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const accepted = await createListingService(
    createInput({ locationText: "l".repeat(120) }),
    donor.id
  );
  assert.equal(accepted.locationText.length, 120);
  await rejectsWithCode(
    createListingService(createInput({ locationText: "l".repeat(121) }), donor.id),
    "locationTooLong"
  );
});

test("createListing accepts 0.1 and 500 kg and rejects values outside the range", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  assert.equal(
    (await createListingService(createInput({ quantityKg: "0.1" }), donor.id)).quantityKg,
    0.1
  );
  assert.equal(
    (await createListingService(createInput({ quantityKg: "500" }), donor.id)).quantityKg,
    500
  );
  await rejectsWithCode(
    createListingService(createInput({ quantityKg: "0.099" }), donor.id),
    "quantityRange"
  );
  await rejectsWithCode(
    createListingService(createInput({ quantityKg: "500.01" }), donor.id),
    "quantityRange"
  );
});

test("createListing accepts a pickup end inside 14 days and rejects one beyond", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const inside = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000 - 60 * 60 * 1000);
  const accepted = await createListingService(
    createInput({ pickupEnd: istLocalValue(inside) }),
    donor.id
  );
  assert.ok(accepted.pickupEnd.getTime() - Date.now() <= 14 * 24 * 60 * 60 * 1000);

  const outside = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000 + 60 * 60 * 1000);
  await rejectsWithCode(
    createListingService(createInput({ pickupEnd: istLocalValue(outside) }), donor.id),
    "deadlineTooFar"
  );
});

test("createListing rejects invalid food, quantity, and datetime input", async () => {
  const donor = await createOrganization(ROLES.DONOR);

  await rejectsWithCode(
    createListingService(createInput({ foodType: "Unlisted food" }), donor.id),
    "foodType"
  );
  await rejectsWithCode(
    createListingService(createInput({ quantityKg: "not-a-number" }), donor.id),
    "quantityRange"
  );
  await rejectsWithCode(
    createListingService(createInput({ quantityKg: "1".repeat(100) }), donor.id),
    "quantityRange"
  );
  await rejectsWithCode(
    createListingService(createInput({ pickupStart: "not-a-date" }), donor.id),
    "date"
  );
  await rejectsWithCode(
    createListingService(createInput({ pickupEnd: "2".repeat(24) }), donor.id),
    "date"
  );

  assert.equal(await prisma.listing.count(), 0);
});

test("createListing rejects reversed and already elapsed pickup windows", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const reversedStart = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const reversedEnd = new Date(Date.now() + 60 * 60 * 1000);
  await rejectsWithCode(
    createListingService(createInput({
      pickupStart: istLocalValue(reversedStart),
      pickupEnd: istLocalValue(reversedEnd)
    }), donor.id),
    "order"
  );

  const elapsedStart = new Date(Date.now() - 2 * 60 * 60 * 1000);
  const elapsedEnd = new Date(Date.now() - 60 * 60 * 1000);
  await rejectsWithCode(
    createListingService(createInput({
      pickupStart: istLocalValue(elapsedStart),
      pickupEnd: istLocalValue(elapsedEnd)
    }), donor.id),
    "future"
  );
  assert.equal(await prisma.listing.count(), 0);
});

test("a listing can be claimed once and the duplicate creates no second claim", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const ngo = await createOrganization(ROLES.NGO);
  const listing = await createListing(donor.id, OPEN);

  assert.equal(await claimListing(listing.id, ngo.id), "Claimed");
  assert.equal(
    await claimListing(listing.id, ngo.id),
    "Already claimed or expired"
  );
  assert.equal(await prisma.claim.count({ where: { listingId: listing.id } }), 1);
  const saved = await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } });
  assert.equal(saved.status, CLAIMED);
});

test("a claim on an expired listing is rejected", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const ngo = await createOrganization(ROLES.NGO);
  const listing = await createListing(
    donor.id,
    EXPIRED,
    new Date(Date.now() - 60 * 60 * 1000)
  );

  assert.equal(
    await claimListing(listing.id, ngo.id),
    "Already claimed or expired"
  );
  assert.equal(await prisma.claim.count({ where: { listingId: listing.id } }), 0);
});

test("a DONOR acting identity cannot claim a listing", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const listing = await createListing(donor.id, OPEN);

  assert.equal(await claimListing(listing.id, donor.id), "Invalid NGO");
  assert.equal(await prisma.claim.count({ where: { listingId: listing.id } }), 0);
  const saved = await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } });
  assert.equal(saved.status, OPEN);
});

test("a claim rejects missing or unknown acting organization IDs", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const listing = await createListing(donor.id, OPEN);

  assert.equal(await claimListing(listing.id, null), "Invalid NGO");
  assert.equal(await claimListing(listing.id, "unknown-organization-id"), "Invalid NGO");
  assert.equal(await prisma.claim.count({ where: { listingId: listing.id } }), 0);
});

test("a claim rejects oversized listing and acting organization IDs", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const ngo = await createOrganization(ROLES.NGO);
  const listing = await createListing(donor.id, OPEN);

  assert.equal(await claimListing("l".repeat(65), ngo.id), "Invalid NGO");
  assert.equal(await claimListing(listing.id, "o".repeat(65)), "Invalid NGO");
  assert.equal(await prisma.claim.count({ where: { listingId: listing.id } }), 0);
});

test("markPickedUp sets status and pickedUpAt once and rejects a repeat", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const ngo = await createOrganization(ROLES.NGO);
  const listing = await createListing(donor.id, CLAIMED);
  await prisma.claim.create({ data: { listingId: listing.id, ngoId: ngo.id } });

  assert.equal(await markPickedUp(listing.id, donor.id), "Picked up");
  const firstRead = await prisma.listing.findUniqueOrThrow({
    where: { id: listing.id },
    include: { claim: true }
  });
  assert.equal(firstRead.status, PICKED_UP);
  assert.ok(firstRead.claim?.pickedUpAt instanceof Date);

  assert.equal(
    await markPickedUp(listing.id, donor.id),
    "Already picked up or not claimed"
  );
  const secondRead = await prisma.claim.findUniqueOrThrow({
    where: { listingId: listing.id }
  });
  assert.equal(secondRead.pickedUpAt?.getTime(), firstRead.claim.pickedUpAt.getTime());
});

test("markPickedUp rejects an UNCOLLECTED listing and preserves its claim", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const ngo = await createOrganization(ROLES.NGO);
  const listing = await createListing(donor.id, UNCOLLECTED);
  await prisma.claim.create({ data: { listingId: listing.id, ngoId: ngo.id } });

  assert.equal(
    await markPickedUp(listing.id, donor.id),
    "Already picked up or not claimed"
  );
  const saved = await prisma.listing.findUniqueOrThrow({
    where: { id: listing.id },
    include: { claim: true }
  });
  assert.equal(saved.status, UNCOLLECTED);
  assert.ok(saved.claim);
  assert.equal(saved.claim.pickedUpAt, null);
});

test("a pickup attempt expires a claim more than two hours overdue before pickup", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const ngo = await createOrganization(ROLES.NGO);
  const listing = await createListing(
    donor.id,
    CLAIMED,
    new Date(Date.now() - 2 * 60 * 60 * 1000 - 1)
  );
  await prisma.claim.create({ data: { listingId: listing.id, ngoId: ngo.id } });

  assert.equal(
    await markPickedUp(listing.id, donor.id),
    "Already picked up or not claimed"
  );
  const saved = await prisma.listing.findUniqueOrThrow({
    where: { id: listing.id },
    include: { claim: true }
  });
  assert.equal(saved.status, UNCOLLECTED);
  assert.ok(saved.claim);
  assert.equal(saved.claim.pickedUpAt, null);
});

test("a non-owning DONOR cannot mark another organization's claim picked up", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const otherDonor = await prisma.organization.create({
    data: { name: "Other service donor (sample)", role: ROLES.DONOR, area: "Test area" }
  });
  const ngo = await createOrganization(ROLES.NGO);
  const listing = await createListing(donor.id, CLAIMED);
  await prisma.claim.create({ data: { listingId: listing.id, ngoId: ngo.id } });

  assert.equal(await markPickedUp(listing.id, otherDonor.id), "Not owner");
  const unchanged = await prisma.listing.findUniqueOrThrow({
    where: { id: listing.id },
    include: { claim: true }
  });
  assert.equal(unchanged.status, CLAIMED);
  assert.equal(unchanged.claim?.pickedUpAt, null);
});

test("an NGO cannot mark a donor listing picked up", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const ngo = await createOrganization(ROLES.NGO);
  const listing = await createListing(donor.id, CLAIMED);
  await prisma.claim.create({ data: { listingId: listing.id, ngoId: ngo.id } });

  assert.equal(await markPickedUp(listing.id, ngo.id), "Not owner");
  const unchanged = await prisma.listing.findUniqueOrThrow({
    where: { id: listing.id },
    include: { claim: true }
  });
  assert.equal(unchanged.status, CLAIMED);
  assert.equal(unchanged.claim?.pickedUpAt, null);
});

test("pickup rejects missing or unknown acting organization IDs", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const ngo = await createOrganization(ROLES.NGO);
  const listing = await createListing(donor.id, CLAIMED);
  await prisma.claim.create({ data: { listingId: listing.id, ngoId: ngo.id } });

  assert.equal(await markPickedUp(listing.id, null), "Not owner");
  assert.equal(await markPickedUp(listing.id, "unknown-organization-id"), "Not owner");
  const unchanged = await prisma.listing.findUniqueOrThrow({
    where: { id: listing.id },
    include: { claim: true }
  });
  assert.equal(unchanged.status, CLAIMED);
  assert.equal(unchanged.claim?.pickedUpAt, null);
});

test("pickup rejects oversized listing and acting organization IDs", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const ngo = await createOrganization(ROLES.NGO);
  const listing = await createListing(donor.id, CLAIMED);
  await prisma.claim.create({ data: { listingId: listing.id, ngoId: ngo.id } });

  assert.equal(await markPickedUp("l".repeat(65), donor.id), "Not owner");
  assert.equal(await markPickedUp(listing.id, "o".repeat(65)), "Not owner");
  const unchanged = await prisma.listing.findUniqueOrThrow({
    where: { id: listing.id },
    include: { claim: true }
  });
  assert.equal(unchanged.status, CLAIMED);
  assert.equal(unchanged.claim?.pickedUpAt, null);
});

test("expiry flips only overdue OPEN listings", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const now = new Date("2026-11-13T12:00:00.000Z");
  const overdueOpen = await createListing(
    donor.id,
    OPEN,
    new Date(now.getTime() - 1000)
  );
  const futureOpen = await createListing(
    donor.id,
    OPEN,
    new Date(now.getTime() + 60 * 60 * 1000)
  );
  const overdueClaimed = await createListing(
    donor.id,
    CLAIMED,
    new Date(now.getTime() - 1000)
  );
  const alreadyExpired = await createListing(
    donor.id,
    EXPIRED,
    new Date(now.getTime() - 1000)
  );

  assert.equal(await expireOverdueListings(now), 1);
  const rows = await prisma.listing.findMany({
    where: { id: { in: [overdueOpen.id, futureOpen.id, overdueClaimed.id, alreadyExpired.id] } },
    select: { id: true, status: true }
  });
  const statusById = new Map(rows.map((row) => [row.id, row.status]));
  assert.equal(statusById.get(overdueOpen.id), EXPIRED);
  assert.equal(statusById.get(futureOpen.id), OPEN);
  assert.equal(statusById.get(overdueClaimed.id), CLAIMED);
  assert.equal(statusById.get(alreadyExpired.id), EXPIRED);
});

test("expiry marks claimed listings UNCOLLECTED only more than two hours after pickupEnd", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  const ngo = await createOrganization(ROLES.NGO);
  const now = new Date("2026-11-13T12:00:00.000Z");
  const exactBoundary = await createListing(
    donor.id,
    CLAIMED,
    new Date(now.getTime() - 2 * 60 * 60 * 1000)
  );
  const beyondBoundary = await createListing(
    donor.id,
    CLAIMED,
    new Date(now.getTime() - 2 * 60 * 60 * 1000 - 1)
  );
  await prisma.claim.create({ data: { listingId: exactBoundary.id, ngoId: ngo.id } });
  await prisma.claim.create({ data: { listingId: beyondBoundary.id, ngoId: ngo.id } });

  assert.equal(await expireOverdueListings(now), 1);
  const saved = await prisma.listing.findMany({
    where: { id: { in: [exactBoundary.id, beyondBoundary.id] } },
    include: { claim: true }
  });
  const byId = new Map(saved.map((listing) => [listing.id, listing]));
  assert.equal(byId.get(exactBoundary.id)?.status, CLAIMED);
  assert.equal(byId.get(beyondBoundary.id)?.status, UNCOLLECTED);
  assert.ok(byId.get(exactBoundary.id)?.claim);
  assert.ok(byId.get(beyondBoundary.id)?.claim);
});

test("resetDemoData removes judge rows and restores the seeded dataset", async () => {
  const judgeDonor = await prisma.organization.create({
    data: { name: "Judge-created donor (sample)", role: ROLES.DONOR, area: "Test area" }
  });
  const judgeNgo = await prisma.organization.create({
    data: { name: "Judge-created NGO (sample)", role: ROLES.NGO, area: "Test area" }
  });
  const judgeListing = await createListing(judgeDonor.id, CLAIMED);
  await prisma.claim.create({ data: { listingId: judgeListing.id, ngoId: judgeNgo.id } });

  await resetDemoData();

  assert.equal(await prisma.organization.count(), 5);
  assert.equal(await prisma.listing.count(), 19);
  assert.equal(await prisma.claim.count(), 14);
  assert.equal(
    await prisma.organization.count({ where: { name: { startsWith: "Judge-created" } } }),
    0
  );
  assert.equal(
    await prisma.listing.count({ where: { title: { startsWith: "Service test listing" } } }),
    0
  );

  const openListings = await prisma.listing.findMany({
    where: { status: OPEN },
    select: { pickupEnd: true }
  });
  assert.equal(openListings.length, 3);
  for (const listing of openListings) {
    const hoursAhead = (listing.pickupEnd.getTime() - Date.now()) / (60 * 60 * 1000);
    assert.ok(hoursAhead >= 4 && hoursAhead <= 30, `deadline was ${hoursAhead} hours ahead`);
  }
});

test("resetDemoData rolls back deletes when reseeding fails", async () => {
  await seedDemoData();
  const before = {
    organizations: await prisma.organization.count(),
    listings: await prisma.listing.count(),
    claims: await prisma.claim.count()
  };

  await assert.rejects(
    resetDemoData(async () => {
      throw new Error("forced seed failure");
    }),
    /forced seed failure/
  );

  assert.deepEqual({
    organizations: await prisma.organization.count(),
    listings: await prisma.listing.count(),
    claims: await prisma.claim.count()
  }, before);
});

test("a missing or stale acting organization falls back to a sample donor", async () => {
  await seedDemoData();
  const sampleDonors = await prisma.organization.findMany({
    where: { role: ROLES.DONOR },
    orderBy: [{ createdAt: "asc" }, { name: "asc" }],
    select: { id: true, name: true, role: true }
  });

  const fallback = resolveActingOrganization(null, sampleDonors);
  assert.ok(fallback);
  assert.equal(fallback.role, ROLES.DONOR);
  assert.ok(fallback.name.endsWith("(sample)"));
});

test("the home Try the demo flow posts, claims, confirms pickup, and resets", async () => {
  await seedDemoData();
  const [donor, otherDonor, ngo] = await Promise.all([
    prisma.organization.findFirstOrThrow({ where: { name: "Greenfield Canteen (sample)" } }),
    prisma.organization.findFirstOrThrow({ where: { name: "Sunrise Hostel Mess (sample)" } }),
    prisma.organization.findFirstOrThrow({ where: { name: "Community Food Link (sample)" } })
  ]);

  async function dashboardSnapshot() {
    const [listings, claims] = await Promise.all([
      prisma.listing.findMany({ select: { status: true, quantityKg: true, createdAt: true } }),
      prisma.claim.findMany({
        select: {
          claimedAt: true,
          pickedUpAt: true,
          listing: { select: { status: true, quantityKg: true, createdAt: true } }
        }
      })
    ]);
    return { metrics: calculateImpactMetrics(listings, claims), claims: claims.length };
  }

  const beforePost = await dashboardSnapshot();
  const quantityKg = 6.25;
  const listing = await createListingService(
    createInput({
      title: "Judge walkthrough meal boxes (sample)",
      quantityKg: String(quantityKg),
      locationText: "Test campus kitchen (sample)"
    }),
    donor.id
  );

  assert.equal(await claimListing(listing.id, ngo.id), "Claimed");
  const afterClaim = await dashboardSnapshot();
  assert.equal(afterClaim.claims, beforePost.claims + 1);
  assert.equal(afterClaim.metrics.claimedKg - beforePost.metrics.claimedKg, quantityKg);
  assert.equal(await markPickedUp(listing.id, otherDonor.id), "Not owner");
  assert.equal(await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } }).then((row) => row.status), CLAIMED);

  assert.equal(await markPickedUp(listing.id, donor.id), "Picked up");
  const afterPickup = await dashboardSnapshot();
  assert.equal(afterPickup.metrics.pickedUpKg - afterClaim.metrics.pickedUpKg, quantityKg);
  assert.equal(afterClaim.metrics.claimedKg - afterPickup.metrics.claimedKg, quantityKg);
  assert.ok((await prisma.claim.findUniqueOrThrow({ where: { listingId: listing.id } })).pickedUpAt);

  await resetDemoData();
  assert.equal(await prisma.organization.count(), 5);
  assert.equal(await prisma.listing.count(), 19);
  assert.equal(await prisma.claim.count(), 14);
  assert.equal(await prisma.listing.findUnique({ where: { id: listing.id } }), null);
});

test("a finished guided tour restores the original counts and dashboard metrics", async () => {
  await seedDemoData();
  const [donor, ngo] = await Promise.all([
    prisma.organization.findFirstOrThrow({ where: { name: "Greenfield Canteen (sample)" } }),
    prisma.organization.findFirstOrThrow({ where: { name: "Community Food Link (sample)" } })
  ]);

  async function snapshot() {
    const [organizations, listings, claims, listingRows, claimRows] = await Promise.all([
      prisma.organization.count(),
      prisma.listing.count(),
      prisma.claim.count(),
      prisma.listing.findMany({ select: { status: true, quantityKg: true, createdAt: true } }),
      prisma.claim.findMany({
        select: {
          claimedAt: true,
          pickedUpAt: true,
          listing: { select: { status: true, quantityKg: true, createdAt: true } }
        }
      })
    ]);
    return {
      organizations,
      listings,
      claims,
      metrics: calculateImpactMetrics(listingRows, claimRows, new Date("2026-11-16T12:00:00Z"))
    };
  }

  const before = await snapshot();
  const tourListing = await createGuidedDemoListing(donor.id);
  assert.equal(await claimListing(tourListing.id, ngo.id), "Claimed");
  assert.equal(await markPickedUp(tourListing.id, donor.id), "Picked up");
  assert.equal(await removeGuidedDemoListing(tourListing.id), true);
  assert.deepEqual(await snapshot(), before);
});

test("reset removes an abandoned guided tour and restores seed counts", async () => {
  await seedDemoData();
  const [donor, ngo] = await Promise.all([
    prisma.organization.findFirstOrThrow({ where: { name: "Greenfield Canteen (sample)" } }),
    prisma.organization.findFirstOrThrow({ where: { name: "Community Food Link (sample)" } })
  ]);
  const seededListing = await prisma.listing.findFirstOrThrow({ where: { status: PICKED_UP } });
  const tourListing = await createGuidedDemoListing(donor.id);
  assert.equal(await claimListing(tourListing.id, ngo.id), "Claimed");
  assert.equal(await removeGuidedDemoListing(seededListing.id), false);
  assert.ok(await prisma.listing.findUnique({ where: { id: seededListing.id } }));

  await resetDemoData();

  assert.equal(await prisma.organization.count(), 5);
  assert.equal(await prisma.listing.count(), 19);
  assert.equal(await prisma.claim.count(), 14);
  assert.equal(await prisma.listing.findUnique({ where: { id: tourListing.id } }), null);
});

test("starting a replacement tour removes only the abandoned tour data", async () => {
  await seedDemoData();
  const [donor, ngo] = await Promise.all([
    prisma.organization.findFirstOrThrow({ where: { name: "Greenfield Canteen (sample)" } }),
    prisma.organization.findFirstOrThrow({ where: { name: "Community Food Link (sample)" } })
  ]);
  const abandoned = await createGuidedDemoListing(donor.id);
  assert.equal(await claimListing(abandoned.id, ngo.id), "Claimed");

  const replacement = await startGuidedDemoListing(donor.id, abandoned.id);

  assert.equal(await prisma.listing.findUnique({ where: { id: abandoned.id } }), null);
  assert.equal(await prisma.claim.findUnique({ where: { listingId: abandoned.id } }), null);
  assert.equal((await prisma.listing.findUniqueOrThrow({ where: { id: replacement.id } })).status, OPEN);
  assert.equal(await prisma.organization.count(), 5);
  assert.equal(await prisma.listing.count(), 20);
  assert.equal(await prisma.claim.count(), 14);
  assert.equal(await removeGuidedDemoListing(replacement.id), true);
  assert.equal(await prisma.listing.count(), 19);
  assert.equal(await prisma.claim.count(), 14);
});

test("another donor cannot confirm a guided tour pickup", async () => {
  await seedDemoData();
  const [donor, otherDonor, ngo] = await Promise.all([
    prisma.organization.findFirstOrThrow({ where: { name: "Greenfield Canteen (sample)" } }),
    prisma.organization.findFirstOrThrow({ where: { name: "Sunrise Hostel Mess (sample)" } }),
    prisma.organization.findFirstOrThrow({ where: { name: "Community Food Link (sample)" } })
  ]);
  const tourListing = await createGuidedDemoListing(donor.id);
  assert.equal(await claimListing(tourListing.id, ngo.id), "Claimed");

  assert.equal(await markPickedUp(tourListing.id, otherDonor.id), "Not owner");
  assert.equal((await prisma.listing.findUniqueOrThrow({ where: { id: tourListing.id } })).status, CLAIMED);
  assert.equal(await removeGuidedDemoListing(tourListing.id), true);
});

test("a stale guided-tour token cannot act on the replacement tour", () => {
  assert.equal(isCurrentGuidedDemoToken("new-tour-token", "old-tour-token"), false);
  assert.equal(isCurrentGuidedDemoToken("new-tour-token", "new-tour-token"), true);
});

async function backdateListing(listingId: string, minutesAgo: number) {
  await prisma.listing.update({
    where: { id: listingId },
    data: { createdAt: new Date(Date.now() - minutesAgo * 60_000) }
  });
}

test("starting a guided tour removes only tour rows older than 30 minutes", async () => {
  await seedDemoData();
  const [donor, ngo] = await Promise.all([
    prisma.organization.findFirstOrThrow({ where: { name: "Greenfield Canteen (sample)" } }),
    prisma.organization.findFirstOrThrow({ where: { name: "Community Food Link (sample)" } })
  ]);
  const realDonor = await prisma.organization.create({
    data: { name: "Unlabelled donor", role: ROLES.DONOR, area: "Test area" }
  });
  const staleTour = await createGuidedDemoListing(donor.id);
  assert.equal(await claimListing(staleTour.id, ngo.id), "Claimed");
  await backdateListing(staleTour.id, 31);
  const runningTour = await createGuidedDemoListing(donor.id);
  await backdateListing(runningTour.id, 29);
  const oldLookalikes = await Promise.all([
    [GUIDED_DEMO_TITLE, "Greenfield Canteen, Main Street", donor.id],
    [GUIDED_DEMO_TITLE.toLowerCase(), GUIDED_DEMO_LOCATION, donor.id],
    [GUIDED_DEMO_TITLE, GUIDED_DEMO_LOCATION, realDonor.id],
    // The title used before the "Guided demo:" prefix is not tour data any more.
    ["Canteen lunch trays (sample)", GUIDED_DEMO_LOCATION, donor.id]
  ].map(([title, locationText, donorId]) => prisma.listing.create({
    data: {
      donorId,
      title,
      foodType: "Cooked meals",
      quantityKg: 12.5,
      pickupStart: new Date(Date.now() + 5 * 60_000),
      pickupEnd: new Date(Date.now() + 60 * 60_000),
      locationText,
      status: OPEN,
      createdAt: new Date(Date.now() - 2 * 60 * 60_000)
    }
  })));

  const nextTour = await startGuidedDemoListing(donor.id);

  assert.equal(nextTour.title, "Guided demo: canteen lunch trays (sample)");
  assert.equal(await prisma.listing.findUnique({ where: { id: staleTour.id } }), null);
  assert.equal(await prisma.claim.findUnique({ where: { listingId: staleTour.id } }), null);
  for (const kept of [runningTour, nextTour, ...oldLookalikes]) {
    assert.ok(await prisma.listing.findUnique({ where: { id: kept.id } }), `${kept.title} was removed`);
  }
  assert.equal(await prisma.listing.count(), 19 + 2 + oldLookalikes.length);
  assert.equal(await prisma.claim.count(), 14);
});

test("finishing a guided tour twice or after a reset does not throw", async () => {
  await seedDemoData();
  const [donor, ngo] = await Promise.all([
    prisma.organization.findFirstOrThrow({ where: { name: "Greenfield Canteen (sample)" } }),
    prisma.organization.findFirstOrThrow({ where: { name: "Community Food Link (sample)" } })
  ]);
  const token = "tour-token";
  const tour = await createGuidedDemoListing(donor.id);
  assert.equal(await claimListing(tour.id, ngo.id), "Claimed");
  assert.equal(await markPickedUp(tour.id, donor.id), "Picked up");

  assert.deepEqual(await finishGuidedDemo(token, token, tour.id), { current: true, removed: true });
  // A repeated request can arrive before the browser has dropped the tour cookies.
  assert.deepEqual(await finishGuidedDemo(token, token, tour.id), { current: true, removed: false });
  assert.deepEqual(await finishGuidedDemo(undefined, token, undefined), { current: false, removed: false });
  assert.equal(await prisma.listing.count(), 19);
  assert.equal(await prisma.claim.count(), 14);

  const abandoned = await createGuidedDemoListing(donor.id);
  assert.equal(await claimListing(abandoned.id, ngo.id), "Claimed");
  await resetDemoData();
  assert.deepEqual(await finishGuidedDemo(token, token, abandoned.id), { current: true, removed: false });
  assert.equal(await prisma.organization.count(), 5);
  assert.equal(await prisma.listing.count(), 19);
  assert.equal(await prisma.claim.count(), 14);
});

test("finishing a guided tour never deletes non-tour rows", async () => {
  await seedDemoData();
  const [donor, ngo] = await Promise.all([
    prisma.organization.findFirstOrThrow({ where: { name: "Greenfield Canteen (sample)" } }),
    prisma.organization.findFirstOrThrow({ where: { name: "Community Food Link (sample)" } })
  ]);
  const seededListing = await prisma.listing.findFirstOrThrow({ where: { status: PICKED_UP } });
  const userListing = await createListingService(createInput({ title: GUIDED_DEMO_TITLE }), donor.id);
  const replacementTour = await createGuidedDemoListing(donor.id);
  assert.equal(await claimListing(replacementTour.id, ngo.id), "Claimed");

  // A stale or edited listing cookie that names a non-tour row removes nothing.
  for (const listingId of [seededListing.id, userListing.id, "x".repeat(65)]) {
    assert.deepEqual(await finishGuidedDemo("token", "token", listingId), { current: true, removed: false });
  }
  // Controls left over from a replaced tour cannot remove the new tour.
  assert.deepEqual(
    await finishGuidedDemo("new-tour-token", "old-tour-token", replacementTour.id),
    { current: false, removed: false }
  );

  assert.ok(await prisma.claim.findUnique({ where: { listingId: seededListing.id } }));
  assert.ok(await prisma.listing.findUnique({ where: { id: userListing.id } }));
  assert.ok(await prisma.claim.findUnique({ where: { listingId: replacementTour.id } }));
  assert.equal(await prisma.listing.count(), 21);
  assert.equal(await prisma.claim.count(), 15);
});

test("two full guided tour runs leave no duplicate or stale rows", async () => {
  await seedDemoData();
  const [donor, ngo] = await Promise.all([
    prisma.organization.findFirstOrThrow({ where: { name: "Greenfield Canteen (sample)" } }),
    prisma.organization.findFirstOrThrow({ where: { name: "Community Food Link (sample)" } })
  ]);

  async function rows() {
    const [organizations, listings, claims] = await Promise.all([
      prisma.organization.findMany({ select: { id: true }, orderBy: { id: "asc" } }),
      prisma.listing.findMany({ select: { id: true, status: true }, orderBy: { id: "asc" } }),
      prisma.claim.findMany({ select: { id: true, listingId: true, pickedUpAt: true }, orderBy: { id: "asc" } })
    ]);
    return { organizations, listings, claims };
  }

  const seeded = await rows();
  for (const run of [1, 2]) {
    const token = `tour-run-${run}`;
    // Steps 2 to 4 of the tour: post as the donor, claim as the NGO, confirm pickup as the donor.
    const tour = await startGuidedDemoListing(donor.id);
    assert.equal(await claimListing(tour.id, ngo.id), "Claimed");
    assert.equal(await markPickedUp(tour.id, donor.id), "Picked up");
    // A repeated claim or pickup on the tour listing changes nothing.
    assert.equal(await claimListing(tour.id, ngo.id), "Already claimed or expired");
    assert.equal(await markPickedUp(tour.id, donor.id), "Already picked up or not claimed");
    assert.equal(await prisma.listing.count({ where: { title: GUIDED_DEMO_TITLE } }), 1, `run ${run}: more than one tour listing`);
    assert.equal(await prisma.claim.count({ where: { listingId: tour.id } }), 1, `run ${run}: more than one tour claim`);

    // Esc or the close button finishes the run; finishing again removes nothing more.
    assert.deepEqual(await finishGuidedDemo(token, token, tour.id), { current: true, removed: true });
    assert.deepEqual(await finishGuidedDemo(token, token, tour.id), { current: true, removed: false });
    assert.deepEqual(await rows(), seeded, `run ${run} left rows behind or changed seeded rows`);
  }
});

test("seed pickup totals do not depend on the IST time of day the seed runs", () => {
  const expectedTotals = [38, 6.5, 28.5, 0, 4.5, 23.5, 34.5];
  // 00:05 also covers the first 10 minutes after IST midnight.
  for (const istTime of ["00:05", "00:30", "03:00", "12:00", "23:30"]) {
    const now = new Date(`2026-12-04T${istTime}:00+05:30`);
    const { listings } = buildSeedData(now);
    const claims = listings.flatMap((listing) => listing.claim
      ? [{ claimedAt: listing.claim.claimedAt, pickedUpAt: listing.claim.pickedUpAt, listing }]
      : []);
    assert.equal(claims.length, 14);
    for (const claim of claims) {
      const label = `${claim.listing.title} at ${istTime} IST`;
      assert.ok(claim.listing.createdAt < claim.claimedAt, `${label}: created after its claim`);
      assert.ok(claim.claimedAt <= now, `${label}: claimed in the future`);
      if (claim.pickedUpAt) {
        assert.ok(claim.claimedAt < claim.pickedUpAt, `${label}: picked up before its claim`);
        assert.ok(claim.pickedUpAt <= now, `${label}: picked up in the future`);
      }
    }
    const { pickedUpByDay } = calculateImpactMetrics(listings, claims, now);
    assert.deepEqual(pickedUpByDay.map(({ quantityKg }) => quantityKg), expectedTotals, `daily totals at ${istTime} IST`);
  }
});

test("user-created listing cap excludes the seeded rows and explains how to reset", async () => {
  await seedDemoData();
  const donor = await prisma.organization.findFirstOrThrow({ where: { role: ROLES.DONOR } });
  const now = Date.now();
  await prisma.listing.createMany({
    data: Array.from({ length: 150 }, (_, index) => ({
      donorId: donor.id,
      title: `User-created cap listing ${index}`,
      foodType: "Produce",
      quantityKg: 10,
      pickupStart: new Date(now + 30 * 60 * 1000),
      pickupEnd: new Date(now + 60 * 60 * 1000),
      locationText: "Cap test location",
      status: OPEN
    }))
  });

  await assert.rejects(
    createListingService(createInput(), donor.id),
    (error: unknown) => {
      assert.ok(error instanceof ListingServiceError);
      assert.equal(error.code, "userListingLimit");
      assert.match(error.message, /Press Reset demo data/);
      return true;
    }
  );
  assert.equal(await prisma.listing.count(), 169);
});

test("an identity can create at most 10 listings in 10 minutes", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  for (let index = 0; index < 10; index += 1) {
    await createListingService(createInput({ title: `Rate cap listing ${index}` }), donor.id);
  }

  await assert.rejects(
    createListingService(createInput({ title: "Rate cap listing 11" }), donor.id),
    (error: unknown) => {
      assert.ok(error instanceof ListingServiceError);
      assert.equal(error.code, "identityListingLimit");
      assert.match(error.message, /10 new listings in 10 minutes/);
      return true;
    }
  );
  assert.equal(await prisma.listing.count(), 10);
});

test("resetDemoData clears the per-identity listing limit", async () => {
  const donor = await createOrganization(ROLES.DONOR);
  for (let index = 0; index < 10; index += 1) {
    await createListingService(createInput({ title: `Before reset ${index}` }), donor.id);
  }

  await resetDemoData();
  await prisma.organization.create({
    data: { id: donor.id, name: "Restored identity (sample)", role: ROLES.DONOR, area: "Test area" }
  });
  const created = await createListingService(createInput({ title: "After reset" }), donor.id);
  assert.equal(created.title, "After reset");
});
