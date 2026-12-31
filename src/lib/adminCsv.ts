/**
 * Safe CSV export utilities for BexoBD Admin.
 * Includes UTF-8 BOM for Bangla Excel compatibility and formula-injection protection.
 */

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Neutralize CSV/Excel spreadsheet formula injection
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  const needsQuotes = /[",\r\n]/.test(str);
  if (needsQuotes) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
}

export function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const csv = buildCsvContent(headers, rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportOrdersToCsv(
  orders: any[],
  profilesMap: Record<string, any> = {},
  filenamePrefix = 'bexobd-orders'
): number {
  if (!Array.isArray(orders) || orders.length === 0) return 0;

  const headers = [
    'Order Number',
    'Created At',
    'Order Status',
    'Payment Method',
    'Payment Status',
    'Customer Name',
    'Customer Phone',
    'Reseller Name',
    'Reseller Business',
    'Reseller Mobile',
    'Delivery District',
    'Delivery Area',
    'Delivery Address',
    'Items Count',
    'Product Subtotal',
    'Delivery Charge',
    'Total Amount',
    'Reseller Profit',
  ];

  const rows = orders.map((order) => {
    const reseller = order?.user_id ? profilesMap[order.user_id] : undefined;
    const items = Array.isArray(order?.order_items) ? order.order_items : [];
    const itemsCount =
      Number(order?.total_items) ||
      items.reduce((sum: number, item: any) => sum + (Number(item?.quantity) || 1), 0);
    const productSubtotal =
      Number(order?.product_subtotal) ||
      items.reduce(
        (sum: number, item: any) =>
          sum + (Number(item?.unit_price) || 0) * (Number(item?.quantity) || 1),
        0
      );
    const profit =
      Number(order?.profit ?? order?.reseller_profit) ||
      items.reduce((sum: number, item: any) => sum + (Number(item?.profit) || 0), 0);

    return [
      order?.order_number || order?.id || '',
      order?.created_at ? new Date(order.created_at).toISOString() : '',
      order?.order_status || order?.delivery_status || 'Pending',
      order?.payment_method || '',
      order?.payment_status || '',
      order?.customer_name || '',
      order?.customer_phone || '',
      reseller?.personal_name || '',
      reseller?.business_name || '',
      reseller?.mobile_number || '',
      order?.delivery_district || '',
      order?.delivery_area || '',
      order?.delivery_address || '',
      itemsCount,
      productSubtotal,
      Number(order?.delivery_charge) || 0,
      Number(order?.total_amount) || 0,
      profit,
    ];
  });

  const dateStamp = new Date().toISOString().slice(0, 10);
  downloadCsvFile(`${filenamePrefix}-${dateStamp}.csv`, headers, rows);
  return rows.length;
}
