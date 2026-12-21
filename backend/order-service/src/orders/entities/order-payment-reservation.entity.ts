import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum OrderPaymentReservationState {
  RESERVED = 'reserved',
  PAID = 'paid',
  RELEASED = 'released',
}

@Entity('order_payment_reservations')
@Index('IDX_order_payment_reservations_order_id', ['orderId'])
export class OrderPaymentReservation {
  @PrimaryColumn({ name: 'payment_id', type: 'uuid' })
  paymentId: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({
    type: 'enum',
    enum: OrderPaymentReservationState,
    default: OrderPaymentReservationState.RESERVED,
  })
  state: OrderPaymentReservationState;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
