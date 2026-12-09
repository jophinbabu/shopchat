import { EventEmitter } from "node:events";

/** In-process event bus for live dashboard updates (Server-Sent Events). */
export interface OrderEvent {
  type: "order.created" | "order.updated" | "order.cancelled" | "payment.claimed";
  orderId: number;
  code: string;
}

class ShopEvents extends EventEmitter {
  emitOrder(shopId: number, e: OrderEvent) {
    this.emit(`shop:${shopId}`, e);
  }
  subscribe(shopId: number, fn: (e: OrderEvent) => void) {
    this.on(`shop:${shopId}`, fn);
    return () => this.off(`shop:${shopId}`, fn);
  }
}

export const events = new ShopEvents();
events.setMaxListeners(100);
