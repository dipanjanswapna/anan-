import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";

const HEADERS = [
  "Invoice No",
  "Receiver",
  "Receiver Phone",
  "Receiver Address",
  "Item Description",
  "Weight (kg)",
  "COD Amount",
  "Home Delivery",
  "Note",
];

@Injectable()
export class SundarbanService {
  private readonly logger = new Logger(SundarbanService.name);
  constructor(private readonly prisma: PrismaService) {}

  async listBranches() {
    return this.prisma.sundarbanBranch.findMany({ orderBy: [{ district: "asc" }, { name: "asc" }] });
  }

  async createBranch(input: { name: string; district: string; thana?: string; address: string; phone?: string; branchType?: string; active?: boolean }) {
    return this.prisma.sundarbanBranch.create({ data: input });
  }

  async updateBranch(id: string, input: Partial<{ name: string; district: string; thana: string; address: string; phone: string; branchType: string; active: boolean }>) {
    return this.prisma.sundarbanBranch.update({ where: { id }, data: input });
  }

  async createBatch(sellerId: string, input: { sellerOrderIds: string[]; branchId?: string; note?: string }) {
    const orders = await this.prisma.sellerOrder.findMany({
      where: { id: { in: input.sellerOrderIds }, sellerId },
      include: { order: true, items: true },
    });
    if (orders.length !== input.sellerOrderIds.length) throw new Error("Some orders were not found for this seller.");
    if (orders.length > 200) throw new Error("A Sundarban batch can contain at most 200 parcels.");
    const existing = await this.prisma.sundarbanBatchItem.findMany({ where: { sellerOrderId: { in: input.sellerOrderIds } }, select: { sellerOrderId: true } });
    if (existing.length) throw new Error("One of these orders is already in a Sundarban batch.");
    let totalCod = BigInt(0);
    const items = orders.map((order) => {
      const cod = order.order?.paymentMethod === "CASH_ON_DELIVERY" ? BigInt(order.subtotalPaisa ?? 0) : BigInt(0);
      totalCod += cod;
      const weight = (order.items ?? []).reduce((sum: number, item: any) => sum + (item.quantity ?? 1) * 500, 0); // 500g default per unit until verified
      return {
        sellerOrderId: order.id,
        weightGrams: Math.max(200, Math.min(15000, weight)),
        codAmountPaisa: cod,
        homeDelivery: true,
        note: input.note?.trim().slice(0, 300) || null,
      };
    });
    const batch = await this.prisma.sundarbanBatch.create({
      data: {
        sellerId,
        branchId: input.branchId || null,
        note: input.note?.trim().slice(0, 300) || null,
        totalParcels: items.length,
        totalCodPaisa: totalCod,
        status: "READY_FOR_EXPORT",
        items: { create: items },
      },
      include: { items: { include: { sellerOrder: { include: { order: true } } } }, branch: true },
    });
    return batch;
  }

  async listBatches(sellerId: string) {
    return this.prisma.sundarbanBatch.findMany({
      where: { sellerId },
      orderBy: { createdAt: "desc" },
      include: { items: true, branch: true },
      take: 50,
    });
  }

  async getBatch(sellerId: string, id: string) {
    const batch = await this.prisma.sundarbanBatch.findFirst({ where: { id, sellerId }, include: { items: { include: { sellerOrder: { include: { order: true } } } }, branch: true } });
    if (!batch) throw new Error("Batch not found.");
    return batch;
  }

  async markExported(sellerId: string, id: string) {
    const batch = await this.prisma.sundarbanBatch.findFirst({ where: { id, sellerId } });
    if (!batch) throw new Error("Batch not found.");
    return this.prisma.sundarbanBatch.update({ where: { id }, data: { status: "EXPORTED", exportedAt: new Date() } });
  }

