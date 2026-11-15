import { ROLES } from "./constants";

export type ActingOrganizationSummary = {
  id: string;
  name: string;
  role: string;
};

export function resolveActingOrganization(
  selected: ActingOrganizationSummary | null,
  sampleDonors: ActingOrganizationSummary[]
) {
  if (selected && (selected.role === ROLES.DONOR || selected.role === ROLES.NGO)) {
    return selected;
  }

  return sampleDonors.find((donor) => donor.name.endsWith("(sample)")) ?? sampleDonors[0] ?? null;
}
