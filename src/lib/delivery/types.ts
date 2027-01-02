/**
 * AIDE-AR-01: Shared TypeScript types for the invoice delivery module.
 *
 * The delivery core (`deliveryCore.mjs`) is plain JavaScript so the test
 * suite can run without a build. The structural types it operates on are
 * declared here for the TypeScript service, adapter and route layers.
 */

export type DeliveryChannel = "EMAIL" | "SMS";

export type DeliveryStatus = "QUEUED" | "SENT" | "DELIVERED" | "FAILED" | "SUPPRESSED";

export type InvoiceLine = {
  description: string;
  quantity: string; // exact decimal as string
  unitPrice: string; // exact decimal as string
  amount: string; // exact decimal as string
};

export type InvoiceSnapshot = {
  id: string;
  businessId: string;
  customerId: string;
  invoiceNumber: string;
  issueDate: Date | string;
  dueDate: Date | string;
  status: string;
  subtotal: string;
  tax: string;
  total: string;
  amountPaid: string;
  balanceDue: string;
  currency: string;
  etimsReference: string | null;
  notes: string | null;
  lines: InvoiceLine[];
};

export type CustomerSnapshot = {
  id: string;
  businessId: string;
  name: string;
  email: string | null;
  phone: string | null;
};

export type DeliveryRequest = {
  channel: DeliveryChannel;
  recipient: string;
  idempotencyKey?: string;
};

export type RenderedMessage = {
  channel: DeliveryChannel;
  recipient: string;
  subject: string;
  body: string;
};
