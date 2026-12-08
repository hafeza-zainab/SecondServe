import { prisma } from "../lib/db";
import type { Prisma } from "../generated/prisma/client";
import { CLAIMED, EXPIRED, OPEN, PICKED_UP, ROLES, UNCOLLECTED } from "../lib/constants";

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const TODAY_BUFFER_MS = 10 * 60 * 1000;

// The IST clock time hour:minute on the IST calendar day `daysAgo` days before `now`.
function istDayAt(now: Date, daysAgo: number, hour: number, minute = 0) {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(
    istNow.getUTCFullYear(),
    istNow.getUTCMonth(),
    istNow.getUTCDate() - daysAgo,
    hour,
    minute
  ) - IST_OFFSET_MS);
}

// Today's entries use their IST clock time or 10 minutes before `now`, whichever is
// earlier. They never move before today's IST midnight, so they always count
// towards today and are never in the future.
function earlierToday(now: Date, hour: number, minute = 0) {
  const latest = Math.max(istDayAt(now, 0, 0).getTime(), now.getTime() - TODAY_BUFFER_MS);
  return new Date(Math.min(istDayAt(now, 0, hour, minute).getTime(), latest));
}

function shiftHours(date: Date, hours: number) {
  return new Date(date.getTime() + hours * HOUR_MS);
}

export type SeedOrganizationKey = "canteen" | "hostelMess" | "caterer" | "foodLink" | "hopePantry";

export type SeedOrganization = {
  key: SeedOrganizationKey;
  name: string;
  role: string;
  area: string;
};

export type SeedListing = {
  donor: SeedOrganizationKey;
  createdAt: Date;
  title: string;
  foodType: string;
  quantityKg: number;
  pickupStart: Date;
  pickupEnd: Date;
  locationText: string;
  status: string;
  claim: { ngo: SeedOrganizationKey; claimedAt: Date; pickedUpAt: Date | null } | null;
};

const ORGANIZATIONS: readonly SeedOrganization[] = [
  { key: "canteen", name: "Greenfield Canteen (sample)", role: ROLES.DONOR, area: "Downtown" },
  { key: "hostelMess", name: "Sunrise Hostel Mess (sample)", role: ROLES.DONOR, area: "North Campus" },
  { key: "caterer", name: "Festive Table Catering (sample)", role: ROLES.DONOR, area: "Riverside" },
  { key: "foodLink", name: "Community Food Link (sample)", role: ROLES.NGO, area: "Downtown" },
  { key: "hopePantry", name: "Hope Pantry Network (sample)", role: ROLES.NGO, area: "North Campus" }
];

function samplePickupPoint(key: SeedOrganizationKey) {
  const organization = ORGANIZATIONS.find((candidate) => candidate.key === key);
  if (!organization) throw new Error(`Unknown sample organization: ${key}`);
  return `${organization.area} sample pickup point`;
}

