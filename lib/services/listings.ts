import { prisma } from "../db";
import { CLAIMED, EXPIRED, FOOD_TYPES, OPEN, PICKED_UP, ROLES, UNCOLLECTED } from "../constants";
import { parseIstLocal } from "../time";
import {
  isValidEntityId,
  MAX_LOCAL_DATETIME_LENGTH,
  MAX_QUANTITY_INPUT_LENGTH
} from "../input-limits";

export class ListingServiceError extends Error {
  constructor(readonly code: string, message = code) {
    super(message);
    this.name = "ListingServiceError";
  }
}

const USER_LISTING_LIMIT = 150;
const IDENTITY_LISTING_LIMIT = 10;
const IDENTITY_WINDOW_MS = 10 * 60 * 1000;

// The schema has no source column. Exclude the seed's exact title, quantity,
// and location combinations; keep these signatures in sync with prisma/seed.ts.
const SEEDED_LISTING_SIGNATURES = new Set([
  ["Rice and lentil curry (sample)", 18.5, "Greenfield Canteen, Main Street"],
  ["Vegetable biryani (sample)", 12, "Sunrise Hostel Mess, North Campus"],
  ["Assorted bakery bread (sample)", 8, "Festive Table Kitchen, Riverside Road"],
  ["Vegetarian lunch trays (sample)", 24, "Festive Table Kitchen, Riverside Road"],
  ["Tomato pasta (sample)", 15.5, "Greenfield Canteen, Main Street"],
  ["Seasonal vegetables and rice (sample)", 19, "Sunrise Hostel Mess, North Campus"],
  ["Lentil rice bowls (sample)", 9.5, "Downtown sample pickup point"],
  ["Vegetable curry trays (sample)", 14, "North Campus sample pickup point"],
  ["Fresh bread baskets (sample)", 4.5, "Riverside sample pickup point"],
  ["Paneer rice meals (sample)", 17, "Downtown sample pickup point"],
  ["Seasonal vegetable packs (sample)", 11.5, "North Campus sample pickup point"],
  ["Pasta lunch portions (sample)", 6.5, "Riverside sample pickup point"],
  ["Banana bread loaves (sample)", 5, "Downtown sample pickup point"],
  ["Chickpea meal portions (sample)", 33, "North Campus sample pickup point"],
  ["Vegetable pulao portions (sample)", 18, "Downtown sample pickup point"],
  ["Assorted breakfast bread (sample)", 20, "North Campus sample pickup point"],
  ["Uncollected vegetable curry trays (sample)", 16.5, "Greenfield Canteen sample pickup point"],
  ["Fresh fruit boxes (sample)", 22, "Festive Table Kitchen, Riverside Road"],
  ["Surplus apple crates (sample)", 10, "Riverside sample pickup point"]
].map(([title, quantityKg, locationText]) => `${title}|${quantityKg}|${locationText}`));
const identityCreationTimes = new Map<string, number[]>();

export function clearListingCreationLimits() {
  identityCreationTimes.clear();
}

function reserveIdentityListing(identityId: string, now: number) {
  const recent = (identityCreationTimes.get(identityId) ?? [])
    .filter((timestamp) => now - timestamp < IDENTITY_WINDOW_MS);
  if (recent.length >= IDENTITY_LISTING_LIMIT) {
    throw new ListingServiceError(
      "identityListingLimit",
      "You have reached 10 new listings in 10 minutes. Please wait before posting another."
    );
  }
  recent.push(now);
  identityCreationTimes.set(identityId, recent);
  return () => {
    const current = identityCreationTimes.get(identityId) ?? [];
    const index = current.lastIndexOf(now);
    if (index !== -1) current.splice(index, 1);
    if (current.length) identityCreationTimes.set(identityId, current);
    else identityCreationTimes.delete(identityId);
  };
}

export type CreateListingInput = {
  title: string;
  foodType: string;
  quantityKg: string;
  pickupStart: string;
  pickupEnd: string;
  locationText: string;
};

