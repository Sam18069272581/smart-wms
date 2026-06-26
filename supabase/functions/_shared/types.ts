export interface ApiResponse<T = unknown> {
  data: T | null;
  error: string | null;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
  };
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: 'admin' | 'operator' | 'viewer';
  warehouse_id: string | null;
}

export type OrderStatus =
  | 'draft' | 'pending' | 'picking' | 'receiving'
  | 'shipped' | 'completed' | 'cancelled';

export interface OutboundOrder {
  id: string;
  order_no: string;
  warehouse_id: string;
  customer_name: string;
  status: OrderStatus;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface OutboundItem {
  id: string;
  outbound_order_id: string;
  product_id: string;
  requested_qty: number;
  picked_qty: number;
  shipped_qty: number;
}

export interface InboundOrder {
  id: string;
  order_no: string;
  warehouse_id: string;
  status: OrderStatus;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface InboundItem {
  id: string;
  inbound_order_id: string;
  product_id: string;
  expected_qty: number;
  received_qty: number;
  location_id: string | null;
}

export interface InventoryRecord {
  id: string;
  product_id: string;
  warehouse_id: string;
  location_id: string;
  quantity: number;
  updated_at: string;
  product?: { sku: string; name: string; unit: string };
  location?: { code: string };
}

export interface InventoryTransaction {
  id: string;
  product_id: string;
  warehouse_id: string;
  type: 'inbound' | 'outbound' | 'adjustment';
  quantity_change: number;
  reference_type: string;
  reference_id: string;
  created_at: string;
  created_by: string;
}

export interface DashboardStats {
  total_skus: number;
  inbound_today: number;
  outbound_today: number;
  pending_orders: number;
  low_stock_count: number;
}
