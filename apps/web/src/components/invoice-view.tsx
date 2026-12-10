"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, LoaderCircle, Printer } from "lucide-react";

type Line = {
  id: string;
  productNameEn: string;
  productNameBn: string | null;
  variantColorName: string | null;
  variantSize: string | null;
  variantSku: string | null;
  quantity: number;
  unitPricePaisa: string;
  lineTotalPaisa: string;
};
type Address = {
  recipientName?: string;
  phone?: string;
  addressLine?: string;
  area?: string;
  upazila?: string;
  district?: string;
  division?: string;
  postalCode?: string | null;
} | null;
type Customer = { name: string | null; phone: string | null; email: string | null } | null;
type Payment = { platform: string; trxId: string; amountPaisa: string; status: string; verifiedAt: string | null };
type SellerBlock = { id: string; storeName: string; storeSlug: string; status: string; subtotalPaisa: string; deliveryFeePaisa: string; items: Line[] };
type AdminInvoice = {
  number: string;
  issuedAt: string;
  order: { id: string; createdAt: string; status: string; paymentMethod: string; paymentStatus: string; promoCode: string | null };
  customer: Customer;
  address: Address;
  payments: Payment[];
  sellerOrders: SellerBlock[];
  subtotalPaisa: string;
  discountPaisa: string;
  deliveryFeePaisa: string;
  totalPaisa: string;
};
type SellerInvoice = {
  number: string;
  issuedAt: string;
  seller: { storeName: string; storeSlug: string; contactPhone: string | null; contactEmail: string | null };
  order: { id: string; createdAt: string; status: string; paymentMethod: string; paymentStatus: string };
  sellerOrder: { id: string; status: string };
  customer: Customer;
  address: Address;
  shipment: { courierName: string; trackingNumber: string | null } | null;
  items: Line[];
  linesTotalPaisa: string;
  deliveryFeePaisa: string;
  subtotalPaisa: string;
  totalPaisa: string;
};

const money = (paisa: string) =>
  new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT", maximumFractionDigits: 2 }).format(Number(paisa) / 100);
const pretty = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const when = (value: string) => new Date(value).toLocaleString("en-BD", { dateStyle: "medium", timeStyle: "short" });
const method = (value: string) =>
  value === "CASH_ON_DELIVERY" ? "Cash on delivery" : value === "SSLCOMMERZ" ? "Card / online (SSLCommerz)" : value;

function AddressBlock({ address }: { address: Address }) {
  if (!address) return <p className="text-[11px] text-[#94969F]">No delivery address on file.</p>;
  return (
    <div className="text-[11.5px] leading-5 text-[#535766]">
      <p className="font-bold text-[#282C3F]">{address.recipientName || "Customer"}</p>
      {address.phone ? <p>{address.phone}</p> : null}
      <p>{[address.addressLine, address.area, address.upazila, address.district, address.division, address.postalCode].filter(Boolean).join(", ")}</p>
    </div>
  );
}

