"use server";

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "../../lib/db";
import { ROLES } from "../../lib/constants";
import { ACTING_ORGANIZATION_COOKIE } from "../../lib/acting-as";
import { claimListing, markPickedUp } from "../../lib/services/listings";
import {
  createGuidedDemoListing,
  GUIDED_DEMO_LOCATION,
  GUIDED_DEMO_TITLE,
  isCurrentGuidedDemoToken,
  removeGuidedDemoListing,
  startGuidedDemoListing
} from "../../lib/services/guided-demo";

const TOUR_LISTING_COOKIE = "secondserve-guided-listing";
const TOUR_TOKEN_COOKIE = "secondserve-guided-token";
const TOUR_PREVIOUS_ORGANIZATION_COOKIE = "secondserve-guided-previous-org";

async function findTourListing(runToken: string) {
  const cookieStore = await cookies();
  if (!isCurrentGuidedDemoToken(cookieStore.get(TOUR_TOKEN_COOKIE)?.value, runToken)) {
    throw new Error("This guided demo is no longer active.");
  }
  const listingId = cookieStore.get(TOUR_LISTING_COOKIE)?.value;
  if (!listingId) throw new Error("Guided demo listing was not found.");
  const listing = await prisma.listing.findUnique({
    where: { id: listingId },
    include: { donor: { select: { name: true, role: true } } }
  });
  if (
    !listing || listing.title !== GUIDED_DEMO_TITLE ||
    listing.locationText !== GUIDED_DEMO_LOCATION ||
    listing.donor.role !== ROLES.DONOR || !listing.donor.name.endsWith("(sample)")
  ) {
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
  const abandonedListingId = cookieStore.get(TOUR_LISTING_COOKIE)?.value;
  const previousOrganizationId = abandonedListingId
    ? cookieStore.get(TOUR_PREVIOUS_ORGANIZATION_COOKIE)?.value ?? cookieStore.get(ACTING_ORGANIZATION_COOKIE)?.value ?? null
    : cookieStore.get(ACTING_ORGANIZATION_COOKIE)?.value ?? null;
  if (abandonedListingId) {
    cookieStore.delete(TOUR_LISTING_COOKIE);
    cookieStore.delete(TOUR_TOKEN_COOKIE);
    cookieStore.delete(TOUR_PREVIOUS_ORGANIZATION_COOKIE);
  }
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

  const listing = await startGuidedDemoListing(donor.id, abandonedListingId);
  const runToken = randomUUID();

  cookieStore.set(TOUR_LISTING_COOKIE, listing.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 3
  });
  cookieStore.set(TOUR_TOKEN_COOKIE, runToken, {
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
  return { title: listing.title, quantityKg: listing.quantityKg, donorName: donor.name, ngoName: ngo.name, runToken };
}

export async function switchGuidedDemoToNgoAction(runToken: string) {
  await findTourListing(runToken);
  const ngo = await prisma.organization.findFirst({
    where: { role: ROLES.NGO, name: { endsWith: "(sample)" } },
    orderBy: { createdAt: "asc" }
  });
  if (!ngo) throw new Error("Sample NGO organization is unavailable.");

  setIdentityCookie(await cookies(), ngo.id);
  refreshDemoRoutes();
  return { ngoName: ngo.name };
}

export async function claimGuidedDemoAction(runToken: string) {
  const listing = await findTourListing(runToken);
  const cookieStore = await cookies();
  const actingOrganizationId = cookieStore.get(ACTING_ORGANIZATION_COOKIE)?.value ?? null;
  const result = await claimListing(listing.id, actingOrganizationId);
  if (result !== "Claimed") throw new Error("The guided demo listing could not be claimed.");
  refreshDemoRoutes();
  return { listingId: listing.id };
}

export async function switchGuidedDemoToDonorAction(runToken: string) {
  const listing = await findTourListing(runToken);
  setIdentityCookie(await cookies(), listing.donorId);
  refreshDemoRoutes();
}

export async function pickUpGuidedDemoAction(runToken: string) {
  const listing = await findTourListing(runToken);
  const cookieStore = await cookies();
  const actingOrganizationId = cookieStore.get(ACTING_ORGANIZATION_COOKIE)?.value ?? null;
  const result = await markPickedUp(listing.id, actingOrganizationId);
  if (result !== "Picked up") throw new Error("The guided demo pickup could not be confirmed.");
  refreshDemoRoutes();
  return { quantityKg: listing.quantityKg };
}

export async function cleanUpGuidedDemoAction(runToken: string) {
  await findTourListing(runToken);
  const cookieStore = await cookies();
  const previousOrganizationId = cookieStore.get(TOUR_PREVIOUS_ORGANIZATION_COOKIE)?.value ?? null;
  const listingId = cookieStore.get(TOUR_LISTING_COOKIE)?.value;
  if (listingId) await removeGuidedDemoListing(listingId);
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
  cookieStore.delete(TOUR_TOKEN_COOKIE);
  cookieStore.delete(TOUR_PREVIOUS_ORGANIZATION_COOKIE);
  refreshDemoRoutes();
}