// Builds the sample rows without touching the database. Every claim and pickup
// time sits at a fixed IST clock time on a day counted back from `now`, so the
// dashboard's seven-day pickup totals do not depend on when the seed runs. Each
// claimed listing's creation time and pickup window keep their previous offsets
// from its claim or pickup. OPEN, CLAIMED and EXPIRED pickup windows stay
// relative to `now` because they must stay in the future or the past.
export function buildSeedData(now: Date): { organizations: SeedOrganization[]; listings: SeedListing[] } {
  const hoursFromNow = (hours: number) => shiftHours(now, hours);
  const listings: SeedListing[] = [
    {
      donor: "canteen",
      createdAt: hoursFromNow(-24),
      title: "Rice and lentil curry (sample)",
      foodType: "Cooked meals",
      quantityKg: 18.5,
      pickupStart: hoursFromNow(2),
      pickupEnd: hoursFromNow(5),
      locationText: "Greenfield Canteen, Main Street",
      status: OPEN,
      claim: null
    },
    {
      donor: "hostelMess",
      createdAt: hoursFromNow(-24),
      title: "Vegetable biryani (sample)",
      foodType: "Cooked meals",
      quantityKg: 12,
      pickupStart: hoursFromNow(5),
      pickupEnd: hoursFromNow(7),
      locationText: "Sunrise Hostel Mess, North Campus",
      status: OPEN,
      claim: null
    },
    {
      donor: "caterer",
      createdAt: hoursFromNow(-24),
      title: "Assorted bakery bread (sample)",
      foodType: "Bakery",
      quantityKg: 8,
      pickupStart: hoursFromNow(24),
      pickupEnd: hoursFromNow(26),
      locationText: "Festive Table Kitchen, Riverside Road",
      status: OPEN,
      claim: null
    }
  ];

  const traysClaimedAt = earlierToday(now, 12, 45);
  listings.push({
    donor: "caterer",
    createdAt: shiftHours(traysClaimedAt, -23.5),
    title: "Vegetarian lunch trays (sample)",
    foodType: "Cooked meals",
    quantityKg: 24,
    pickupStart: hoursFromNow(1),
    pickupEnd: hoursFromNow(3),
    locationText: "Festive Table Kitchen, Riverside Road",
    status: CLAIMED,
    claim: { ngo: "hopePantry", claimedAt: traysClaimedAt, pickedUpAt: null }
  });

  const todayPickups = [
    { pickedUpAt: earlierToday(now, 13, 30), createdHoursBefore: 20, donor: "canteen", ngo: "foodLink", title: "Tomato pasta (sample)", quantityKg: 15.5, locationText: "Greenfield Canteen, Main Street" },
    { pickedUpAt: earlierToday(now, 11), createdHoursBefore: 18, donor: "hostelMess", ngo: "hopePantry", title: "Seasonal vegetables and rice (sample)", quantityKg: 19, locationText: "Sunrise Hostel Mess, North Campus" }
  ] as const;
  for (const pickup of todayPickups) {
    listings.push({
      donor: pickup.donor,
      createdAt: shiftHours(pickup.pickedUpAt, -pickup.createdHoursBefore),
      title: pickup.title,
      foodType: "Cooked meals",
      quantityKg: pickup.quantityKg,
      pickupStart: shiftHours(pickup.pickedUpAt, -1),
      pickupEnd: shiftHours(pickup.pickedUpAt, 1),
      locationText: pickup.locationText,
      status: PICKED_UP,
      claim: { ngo: pickup.ngo, claimedAt: shiftHours(pickup.pickedUpAt, -1), pickedUpAt: pickup.pickedUpAt }
    });
  }

  const pickedUpSamples = [
    { daysAgo: 1, hour: 12, donor: "canteen", ngo: "foodLink", title: "Lentil rice bowls", foodType: "Cooked meals", quantityKg: 9.5 },
    { daysAgo: 1, hour: 16, donor: "hostelMess", ngo: "hopePantry", title: "Vegetable curry trays", foodType: "Cooked meals", quantityKg: 14 },
    { daysAgo: 2, hour: 12, donor: "caterer", ngo: "foodLink", title: "Fresh bread baskets", foodType: "Bakery", quantityKg: 4.5 },
    { daysAgo: 4, hour: 12, donor: "canteen", ngo: "hopePantry", title: "Paneer rice meals", foodType: "Cooked meals", quantityKg: 17 },
    { daysAgo: 4, hour: 16, donor: "hostelMess", ngo: "foodLink", title: "Seasonal vegetable packs", foodType: "Produce", quantityKg: 11.5 },
    { daysAgo: 5, hour: 12, donor: "caterer", ngo: "hopePantry", title: "Pasta lunch portions", foodType: "Cooked meals", quantityKg: 6.5 },
    { daysAgo: 6, hour: 12, donor: "canteen", ngo: "foodLink", title: "Banana bread loaves", foodType: "Bakery", quantityKg: 5 },
    { daysAgo: 6, hour: 16, donor: "hostelMess", ngo: "hopePantry", title: "Chickpea meal portions", foodType: "Cooked meals", quantityKg: 33 }
  ] as const;
  for (const sample of pickedUpSamples) {
    const pickedUpAt = istDayAt(now, sample.daysAgo, sample.hour);
    listings.push({
      donor: sample.donor,
      createdAt: shiftHours(pickedUpAt, -16),
      title: `${sample.title} (sample)`,
      foodType: sample.foodType,
      quantityKg: sample.quantityKg,
      pickupStart: shiftHours(pickedUpAt, -6),
      pickupEnd: shiftHours(pickedUpAt, -2),
      locationText: samplePickupPoint(sample.donor),
      status: PICKED_UP,
      claim: { ngo: sample.ngo, claimedAt: shiftHours(pickedUpAt, -4), pickedUpAt }
    });
  }

  const claimedSamples = [
    { claimedAt: earlierToday(now, 10, 15), donor: "canteen", ngo: "hopePantry", title: "Vegetable pulao portions", foodType: "Cooked meals", quantityKg: 18 },
    { claimedAt: earlierToday(now, 8, 45), donor: "hostelMess", ngo: "foodLink", title: "Assorted breakfast bread", foodType: "Bakery", quantityKg: 20 }
  ] as const;
  for (const sample of claimedSamples) {
    listings.push({
      donor: sample.donor,
      createdAt: shiftHours(sample.claimedAt, -46),
      title: `${sample.title} (sample)`,
      foodType: sample.foodType,
      quantityKg: sample.quantityKg,
      pickupStart: hoursFromNow(6),
      pickupEnd: hoursFromNow(8),
      locationText: samplePickupPoint(sample.donor),
      status: CLAIMED,
      claim: { ngo: sample.ngo, claimedAt: sample.claimedAt, pickedUpAt: null }
    });
  }

  // Claimed yesterday evening; its pickup window closed more than two hours ago.
  const uncollectedClaimedAt = istDayAt(now, 1, 20);
  listings.push(
    {
      donor: "canteen",
      createdAt: shiftHours(uncollectedClaimedAt, -37),
      title: "Uncollected vegetable curry trays (sample)",
      foodType: "Cooked meals",
      quantityKg: 16.5,
      pickupStart: shiftHours(uncollectedClaimedAt, -1),
      pickupEnd: shiftHours(uncollectedClaimedAt, 1),
      locationText: "Greenfield Canteen sample pickup point",
      status: UNCOLLECTED,
      claim: { ngo: "foodLink", claimedAt: uncollectedClaimedAt, pickedUpAt: null }
    },
    {
      donor: "caterer",
      createdAt: hoursFromNow(-72),
      title: "Fresh fruit boxes (sample)",
      foodType: "Produce",
      quantityKg: 22,
      pickupStart: hoursFromNow(-48),
      pickupEnd: hoursFromNow(-46),
      locationText: "Festive Table Kitchen, Riverside Road",
      status: EXPIRED,
      claim: null
    },
    {
      donor: "caterer",
      createdAt: hoursFromNow(-72),
      title: "Surplus apple crates (sample)",
      foodType: "Produce",
      quantityKg: 10,
      pickupStart: hoursFromNow(-50),
      pickupEnd: hoursFromNow(-48),
      locationText: "Riverside sample pickup point",
      status: EXPIRED,
      claim: null
    }
  );

  return { organizations: ORGANIZATIONS.map((organization) => ({ ...organization })), listings };
}