  async recordHandover(sellerId: string, id: string, input: { branchId?: string; parcelCount: number; note?: string; handedOverAt?: string }) {
    const batch = await this.prisma.sundarbanBatch.findFirst({ where: { id, sellerId } });
    if (!batch) throw new Error("Batch not found.");
    if (input.parcelCount < 1 || input.parcelCount > (batch.totalParcels || 0)) throw new Error("Parcel count is out of range.");
    return this.prisma.sundarbanBatch.update({
      where: { id },
      data: {
        status: "HANDED_OVER_TO_SELLER",
        branchId: input.branchId || batch.branchId,
        handedOverAt: input.handedOverAt ? new Date(input.handedOverAt) : new Date(),
        handoverParcelCount: input.parcelCount,
        handoverNote: input.note?.trim().slice(0, 500) || null,
      },
    });
  }

  async importCn(sellerId: string, id: string, rows: { invoiceNo: string; cnNumber: string }[]) {
    const batch = await this.prisma.sundarbanBatch.findFirst({ where: { id, sellerId }, include: { items: { include: { sellerOrder: true } } } });
    if (!batch) throw new Error("Batch not found.");
    const byInvoice = new Map(batch.items.map((item) => [item.sellerOrder?.id ?? "", item]));
    const results: { invoiceNo: string; ok: boolean; message: string }[] = [];
    for (const row of rows) {
      const item = byInvoice.get(row.invoiceNo);
      if (!item) { results.push({ invoiceNo: row.invoiceNo, ok: false, message: "Invoice not in this batch." }); continue; }
      const cn = row.cnNumber.trim();
      if (!cn) { results.push({ invoiceNo: row.invoiceNo, ok: false, message: "CN is empty." }); continue; }
      const duplicate = await this.prisma.sundarbanBatchItem.findFirst({ where: { cnNumber: cn, NOT: { id: item.id } } });
      if (duplicate) { results.push({ invoiceNo: row.invoiceNo, ok: false, message: "CN already used." }); continue; }
      await this.prisma.sundarbanBatchItem.update({ where: { id: item.id }, data: { cnNumber: cn, status: "CN_RECEIVED" } });
      results.push({ invoiceNo: row.invoiceNo, ok: true, message: "CN saved." });
    }
    await this.prisma.sundarbanBatch.update({ where: { id }, data: { status: "BOOKED" } });
    return { batchId: id, results };
  }

  async updateTracking(sellerId: string, cnNumber: string, status: string, note?: string) {
    const item = await this.prisma.sundarbanBatchItem.findFirst({ where: { cnNumber, batch: { sellerId } }, include: { batch: true } });
    if (!item) throw new Error("CN not found for this seller.");
    await this.prisma.sundarbanBatchItem.update({ where: { id: item.id }, data: { status } });
    if (item.courierShipmentId) {
      await this.prisma.shipmentEvent.create({ data: { shipmentId: item.courierShipmentId, status: status as any, description: note?.slice(0, 500) || "Sundarban manual update", source: "SELLER_MANUAL" } });
    }
    return { cnNumber, status };
  }

  exportCsv(batch: any): string {
    const lines = [HEADERS.join(",")];
    for (const item of batch.items) {
      const order = item.sellerOrder?.order;
      const addr = (order?.addressSnapshot as any) ?? {};
      const receiver = (addr?.recipientName ?? "").toString().replace(/,/g, " ");
      const phone = (addr?.phone ?? "").toString();
      const address = [addr?.addressLine, addr?.upazila, addr?.district].filter(Boolean).join(" ").replace(/,/g, " ");
      const desc = item.sellerOrder?.items?.map((i: any) => `${i.productNameEn} x${i.quantity}`).join("; ").replace(/,/g, " ") || "Parcel";
      const weight = ((item.weightGrams ?? 200) / 1000).toFixed(3);
      const cod = item.codAmountPaisa ? (Number(item.codAmountPaisa) / 100).toFixed(2) : "0.00";
      const home = item.homeDelivery ? "Yes" : "No";
      const note = (item.note ?? "").replace(/,/g, " ");
      const invoice = item.sellerOrder?.id ?? "";
      lines.push([invoice, receiver, phone, address, desc, weight, cod, home, note].join(","));
    }
    return lines.join("\n");
  }
}
