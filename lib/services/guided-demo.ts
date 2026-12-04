import { prisma } from "../db";
import { FOOD_TYPES, ROLES } from "../constants";
import { isValidEntityId } from "../input-limits";
import { createListing } from "./listings";

// Tour rows are recognised by this fixed title prefix together with the tour
// location and a sample donor. A single tour run is identified by the listing id
// returned when it was created; its claim is found through that listing id.
export const GUIDED_DEMO_TITLE_PREFIX = "Guided demo:";
export const GUIDED_DEMO_TITLE = `${GUIDED_DEMO_TITLE_PREFIX} canteen lunch trays (sample)`;
export const GUIDED_DEMO_LOCATION = "Canteen loading bay (sample)";
export const GUIDED_DEMO_STALE_AFTER_MS = 30 * 60_000;

type GuidedDemoCandidate = {
  title: string;
  locationText: string;
  donor: { name: string; role: string };
};

export function isGuidedDemoListing(listing: GuidedDemoCandidate) {
  return (
    listing.title.startsWith(GUIDED_DEMO_TITLE_PREFIX) &&
    listing.locationText === GUIDED_DEMO_LOCATION &&
    listing.donor.role === ROLES.DONOR &&
    listing.donor.name.endsWith("(sample)")
  );
}

export function isCurrentGuidedDemoToken(storedToken: string | undefined, requestedToken: string) {
  return Boolean(storedToken && requestedToken && storedToken === requestedToken);
}

function toIstDateTimeLocal(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

export async function createGuidedDemoListing(donorId: string) {
  const now = new Date();
  return createListing({
    title: GUIDED_DEMO_TITLE,
    foodType: FOOD_TYPES[1],
    quantityKg: "12.5",
    pickupStart: toIstDateTimeLocal(new Date(now.getTime() + 5 * 60_000)),
    pickupEnd: toIstDateTimeLocal(new Date(now.getTime() + 60 * 60_000)),
    locationText: GUIDED_DEMO_LOCATION
  }, donorId);
}

// Removes tour listings (and their claims) created more than 30 minutes before
// `now`. A tour takes about two minutes, so this never touches a tour that
// another visitor is still running on the shared demo database.
export async function removeStaleGuidedDemoListings(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - GUIDED_DEMO_STALE_AFTER_MS);
  return prisma.$transaction(async (tx) => {
    const candidates = await tx.listing.findMany({
      where: {
        title: { startsWith: GUIDED_DEMO_TITLE_PREFIX },
        locationText: GUIDED_DEMO_LOCATION,
        createdAt: { lt: cutoff }
      },
      include: { donor: { select: { name: true, role: true } } }
    });
    // SQLite LIKE ignores ASCII case, so recheck the prefix exactly here.
    const staleIds = candidates.filter(isGuidedDemoListing).map((listing) => listing.id);
    if (staleIds.length === 0) return 0;

    await tx.claim.deleteMany({ where: { listingId: { in: staleIds } } });
    const { count } = await tx.listing.deleteMany({ where: { id: { in: staleIds } } });
    return count;
  });
}

export async function startGuidedDemoListing(donorId: string, abandonedListingId?: string) {
  await removeStaleGuidedDemoListings();
  if (abandonedListingId) await removeGuidedDemoListing(abandonedListingId);
  return createGuidedDemoListing(donorId);
}

export async function removeGuidedDemoListing(listingId: string): Promise<boolean> {
  if (!isValidEntityId(listingId)) return false;
  return prisma.$transaction(async (tx) => {
    const listing = await tx.listing.findUnique({
      where: { id: listingId },
      include: { donor: { select: { name: true, role: true } } }
    });
    if (!listing || !isGuidedDemoListing(listing)) {
      return false;
    }

    await tx.claim.deleteMany({ where: { listingId } });
    // deleteMany does not throw if a concurrent finish already removed the row.
    const { count } = await tx.listing.deleteMany({ where: { id: listingId } });
    return count > 0;
  });
}

// Finishing is safe to repeat. Once the tour token cookie is cleared or replaced,
// or the listing is gone after a reset, nothing is deleted and nothing throws.
export async function finishGuidedDemo(
  storedToken: string | undefined,
  requestedToken: string,
  listingId: string | undefined
): Promise<{ current: boolean; removed: boolean }> {
  if (!isCurrentGuidedDemoToken(storedToken, requestedToken)) {
    return { current: false, removed: false };
  }
  const removed = listingId ? await removeGuidedDemoListing(listingId) : false;
  return { current: true, removed };
}
