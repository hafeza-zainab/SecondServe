"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "../../lib/db";
import { FOOD_TYPES, ROLES } from "../../lib/constants";
import { ACTING_ORGANIZATION_COOKIE } from "../../lib/acting-as";
import {
  claimListing,
  createListing,
  markPickedUp
} from "../../lib/services/listings";

const TOUR_LISTING_COOKIE = "secondserve-guided-listing";
const TOUR_PREVIOUS_ORGANIZATION_COOKIE = "secondserve-guided-previous-org";
const TOUR_LISTING_TITLE = "Canteen lunch trays (sample)";
const TOUR_PICKUP_LOCATION = "Canteen loading bay (sample)";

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

async function findTourListing() {
  const cookieStore = await cookies();
  const listingId = cookieStore.get(TOUR_LISTING_COOKIE)?.value;
  if (!listingId) throw new Error("Guided demo listing was not found.");
  const listing = await prisma.listing.findUnique({
    where: { id: listingId },
    include: { donor: { select: { name: true, role: true } } }
  });
  if (!listing || listing.donor.role !== ROLES.DONOR || !listing.donor.name.endsWith("(sample)")) {
    throw new Error("Guided demo listing was not found.");
  }

  if (listing.title !== TOUR_LISTING_TITLE || listing.locationText !== TOUR_PICKUP_LOCATION) {
    throw new Error("Guided demo listing was not found.");
  }
  return listing;
}

function refreshDemoRoutes() {
  revalidatePath("/");
  revalidatePath("/listings");
  revalidatePath("/my");
  revalidatePath("/dashboard");
}

function setIdentityCookie(cookieStore: Awaited<ReturnType<typeof cookies>>, organizationId: string) {
  cookieStore.set(ACTING_ORGANIZATION_COOKIE, organizationId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 60
  });
}

export async function startGuidedDemoAction() {
  const cookieStore = await cookies();
  if (cookieStore.get(TOUR_LISTING_COOKIE)?.value) {
    throw new Error("A guided demo is already in progress in this browser.");
  }
  const previousOrganizationId = cookieStore.get(ACTING_ORGANIZATION_COOKIE)?.value ?? null;
  const [donor, ngo] = await Promise.all([
    prisma.organization.findFirst({
      where: { role: ROLES.DONOR, name: { endsWith: "(sample)" } },
      orderBy: { createdAt: "asc" }
    }),
    prisma.organization.findFirst({
      where: { role: ROLES.NGO, name: { endsWith: "(sample)" } },
      orderBy: { createdAt: "asc" }
    })
  ]);
  if (!donor || !ngo) throw new Error("Sample donor and NGO organizations are required for the guided demo.");

  const now = new Date();
  const pickupStart = new Date(now.getTime() + 5 * 60_000);
  const pickupEnd = new Date(now.getTime() + 60 * 60_000);
  const listing = await createListing({
    title: TOUR_LISTING_TITLE,
    foodType: FOOD_TYPES[1],
    quantityKg: "12.5",
    pickupStart: toIstDateTimeLocal(pickupStart),
    pickupEnd: toIstDateTimeLocal(pickupEnd),
    locationText: TOUR_PICKUP_LOCATION
  }, donor.id);

  cookieStore.set(TOUR_LISTING_COOKIE, listing.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 3
  });
  if (previousOrganizationId) {
    cookieStore.set(TOUR_PREVIOUS_ORGANIZATION_COOKIE, previousOrganizationId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 3
    });
  } else {
    cookieStore.delete(TOUR_PREVIOUS_ORGANIZATION_COOKIE);
  }
  setIdentityCookie(cookieStore, donor.id);
  refreshDemoRoutes();
  return { title: listing.title, quantityKg: listing.quantityKg, donorName: donor.name, ngoName: ngo.name };
}

export async function claimGuidedDemoAction() {
  const listing = await findTourListing();
  const ngo = await prisma.organization.findFirst({
    where: { role: ROLES.NGO, name: { endsWith: "(sample)" } },
    orderBy: { createdAt: "asc" }
  });
  if (!ngo) throw new Error("Sample NGO organization is unavailable.");

  const result = await claimListing(listing.id, ngo.id);
  if (result !== "Claimed") throw new Error("The guided demo listing could not be claimed.");
  setIdentityCookie(await cookies(), ngo.id);
  refreshDemoRoutes();
  return { ngoName: ngo.name };
}

export async function pickUpGuidedDemoAction() {
  const listing = await findTourListing();
  const result = await markPickedUp(listing.id, listing.donorId);
  if (result !== "Picked up") throw new Error("The guided demo pickup could not be confirmed.");
  setIdentityCookie(await cookies(), listing.donorId);
  refreshDemoRoutes();
  return { quantityKg: listing.quantityKg };
}

export async function cleanUpGuidedDemoAction() {
  const listing = await findTourListing();
  const cookieStore = await cookies();
  const previousOrganizationId = cookieStore.get(TOUR_PREVIOUS_ORGANIZATION_COOKIE)?.value ?? null;
  await prisma.$transaction(async (tx) => {
    await tx.claim.deleteMany({ where: { listingId: listing.id } });
    await tx.listing.delete({ where: { id: listing.id } });
  });
  if (previousOrganizationId) {
    const previousOrganization = await prisma.organization.findUnique({
      where: { id: previousOrganizationId },
      select: { role: true }
    });
    if (previousOrganization?.role === ROLES.DONOR || previousOrganization?.role === ROLES.NGO) {
      setIdentityCookie(cookieStore, previousOrganizationId);
    } else {
      cookieStore.delete(ACTING_ORGANIZATION_COOKIE);
    }
  } else {
    cookieStore.delete(ACTING_ORGANIZATION_COOKIE);
  }
  cookieStore.delete(TOUR_LISTING_COOKIE);
  cookieStore.delete(TOUR_PREVIOUS_ORGANIZATION_COOKIE);
  refreshDemoRoutes();
}
