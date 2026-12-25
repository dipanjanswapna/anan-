/**
 * Single writer for `Order.addressSnapshot`.
 *
 * Both checkout and pre-order use this helper so the snapshot shape stays the
 * same. Version 2 keeps every legacy key (old readers still work) and adds the
 * geo IDs, alternate phone, delivery note, address type and capture time.
 */
export const ADDRESS_SNAPSHOT_VERSION = 2;

export type AddressSnapshotSource = {
  recipientName: string;
  phone: string;
  altPhone?: string | null;
  deliveryNote?: string | null;
  addressType?: string | null;
  division: string;
  district: string;
  upazila: string;
  area: string;
  addressLine: string;
  postalCode?: string | null;
  label?: string | null;
  divisionId?: number | null;
  districtId?: number | null;
  upazilaId?: number | null;
  unionId?: number | null;
  cityCorporationId?: number | null;
  postcodeId?: number | null;
  latitude?: number | null;
  longitude?: number | null;
};

export function buildAddressSnapshot(address: AddressSnapshotSource, now: Date = new Date()) {
  return {
    version: ADDRESS_SNAPSHOT_VERSION,
    capturedAt: now.toISOString(),
    recipientName: address.recipientName,
    phone: address.phone,
    altPhone: address.altPhone ?? null,
    deliveryNote: address.deliveryNote ?? null,
    addressType: address.addressType ?? "HOME",
    division: address.division,
    district: address.district,
    upazila: address.upazila,
    area: address.area,
    addressLine: address.addressLine,
    postalCode: address.postalCode ?? null,
    label: address.label ?? null,
    divisionId: address.divisionId ?? null,
    districtId: address.districtId ?? null,
    upazilaId: address.upazilaId ?? null,
    unionId: address.unionId ?? null,
    cityCorporationId: address.cityCorporationId ?? null,
    postcodeId: address.postcodeId ?? null,
    latitude: address.latitude ?? null,
    longitude: address.longitude ?? null,
  };
}
