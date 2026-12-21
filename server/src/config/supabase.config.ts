import { registerAs } from '@nestjs/config';

export default registerAs('supabase', () => ({
  url: process.env.SUPABASE_URL!,
  anonKey: process.env.SUPABASE_ANON_KEY!,
  serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
  catalogBucket: process.env.SUPABASE_CATALOG_BUCKET ?? 'aaspass-catalog',
  // Private bucket for invoice PDFs (customer names/addresses). Never public;
  // files are served through short-lived signed URLs. Create it with
  // `node setup-invoice-storage.mjs`.
  invoiceBucket: process.env.SUPABASE_INVOICE_BUCKET ?? 'aaspass-invoices',
}));
