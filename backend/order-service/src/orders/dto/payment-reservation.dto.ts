import { IsUUID } from 'class-validator';

export class PaymentReservationDto {
  @IsUUID()
  paymentId: string;

  @IsUUID()
  userId: string;
}
