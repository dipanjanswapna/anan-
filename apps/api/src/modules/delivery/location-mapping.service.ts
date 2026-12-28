import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { geoUnitName } from "../../common/bd-geo";
import { COURIER_PROVIDERS, parseProvider, type CourierProvider } from "./courier-providers";
import { adminWriteTx, type AdminWriteActor } from "./session-guard";

/**
 * Admin location mapping: maps one ANAN geo unit (district, upazila or
 * postcode) to one courier provider's own location IDs. Booking reads only
 * VERIFIED rows of the same provider as the booking; nothing crosses over.
 * Every change is audited in AdminAuditLog.
 */

const LEVELS = ["DISTRICT", "THANA", "POSTCODE"] as const;
export type MappingLevel = (typeof LEVELS)[number];

export type MappingInput = {
  provider: string;
  level: string;
  ananGeoId: number;
  providerCityId?: number | null;
  providerZoneId?: number | null;
  providerAreaId?: number | null;
  providerStoreId?: string | null;
  providerAreaName?: string | null;
  status?: string;
};

@Injectable()
export class LocationMappingService {
  constructor(private readonly prisma: PrismaService) {}

  private clean(input: MappingInput) {
    const provider = parseProvider(input.provider);
    if (!provider) throw new BadRequestException("Choose a courier provider.");
    const level = String(input.level ?? "").toUpperCase();
    if (!(LEVELS as readonly string[]).includes(level)) throw new BadRequestException("Mapping level must be DISTRICT, THANA or POSTCODE.");
    const geoId = Number(input.ananGeoId);
    if (!Number.isInteger(geoId) || geoId <= 0) throw new BadRequestException("Choose a valid Bangladesh geo unit.");
    const unit = geoUnitName(level, geoId);
    if (!unit.ok) throw new BadRequestException("That geo unit does not exist in the Bangladesh geo dataset.");
    const optionalId = (value: unknown) => {
      if (value === undefined || value === null || value === "") return null;
      const n = Number(value);
      if (!Number.isInteger(n) || n <= 0) throw new BadRequestException("Provider IDs must be positive whole numbers.");
      return n;
    };
    const row = {
      provider: provider as CourierProvider,
      level,
      ananGeoId: geoId,
      ananName: unit.name,
      providerCityId: optionalId(input.providerCityId),
      providerZoneId: optionalId(input.providerZoneId),
      providerAreaId: optionalId(input.providerAreaId),
      providerStoreId: String(input.providerStoreId ?? "").trim().slice(0, 120),
      providerAreaName: String(input.providerAreaName ?? "").trim().slice(0, 160) || null,
      status: input.status === "DISABLED" ? "DISABLED" : "VERIFIED",
    };
    // A mapping must carry at least one provider ID, else it maps to nothing.
    if (!row.providerCityId && !row.providerZoneId && !row.providerAreaId && !row.providerStoreId) {
      throw new BadRequestException("Add at least one provider ID (city, zone, area or store).");
    }
    return row;
  }

  private view(row: {
    id: string; provider: string; level: string; ananGeoId: number; ananName: string;
    providerCityId: number | null; providerZoneId: number | null; providerAreaId: number | null;
    providerStoreId: string; providerAreaName: string | null; status: string; source: string;
    verifiedAt: Date | null; createdAt: Date; updatedAt: Date;
  }) {
    return {
      id: row.id, provider: row.provider, level: row.level, ananGeoId: row.ananGeoId, ananName: row.ananName,
      providerCityId: row.providerCityId, providerZoneId: row.providerZoneId, providerAreaId: row.providerAreaId,
      providerStoreId: row.providerStoreId || null, providerAreaName: row.providerAreaName,
      status: row.status, source: row.source,
      verifiedAt: row.verifiedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(providerInput?: string) {
    const provider = providerInput ? parseProvider(providerInput) : null;
    if (providerInput && !provider) throw new BadRequestException("Unknown courier provider.");
    const rows = await this.prisma.courierLocationMapping.findMany({
      where: provider ? { provider } : {},
      orderBy: [{ provider: "asc" }, { level: "asc" }, { ananName: "asc" }],
      take: 500,
    });
    return { providers: COURIER_PROVIDERS, mappings: rows.map((row) => this.view(row)) };
  }

  async create(actor: AdminWriteActor, input: MappingInput) {
    const actorUserId = actor.userId;
    const data = this.clean(input);
    try {
      const row = await adminWriteTx(this.prisma, actor, async (tx) => {
        const created = await tx.courierLocationMapping.create({
          data: { ...data, verifiedAt: new Date(), verifiedByUserId: actorUserId, source: "ADMIN" },
        });
        await tx.adminAuditLog.create({
          data: { actorUserId, action: "COURIER_LOCATION_MAPPING_CREATED", targetType: "CourierLocationMapping", targetId: created.id, metadata: { provider: created.provider, level: created.level, ananGeoId: created.ananGeoId, ananName: created.ananName } },
        });
        return created;
      });
      return { mapping: this.view(row), message: "Location mapping saved." };
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "P2002") {
        throw new BadRequestException("A mapping for this provider, level and geo unit already exists. Edit that row instead.");
      }
      throw error;
    }
  }

  async update(actor: AdminWriteActor, id: string, input: Partial<MappingInput>) {
    const actorUserId = actor.userId;
    const current = await this.prisma.courierLocationMapping.findUnique({ where: { id } });
    if (!current) throw new NotFoundException("Location mapping not found.");
    const merged = this.clean({
      provider: input.provider ?? current.provider,
      level: input.level ?? current.level,
      ananGeoId: input.ananGeoId ?? current.ananGeoId,
      providerCityId: input.providerCityId !== undefined ? input.providerCityId : current.providerCityId,
      providerZoneId: input.providerZoneId !== undefined ? input.providerZoneId : current.providerZoneId,
      providerAreaId: input.providerAreaId !== undefined ? input.providerAreaId : current.providerAreaId,
      providerStoreId: input.providerStoreId !== undefined ? input.providerStoreId : current.providerStoreId,
      providerAreaName: input.providerAreaName !== undefined ? input.providerAreaName : current.providerAreaName,
      status: input.status ?? current.status,
    });
    const row = await adminWriteTx(this.prisma, actor, async (tx) => {
      const updated = await tx.courierLocationMapping.update({ where: { id }, data: { ...merged, verifiedAt: new Date(), verifiedByUserId: actorUserId } });
      await tx.adminAuditLog.create({
        data: { actorUserId, action: "COURIER_LOCATION_MAPPING_UPDATED", targetType: "CourierLocationMapping", targetId: updated.id, metadata: { provider: updated.provider, status: updated.status, level: updated.level, ananGeoId: updated.ananGeoId } },
      });
      return updated;
    });
    return { mapping: this.view(row), message: "Location mapping updated." };
  }

  async remove(actor: AdminWriteActor, id: string) {
    const actorUserId = actor.userId;
    const current = await this.prisma.courierLocationMapping.findUnique({ where: { id } });
    if (!current) throw new NotFoundException("Location mapping not found.");
    await adminWriteTx(this.prisma, actor, async (tx) => {
      await tx.courierLocationMapping.delete({ where: { id } });
      await tx.adminAuditLog.create({
        data: { actorUserId, action: "COURIER_LOCATION_MAPPING_DELETED", targetType: "CourierLocationMapping", targetId: id, metadata: { provider: current.provider, level: current.level, ananGeoId: current.ananGeoId } },
      });
    });
    return { id, message: "Location mapping removed." };
  }
}