function LinesTable({ lines }: { lines: Line[] }) {
  return (
    <table className="mt-3 w-full border-collapse text-left text-[11.5px]">
      <thead>
        <tr className="border-y border-[#EAEAEC] text-[9px] font-bold uppercase tracking-[.08em] text-[#94969F]">
          <th className="py-2 pr-2">Item</th>
          <th className="py-2 pr-2 text-right">Qty</th>
          <th className="py-2 pr-2 text-right">Unit price</th>
          <th className="py-2 text-right">Line total</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={line.id} className="border-b border-[#F0F0F1] align-top">
            <td className="py-2 pr-2">
              <span className="font-semibold text-[#282C3F]">{line.productNameEn}</span>
              {line.productNameBn ? <span className="block text-[10.5px] text-[#94969F]">{line.productNameBn}</span> : null}
              {line.variantColorName || line.variantSize || line.variantSku ? (
                <span className="block text-[10.5px] text-[#94969F]">
                  {[line.variantColorName, line.variantSize ? `Size ${line.variantSize}` : null, line.variantSku].filter(Boolean).join(" · ")}
                </span>
              ) : null}
            </td>
            <td className="py-2 pr-2 text-right">{line.quantity}</td>
            <td className="py-2 pr-2 text-right">{money(line.unitPricePaisa)}</td>
            <td className="py-2 text-right font-semibold text-[#282C3F]">{money(line.lineTotalPaisa)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function InvoiceView({ source, id }: { source: "admin" | "seller"; id: string }) {
  const [admin, setAdmin] = useState<AdminInvoice | null>(null);
  const [seller, setSeller] = useState<SellerInvoice | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const url = source === "admin" ? `/api/admin/orders/${encodeURIComponent(id)}/invoice` : `/api/seller/orders/${encodeURIComponent(id)}/invoice`;
    fetch(url, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || "Unable to load this invoice.");
        if (source === "admin") setAdmin(payload.invoice ?? null);
        else setSeller(payload.invoice ?? null);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load this invoice."))
      .finally(() => setLoading(false));
  }, [id, source]);

  const backHref = source === "admin" ? "/admin/orders" : "/seller/dashboard";

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-white">
        <p className="flex items-center gap-2 text-[12px] text-[#535766]"><LoaderCircle size={14} className="animate-spin" /> Loading invoice…</p>
      </div>
    );
  }
  if (error || (!admin && !seller)) {
    return (
      <div className="mx-auto max-w-xl px-6 py-16">
        <p role="alert" className="rounded-[4px] border border-[#FFD4C7] bg-[#FFF4F0] p-4 text-[12px] text-[#B23A18]">{error || "Invoice not available."}</p>
        <Link href={backHref} className="mt-4 inline-flex text-[11px] font-bold uppercase tracking-[.06em] text-[#FF3F6C] underline">Go back</Link>
      </div>
    );
  }

  const invoice = admin ?? seller!;
  const documentTitle = `${source === "admin" ? "Admin" : "Seller"} invoice ${invoice.number}`;

  return (
    <div className="min-h-screen bg-[#F5F5F6] print:bg-white">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-4 print:hidden">
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[.06em] text-[#535766] hover:text-[#282C3F]">
          <ArrowLeft size={14} /> Back
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex h-9 items-center gap-2 rounded-[4px] bg-[#282C3F] px-4 text-[11px] font-bold uppercase tracking-[.06em] text-white"
        >
          <Printer size={14} /> Print invoice
        </button>
      </div>

      <article className="mx-auto max-w-3xl bg-white p-6 shadow-sm print:max-w-none print:p-0 print:shadow-none sm:p-10">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#EAEAEC] pb-5">
          <div>
            <p className="text-[20px] font-extrabold tracking-[-.02em] text-[#282C3F]">ANAN</p>
            <p className="mt-0.5 text-[10px] font-bold uppercase tracking-[.18em] text-[#FF3F6C]">Bangladesh marketplace</p>
            <p className="mt-2 text-[11px] text-[#535766]">{documentTitle}</p>
          </div>
          <div className="text-right">
            <p className="text-[9px] font-bold uppercase tracking-[.1em] text-[#94969F]">Invoice no.</p>
            <p className="text-[14px] font-extrabold text-[#282C3F]">{invoice.number}</p>
            <p className="mt-1 text-[10.5px] text-[#535766]">Issued {when(invoice.issuedAt)}</p>
            <p className="text-[10.5px] text-[#535766]">Order placed {when(invoice.order.createdAt)}</p>
          </div>
        </header>

        <section className="mt-5 grid gap-5 sm:grid-cols-2">
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[.1em] text-[#94969F]">Deliver to</p>
            <div className="mt-1.5">
              <AddressBlock address={invoice.address} />
              {(invoice.customer?.name || invoice.customer?.phone) && (
                <p className="mt-1 text-[10.5px] text-[#94969F]">Account: {[invoice.customer?.name, invoice.customer?.phone].filter(Boolean).join(" · ")}</p>
              )}
            </div>
          </div>
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[.1em] text-[#94969F]">Payment</p>
            <p className="mt-1.5 text-[11.5px] font-semibold text-[#282C3F]">{method(invoice.order.paymentMethod)}</p>
            <p className="text-[11px] text-[#535766]">Status: {pretty(invoice.order.paymentStatus)}</p>
            {admin?.payments.length ? (
              <ul className="mt-1.5 space-y-0.5 text-[10.5px] text-[#535766]">
                {admin.payments.map((payment) => (
                  <li key={`${payment.platform}-${payment.trxId}`}>
                    {payment.platform} · {payment.trxId} · {money(payment.amountPaisa)} · {pretty(payment.status)}
                  </li>
                ))}
              </ul>
            ) : null}
            {seller?.shipment ? (
              <p className="mt-1.5 text-[10.5px] text-[#535766]">Courier: {seller.shipment.courierName}{seller.shipment.trackingNumber ? ` · ${seller.shipment.trackingNumber}` : ""}</p>
            ) : null}
            <p className="mt-1.5 text-[10.5px] text-[#94969F]">Order status: {pretty(invoice.order.status)}</p>
          </div>
        </section>

        {admin ? (
          <>
            {admin.sellerOrders.map((block) => (
              <section key={block.id} className="mt-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[12px] font-extrabold text-[#282C3F]">{block.storeName}</p>
                  <p className="text-[10px] font-bold uppercase tracking-[.08em] text-[#94969F]">Seller order {block.id.slice(-8).toUpperCase()} · {pretty(block.status)}</p>
                </div>
                <LinesTable lines={block.items} />
                <p className="mt-2 text-right text-[10.5px] text-[#535766]">
                  Goods {money(block.subtotalPaisa)} · Delivery {money(block.deliveryFeePaisa)}
                </p>
              </section>
            ))}
            <section className="mt-6 ml-auto max-w-xs text-[11.5px]">
              <p className="flex justify-between py-1"><span className="text-[#535766]">Subtotal</span><span>{money(admin.subtotalPaisa)}</span></p>
              {Number(admin.discountPaisa) > 0 ? (
                <p className="flex justify-between py-1"><span className="text-[#535766]">Discount{admin.order.promoCode ? ` (${admin.order.promoCode})` : ""}</span><span>−{money(admin.discountPaisa)}</span></p>
              ) : null}
              <p className="flex justify-between py-1"><span className="text-[#535766]">Delivery</span><span>{money(admin.deliveryFeePaisa)}</span></p>
              <p className="mt-1 flex justify-between border-t border-[#EAEAEC] pt-2 text-[14px] font-extrabold text-[#282C3F]"><span>Total</span><span>{money(admin.totalPaisa)}</span></p>
            </section>
          </>
        ) : (
          <>
            <section className="mt-6">
              <p className="text-[12px] font-extrabold text-[#282C3F]">{seller!.seller.storeName}</p>
              <p className="text-[10px] font-bold uppercase tracking-[.08em] text-[#94969F]">Seller order {seller!.sellerOrder.id.slice(-8).toUpperCase()} · {pretty(seller!.sellerOrder.status)}</p>
              <LinesTable lines={seller!.items} />
            </section>
            <section className="mt-4 ml-auto max-w-xs text-[11.5px]">
              <p className="flex justify-between py-1"><span className="text-[#535766]">Goods</span><span>{money(seller!.subtotalPaisa)}</span></p>
              <p className="flex justify-between py-1"><span className="text-[#535766]">Delivery</span><span>{money(seller!.deliveryFeePaisa)}</span></p>
              <p className="mt-1 flex justify-between border-t border-[#EAEAEC] pt-2 text-[14px] font-extrabold text-[#282C3F]"><span>Seller total</span><span>{money(seller!.totalPaisa)}</span></p>
            </section>
          </>
        )}

        <footer className="mt-8 border-t border-[#EAEAEC] pt-3 text-[10px] text-[#94969F]">
          <p>This is a computer-generated invoice from ANAN. No signature is required.</p>
          <p className="mt-0.5">Keep this copy for delivery, return and settlement checks.</p>
        </footer>
      </article>
    </div>
  );
}