export async function createListing(
  input: CreateListingInput,
  actingOrganizationId: string
) {
  const title = input.title.trim();
  const foodType = input.foodType;
  const quantityValue = input.quantityKg.trim();
  const pickupStartValue = input.pickupStart;
  const pickupEndValue = input.pickupEnd;
  const locationText = input.locationText.trim();

  if (
    !title || !foodType || !quantityValue || !pickupStartValue ||
    !pickupEndValue || !locationText
  ) {
    throw new ListingServiceError("missing");
  }
  if (title.length > 80) {
    throw new ListingServiceError("titleTooLong");
  }
  if (locationText.length > 120) {
    throw new ListingServiceError("locationTooLong");
  }
  if (!(FOOD_TYPES as readonly string[]).includes(foodType)) {
    throw new ListingServiceError("foodType");
  }

  const quantityKg = Number(quantityValue);
  if (
    quantityValue.length > MAX_QUANTITY_INPUT_LENGTH ||
    !Number.isFinite(quantityKg) || quantityKg < 0.1 || quantityKg > 500
  ) {
    throw new ListingServiceError("quantityRange");
  }

  if (
    pickupStartValue.length > MAX_LOCAL_DATETIME_LENGTH ||
    pickupEndValue.length > MAX_LOCAL_DATETIME_LENGTH
  ) {
    throw new ListingServiceError("date");
  }

  let pickupStart: Date;
  let pickupEnd: Date;
  try {
    pickupStart = parseIstLocal(pickupStartValue);
    pickupEnd = parseIstLocal(pickupEndValue);
  } catch {
    throw new ListingServiceError("date");
  }
  if (pickupEnd <= pickupStart) {
    throw new ListingServiceError("order");
  }
  if (pickupEnd <= new Date()) {
    throw new ListingServiceError("future");
  }
  if (pickupEnd.getTime() - Date.now() > 14 * 24 * 60 * 60 * 1000) {
    throw new ListingServiceError("deadlineTooFar");
  }

  if (!isValidEntityId(actingOrganizationId)) {
    throw new ListingServiceError("donor");
  }

  const donor = await prisma.organization.findUnique({
    where: { id: actingOrganizationId },
    select: { role: true }
  });
  if (!donor || donor.role !== ROLES.DONOR) {
    throw new ListingServiceError("donor");
  }

  const rollbackReservation = reserveIdentityListing(actingOrganizationId, Date.now());
  try {
    return await prisma.$transaction(async (tx) => {
      const listings = await tx.listing.findMany({
        select: { title: true, quantityKg: true, locationText: true }
      });
      const userListingCount = listings.filter(
        (listing) => !SEEDED_LISTING_SIGNATURES.has(
          `${listing.title}|${listing.quantityKg}|${listing.locationText}`
        )
      ).length;
      if (userListingCount >= USER_LISTING_LIMIT) {
        throw new ListingServiceError(
          "userListingLimit",
          "The demo has reached 150 user-created listings. Press Reset demo data to start again."
        );
      }
      return tx.listing.create({
        data: {
          donorId: actingOrganizationId,
          title,
          foodType,
          quantityKg,
          pickupStart,
          pickupEnd,
          locationText,
          status: OPEN
        }
      });
    });
  } catch (error) {
    rollbackReservation();
    throw error;
  }
}

export async function claimListing(
  listingId: string,
  actingOrganizationId: string | null
): Promise<"Claimed" | "Already claimed or expired" | "Invalid NGO"> {
  if (!isValidEntityId(listingId) || !isValidEntityId(actingOrganizationId)) {
    return "Invalid NGO";
  }

  const ngo = await prisma.organization.findUnique({
    where: { id: actingOrganizationId },
    select: { role: true }
  });
  if (!ngo || ngo.role !== ROLES.NGO) {
    return "Invalid NGO";
  }

  try {
    const claimed = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const updated = await tx.listing.updateMany({
        where: { id: listingId, status: OPEN, pickupEnd: { gt: now } },
        data: { status: CLAIMED }
      });
      if (updated.count === 0) {
        return false;
      }
      await tx.claim.create({ data: { listingId, ngoId: actingOrganizationId } });
      return true;
    });
    return claimed ? "Claimed" : "Already claimed or expired";
  } catch (error) {
    if (
      typeof error === "object" && error !== null &&
      "code" in error && error.code === "P2002"
    ) {
      return "Already claimed or expired";
    }
    throw error;
  }
}

export async function markPickedUp(
  listingId: string,
  actingOrganizationId: string | null
): Promise<"Picked up" | "Already picked up or not claimed" | "Not owner"> {
  if (!isValidEntityId(listingId) || !isValidEntityId(actingOrganizationId)) {
    return "Not owner";
  }

  return prisma.$transaction(async (tx) => {
    const [listing, actingOrganization] = await Promise.all([
      tx.listing.findUnique({
        where: { id: listingId },
        select: { donorId: true }
      }),
      tx.organization.findUnique({
        where: { id: actingOrganizationId },
        select: { role: true }
      })
    ]);
    if (
      !listing ||
      listing.donorId !== actingOrganizationId ||
      actingOrganization?.role !== ROLES.DONOR
    ) {
      return "Not owner";
    }

    const now = new Date();
    const uncollected = await tx.listing.updateMany({
      where: {
        id: listingId,
        status: CLAIMED,
        pickupEnd: { lt: new Date(now.getTime() - 2 * 60 * 60 * 1000) }
      },
      data: { status: UNCOLLECTED }
    });
    if (uncollected.count > 0) {
      return "Already picked up or not claimed";
    }

    const updated = await tx.listing.updateMany({
      where: {
        id: listingId,
        status: CLAIMED,
        pickupEnd: { gte: new Date(now.getTime() - 2 * 60 * 60 * 1000) }
      },
      data: { status: PICKED_UP }
    });
    if (updated.count === 0) {
      return "Already picked up or not claimed";
    }

    await tx.claim.update({
      where: { listingId },
      data: { pickedUpAt: now }
    });
    return "Picked up";
  });
}

export async function expireOverdueListings(now = new Date()): Promise<number> {
  const overdueOpen = await prisma.listing.updateMany({
    where: { status: OPEN, pickupEnd: { lt: now } },
    data: { status: EXPIRED }
  });
  const overdueClaimed = await prisma.listing.updateMany({
    where: {
      status: CLAIMED,
      pickupEnd: { lt: new Date(now.getTime() - 2 * 60 * 60 * 1000) }
    },
    data: { status: UNCOLLECTED }
  });
  return overdueOpen.count + overdueClaimed.count;
}