export async function seedDemoData(transaction?: Prisma.TransactionClient) {
  const database = transaction ?? prisma;
  const existingOrganizations = await database.organization.count();
  if (existingOrganizations > 0) {
    console.log(
      `Seed skipped: found ${existingOrganizations} existing organization(s).`
    );
    return;
  }

  const { organizations, listings } = buildSeedData(new Date());

  const createSampleData = async (tx: Prisma.TransactionClient) => {
    const organizationIds = new Map<SeedOrganizationKey, string>();
    for (const { key, ...organization } of organizations) {
      const created = await tx.organization.create({ data: organization });
      organizationIds.set(key, created.id);
    }
    const idOf = (key: SeedOrganizationKey) => {
      const id = organizationIds.get(key);
      if (!id) throw new Error(`Sample organization was not created: ${key}`);
      return id;
    };

    for (const { donor, claim, ...listing } of listings) {
      const created = await tx.listing.create({ data: { ...listing, donorId: idOf(donor) } });
      if (claim) {
        await tx.claim.create({
          data: {
            listingId: created.id,
            ngoId: idOf(claim.ngo),
            claimedAt: claim.claimedAt,
            pickedUpAt: claim.pickedUpAt
          }
        });
      }
    }
  };

  if (transaction) {
    await createSampleData(transaction);
  } else {
    await prisma.$transaction(createSampleData);
  }

  const [organizationCount, listingCount, claimCount] = await Promise.all([
    database.organization.count(),
    database.listing.count(),
    database.claim.count()
  ]);
  console.log(
    `Seeded ${organizationCount} sample organizations, ${listingCount} sample listings, and ${claimCount} sample claims.`
  );
}

async function main() {
  try {
    await seedDemoData();
  } catch (error: unknown) {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

const invokedScript = process.argv[1]?.replaceAll("\\", "/");
if (invokedScript && /(?:^|\/)prisma\/seed\.ts$/.test(invokedScript)) {
  void main();
}
