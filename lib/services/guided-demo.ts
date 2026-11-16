import { prisma } from "../db";
import { FOOD_TYPES, ROLES } from "../constants";
import { createListing } from "./listings";

export const GUIDED_DEMO_TITLE = "Canteen lunch trays (sample)";
export const GUIDED_DEMO_LOCATION = "Canteen loading bay (sample)";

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

export async function startGuidedDemoListing(donorId: string, abandonedListingId?: string) {
  if (abandonedListingId) await removeGuidedDemoListing(abandonedListingId);
  return createGuidedDemoListing(donorId);
}

export async function removeGuidedDemoListing(listingId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const listing = await tx.listing.findUnique({
      where: { id: listingId },
      include: { donor: { select: { name: true, role: true } } }
    });
    if (
      !listing ||
      listing.title !== GUIDED_DEMO_TITLE ||
      listing.locationText !== GUIDED_DEMO_LOCATION ||
      listing.donor.role !== ROLES.DONOR ||
      !listing.donor.name.endsWith("(sample)")
    ) {
      return false;
    }

    await tx.claim.deleteMany({ where: { listingId } });
    await tx.listing.delete({ where: { id: listingId } });
    return true;
  });
}

