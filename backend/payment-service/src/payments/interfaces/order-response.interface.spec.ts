import { isValidOrderResponse } from './order-response.interface';

describe('OrderResponse Validation', () => {
    const orderId = '550e8400-e29b-41d4-a716-446655440000';

    const validOrder = {
        id: orderId,
        userId: '550e8400-e29b-41d4-a716-446655440001',
        totalAmount: '150.00',
        currency: 'TRY',
        status: 'confirmed',
    };

    it('geçerli sipariş yanıtını kabul etmeli', () => {
        expect(
            isValidOrderResponse(validOrder, orderId),
        ).toBe(true);
    });

    // Hatalı servis yanıtlarını reddet.
    it.each([
        null,
        undefined,
        {},
        { ...validOrder, id: 'different-order' },
        { ...validOrder, userId: '' },
        { ...validOrder, totalAmount: 'invalid' },
        { ...validOrder, totalAmount: '-150.00' },
        { ...validOrder, totalAmount: '0.00' },
        { ...validOrder, totalAmount: 150 },
        { ...validOrder, currency: 'INVALID' },
        { ...validOrder, status: 'unknown' },
    ])('geçersiz sipariş yanıtını reddetmeli', (value) => {
        expect(
            isValidOrderResponse(value, orderId),
        ).toBe(false);
    });
});