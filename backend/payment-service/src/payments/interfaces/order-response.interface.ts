export interface OrderResponse {
    id: string;
    userId: string;
    totalAmount: string;
    currency: string;
    status: string;
}

// Order Service'ten gelen veriyi çalışma zamanında doğrula.
export function isValidOrderResponse(
    value: unknown,
    expectedOrderId: string,
): value is OrderResponse {

    if (!value || typeof value !== 'object') {
        return false;
    }

    const order = value as Partial<OrderResponse>;

    return (
        typeof order.id === 'string' &&
        order.id === expectedOrderId &&

        typeof order.userId === 'string' &&
        order.userId.trim().length > 0 &&

        typeof order.totalAmount === 'string' &&
        /^\d{1,10}(\.\d{1,2})?$/.test(order.totalAmount) &&
        Number(order.totalAmount) > 0 &&

        typeof order.currency === 'string' &&
        /^[A-Z]{3}$/.test(order.currency) &&

        typeof order.status === 'string' &&
        ['pending', 'confirmed', 'paid', 'cancelled']
            .includes(order.status)
    );
}